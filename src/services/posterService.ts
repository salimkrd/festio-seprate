import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { validatePosterConfig } from '@/domain/poster';
import type { PosterConfig, PosterTemplate } from '@/types/fest';
import type { Database, Json } from '@/types/supabase';
import { AuthService } from './authService';

type ResultRow = Database['public']['Tables']['results']['Row'];

export interface PosterMediaRecord {
  resultId: string;
  posterDraftConfig?: PosterConfig;
  posterPublishedConfig?: PosterConfig;
  posterReleased: boolean;
  posterReleasedAt?: string;
  posterUpdatedAt?: string;
}

export interface ReleasedPoster {
  resultId: string;
  config: PosterConfig;
  releasedAt?: string;
}

export interface ReleasedPosterTemplate {
  id: string;
  name: string;
  config: PosterConfig;
  released: true;
  releasedAt?: string;
  updatedAt?: string;
}

function database() {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('Poster storage is unavailable. Please try again later.');
  return admin;
}

function validateId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,120}$/.test(value)) {
    throw new Error('Validation error: Invalid poster or template identifier.');
  }
  return value;
}

function storedConfig(value: unknown): PosterConfig | undefined {
  if (!value) return undefined;
  try {
    return validatePosterConfig(value);
  } catch {
    return undefined;
  }
}

export class PosterService {
  static async listReleased(
    _scope?: unknown,
    preloadedPublishedResults?: ResultRow[]
  ): Promise<ReleasedPoster[]> {
    const db = database();
    const [{ data: mediaRows }, publishedResults] = await Promise.all([
      db.from('result_posters').select('*'),
      preloadedPublishedResults
        ? Promise.resolve(preloadedPublishedResults)
        : db
            .from('results')
            .select('*')
            .eq('result_status', 'PUBLISHED')
            .then((res) => res.data || []),
    ]);

    const mediaById = new Map((mediaRows || []).map((item) => [item.result_id, item]));
    return publishedResults.flatMap((result) => {
      const entry = mediaById.get(result.id);
      const released = entry ? entry.released === true : result.poster_released === true;
      const config = storedConfig(entry ? entry.config : result.poster_config);
      if (!released || !config) return [];
      const releasedAt = entry?.released_at || result.published_date || undefined;
      return [{ resultId: result.id, config, ...(releasedAt ? { releasedAt } : {}) }];
    });
  }

  static async listAdmin(adminIdToken: string, _scopeOverride?: unknown): Promise<PosterMediaRecord[]> {
    await AuthService.assertAdmin(adminIdToken);
    const db = database();
    const [{ data: drafts }, { data: releases }, { data: results }] = await Promise.all([
      db.from('result_poster_drafts').select('*'),
      db.from('result_posters').select('*'),
      db.from('results').select('*'),
    ]);

    const draftById = new Map((drafts || []).map((item) => [item.result_id, item]));
    const releaseById = new Map((releases || []).map((item) => [item.result_id, item]));

    return (results || []).map((result) => {
      const draft = draftById.get(result.id);
      const release = releaseById.get(result.id);
      const released =
        result.result_status === 'PUBLISHED' &&
        (release ? release.released === true : result.poster_released === true);
      const publishedConfig = released
        ? storedConfig(release ? release.config : result.poster_config)
        : undefined;
      return {
        resultId: result.id,
        posterDraftConfig: storedConfig(draft?.config) || storedConfig(result.poster_config),
        posterPublishedConfig: publishedConfig,
        posterReleased: released && Boolean(publishedConfig),
        posterReleasedAt: released ? release?.released_at || undefined : undefined,
        posterUpdatedAt: draft?.updated_at,
      };
    });
  }

  static async saveResult(
    adminIdToken: string,
    resultId: string,
    input: { config: unknown; release?: unknown },
    _scopeOverride?: unknown
  ): Promise<PosterMediaRecord> {
    const admin = await AuthService.assertAdmin(adminIdToken);
    const id = validateId(resultId);
    const config = validatePosterConfig(input.config);
    if (input.release !== undefined && typeof input.release !== 'boolean') {
      throw new Error('Validation error: Poster release must be true or false.');
    }

    const db = database();
    const [{ data: result }, { data: previous }] = await Promise.all([
      db.from('results').select('*').eq('id', id).maybeSingle(),
      db.from('result_posters').select('*').eq('result_id', id).maybeSingle(),
    ]);

    if (!result) {
      throw new Error('Result not found. Save the official result before creating its poster.');
    }
    if (input.release === true && result.result_status !== 'PUBLISHED') {
      throw new Error('Validation error: Only an officially published result can have a public poster.');
    }

    const now = new Date().toISOString();
    await db.from('result_poster_drafts').upsert({
      result_id: id,
      config: config as unknown as NonNullable<Json>,
      updated_at: now,
      updated_by: admin.uid,
    });

    let released = previous ? previous.released === true : result.poster_released === true;
    let publishedConfig = storedConfig(previous ? previous.config : result.poster_config);
    let releasedAt: string | undefined = previous?.released_at || undefined;

    if (input.release === true) {
      released = true;
      publishedConfig = config;
      releasedAt = now;
      await db.from('result_posters').upsert({
        result_id: id,
        released: true,
        config: config as unknown as NonNullable<Json>,
        released_at: releasedAt,
        released_by: admin.uid,
        updated_at: now,
        updated_by: admin.uid,
      });
    } else if (input.release === false || result.result_status !== 'PUBLISHED') {
      released = false;
      publishedConfig = undefined;
      releasedAt = undefined;
      await db.from('result_posters').upsert({
        result_id: id,
        released: false,
        updated_at: now,
        updated_by: admin.uid,
      });
    } else if (!previous) {
      await db.from('result_posters').upsert(
        released && publishedConfig
          ? {
              result_id: id,
              released: true,
              config: publishedConfig as unknown as NonNullable<Json>,
              released_at: releasedAt || now,
              released_by: admin.uid,
            }
          : {
              result_id: id,
              released: false,
              updated_at: now,
              updated_by: admin.uid,
            }
      );
    }

    return {
      resultId: id,
      posterDraftConfig: config,
      posterPublishedConfig: released ? publishedConfig : undefined,
      posterReleased: released && Boolean(publishedConfig),
      posterReleasedAt: releasedAt,
      posterUpdatedAt: now,
    };
  }

  static async listTemplates(adminIdToken: string, _scopeOverride?: unknown): Promise<PosterTemplate[]> {
    await AuthService.assertAdmin(adminIdToken);
    return this.readTemplates();
  }

  private static async readTemplates(): Promise<PosterTemplate[]> {
    const { data: rows } = await database()
      .from('poster_templates')
      .select('*')
      .order('updated_at', { ascending: false });

    return (rows || []).flatMap((item) => {
      const config = storedConfig(item.config);
      if (!config) return [];
      return [
        {
          id: item.id,
          name: item.name,
          config,
          ...(item.released === true
            ? { releasedConfig: storedConfig(item.released_config) || config }
            : {}),
          released: item.released === true,
          ...(item.released_at ? { releasedAt: item.released_at } : {}),
          ...(item.updated_at ? { updatedAt: item.updated_at } : {}),
        },
      ];
    });
  }

  static async listReleasedTemplates(_scope?: unknown): Promise<ReleasedPosterTemplate[]> {
    const { data: rows } = await database()
      .from('poster_templates')
      .select('*')
      .eq('released', true);

    return (rows || [])
      .flatMap((item) => {
        const draftConfig = storedConfig(item.config);
        const config = storedConfig(item.released_config) || draftConfig;
        if (!config || !item.name?.trim() || item.released !== true) return [];
        return [
          {
            id: item.id,
            name: item.name,
            config,
            released: true as const,
            ...(item.released_at ? { releasedAt: item.released_at } : {}),
            ...(item.updated_at ? { updatedAt: item.updated_at } : {}),
          },
        ];
      })
      .sort((a, b) => (b.releasedAt || b.updatedAt || '').localeCompare(a.releasedAt || a.updatedAt || ''));
  }

  static async saveTemplate(
    adminIdToken: string,
    value: unknown,
    _scopeOverride?: unknown
  ): Promise<PosterTemplate[]> {
    const admin = await AuthService.assertAdmin(adminIdToken);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Validation error: A poster template is required.');
    }
    const input = value as Record<string, unknown>;
    const id = validateId(input.id);
    if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 80) {
      throw new Error('Validation error: Template name must contain 1 to 80 characters.');
    }
    const config = validatePosterConfig(input.config);
    if (input.released !== undefined && typeof input.released !== 'boolean') {
      throw new Error('Validation error: Template release must be true or false.');
    }

    const db = database();
    const { data: previous } = await db
      .from('poster_templates')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    const released = input.released === undefined ? previous?.released === true : input.released;
    const now = new Date().toISOString();
    const previousReleasedConfig =
      storedConfig(previous?.released_config) ||
      (previous?.released === true ? storedConfig(previous?.config) : undefined);
    const releasedConfig = input.released === true ? config : released ? previousReleasedConfig : undefined;
    const releasedAt = released
      ? input.released === true
        ? now
        : previous?.released_at || now
      : null;

    await db.from('poster_templates').upsert({
      id,
      name: input.name.trim(),
      config: config as unknown as NonNullable<Json>,
      released,
      released_config: (releasedConfig ?? null) as Json | null,
      released_at: releasedAt,
      updated_at: now,
      updated_by: admin.uid,
    });

    return this.readTemplates();
  }

  static async deleteTemplate(
    adminIdToken: string,
    templateId: string,
    _scopeOverride?: unknown
  ): Promise<PosterTemplate[]> {
    await AuthService.assertAdmin(adminIdToken);
    const id = validateId(templateId);
    await database().from('poster_templates').delete().eq('id', id);
    return this.readTemplates();
  }
}
