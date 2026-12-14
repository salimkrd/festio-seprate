/**
 * Scoring Profile Service (Supabase Postgres)
 */

import { getSupabaseAdmin } from '@/lib/supabase/admin';
import {
  PLATFORM_CONFIG_SCHEMA_VERSION,
  validateScoringProfile,
  type ScoringProfileSettings,
} from '@/domain/platformConfig';
import { SAHITHYOLSAV_LEGACY_SCORING_PROFILE } from '@/domain/scoring';
import type { Json } from '@/types/supabase';
import { AuthService } from './authService';

export class ScoringProfileService {
  static async getActiveProfile(_scope?: unknown): Promise<ScoringProfileSettings> {
    const admin = getSupabaseAdmin();
    if (!admin) return SAHITHYOLSAV_LEGACY_SCORING_PROFILE;

    const { data } = await admin
      .from('settings')
      .select('value')
      .eq('key', 'scoringProfile')
      .maybeSingle();

    if (!data?.value) return SAHITHYOLSAV_LEGACY_SCORING_PROFILE;

    try {
      return validateScoringProfile(data.value as unknown as ScoringProfileSettings);
    } catch {
      return SAHITHYOLSAV_LEGACY_SCORING_PROFILE;
    }
  }

  static async listProfiles(_scope?: unknown): Promise<{
    activeProfileId: string;
    activeProfile: ScoringProfileSettings;
    profiles: ScoringProfileSettings[];
  }> {
    const admin = getSupabaseAdmin();
    const activeProfile = await this.getActiveProfile();
    if (!admin) {
      return {
        activeProfileId: activeProfile.id,
        activeProfile,
        profiles: [SAHITHYOLSAV_LEGACY_SCORING_PROFILE],
      };
    }

    const { data: rows } = await admin.from('scoring_profiles').select('*');
    const byId = new Map<string, ScoringProfileSettings>();
    byId.set(SAHITHYOLSAV_LEGACY_SCORING_PROFILE.id, SAHITHYOLSAV_LEGACY_SCORING_PROFILE);

    for (const row of rows || []) {
      try {
        const cfg = (row.config || {}) as Record<string, unknown>;
        const validated = validateScoringProfile({
          ...cfg,
          id: row.id,
          name: row.name || (cfg.name as string),
          version: row.version || (cfg.version as number),
          isLegacyPreset: row.is_legacy_preset,
        } as ScoringProfileSettings);
        byId.set(validated.id, validated);
      } catch {
        // Ignore malformed legacy rows
      }
    }

    if (!byId.has(activeProfile.id)) {
      byId.set(activeProfile.id, activeProfile);
    }

    return {
      activeProfileId: activeProfile.id,
      activeProfile,
      profiles: Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  static async saveAndActivateProfile(params: {
    profile: ScoringProfileSettings;
    activate?: boolean;
    adminIdToken: string;
    scope?: unknown;
  }): Promise<{ activeProfile: ScoringProfileSettings; profiles: ScoringProfileSettings[] }> {
    const adminUser = await AuthService.assertAdmin(params.adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database service unavailable.');

    const validated = validateScoringProfile(params.profile);
    const now = new Date().toISOString();

    const { data: existingRow } = await admin
      .from('scoring_profiles')
      .select('version')
      .eq('id', validated.id)
      .maybeSingle();

    const nextVersion = existingRow
      ? Number(existingRow.version || 1) + 1
      : validated.version || 1;

    const toSave: ScoringProfileSettings = {
      ...validated,
      schemaVersion: PLATFORM_CONFIG_SCHEMA_VERSION,
      version: nextVersion,
      updatedAt: now,
      updatedBy: adminUser.uid,
    };

    await admin.from('scoring_profiles').upsert({
      id: toSave.id,
      name: toSave.name,
      version: toSave.version,
      is_legacy_preset: Boolean(toSave.isLegacyPreset),
      config: toSave as unknown as NonNullable<Json>,
      updated_at: now,
    });

    const currentActive = await this.getActiveProfile();
    if (params.activate !== false || currentActive.id === toSave.id) {
      await admin.from('settings').upsert({
        key: 'scoringProfile',
        is_public: false,
        value: toSave as unknown as NonNullable<Json>,
        updated_at: now,
        updated_by: adminUser.uid,
      });
    }

    const updated = await this.listProfiles();
    return {
      activeProfile: updated.activeProfile,
      profiles: updated.profiles,
    };
  }

  static async activateProfileById(params: {
    profileId: string;
    adminIdToken: string;
    scope?: unknown;
  }): Promise<ScoringProfileSettings> {
    const adminUser = await AuthService.assertAdmin(params.adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database service unavailable.');

    const cleanId = params.profileId.trim();
    let targetProfile: ScoringProfileSettings | null = null;

    if (cleanId === SAHITHYOLSAV_LEGACY_SCORING_PROFILE.id) {
      targetProfile = SAHITHYOLSAV_LEGACY_SCORING_PROFILE;
    } else {
      const { data: row } = await admin
        .from('scoring_profiles')
        .select('*')
        .eq('id', cleanId)
        .maybeSingle();
      if (!row) {
        throw new Error(`Not Found: Scoring profile "${cleanId}" does not exist.`);
      }
      targetProfile = validateScoringProfile({
        ...(row.config as Record<string, unknown>),
        id: row.id,
      } as ScoringProfileSettings);
    }

    const now = new Date().toISOString();
    const activated: ScoringProfileSettings = {
      ...targetProfile,
      updatedAt: now,
      updatedBy: adminUser.uid,
    };

    await admin.from('settings').upsert({
      key: 'scoringProfile',
      is_public: false,
      value: activated as unknown as NonNullable<Json>,
      updated_at: now,
      updated_by: adminUser.uid,
    });

    return activated;
  }
}
