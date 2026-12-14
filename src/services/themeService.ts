/**
 * Theme Service (Supabase Postgres)
 * Enforces admin-only writes on public festival branding.
 * Public visitors receive read-only theme parameters.
 */

import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { TtlCache } from '@/lib/cache/ttlCache';
import type { PublicThemeSettings } from '@/types/fest';
import type { Json } from '@/types/supabase';
import { AuthService } from './authService';

const THEME_CACHE_TTL_MS = 30_000;
const publishedThemeCache = new TtlCache<PublicThemeSettings | null>(8);
const THEME_CACHE_KEY = 'primary';

export class ThemeService {
  static invalidatePublishedThemeCache(_scope?: unknown): void {
    publishedThemeCache.invalidate(THEME_CACHE_KEY);
  }

  static async listStages(
    _scope?: unknown
  ): Promise<Array<{ id: string; code: string; name: string; venue: string }>> {
    const admin = getSupabaseAdmin();
    if (!admin) return [];

    const { data, error } = await admin.from('stages').select('id, code, name, venue');
    if (error || !data) return [];

    return data
      .map((s) => ({
        id: s.id,
        code: String(s.code || ''),
        name: String(s.name || ''),
        venue: String(s.venue || ''),
      }))
      .filter((s) => Boolean(s.name))
      .sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name));
  }

  static async getPublishedTheme(_scope?: unknown): Promise<PublicThemeSettings | null> {
    const admin = getSupabaseAdmin();
    if (!admin) return null;

    return publishedThemeCache.getOrLoad(
      THEME_CACHE_KEY,
      async () => {
        const { data, error } = await admin
          .from('settings')
          .select('value')
          .eq('key', 'publicTheme')
          .maybeSingle();
        if (error || !data || !data.value || typeof data.value !== 'object') return null;
        return data.value as unknown as PublicThemeSettings;
      },
      THEME_CACHE_TTL_MS
    );
  }

  static async updateTheme(
    newTheme: Partial<PublicThemeSettings>,
    adminAccessToken: string,
    _scopeOverride?: unknown
  ): Promise<boolean> {
    if (!adminAccessToken || typeof adminAccessToken !== 'string') {
      throw new Error('Unauthorized: Valid Admin token is required to modify festival theme.');
    }

    const adminUser = await AuthService.assertAdmin(adminAccessToken);
    const admin = getSupabaseAdmin();
    if (!admin) return true;

    const { data: existing } = await admin
      .from('settings')
      .select('value')
      .eq('key', 'publicTheme')
      .maybeSingle();

    const currentVal =
      existing?.value && typeof existing.value === 'object' && !Array.isArray(existing.value)
        ? (existing.value as Record<string, unknown>)
        : {};

    const now = new Date().toISOString();
    const merged = {
      ...currentVal,
      ...newTheme,
      updatedAt: now,
      updatedBy: adminUser.uid,
    };

    const { error } = await admin.from('settings').upsert({
      key: 'publicTheme',
      is_public: true,
      value: merged as unknown as NonNullable<Json>,
      updated_at: now,
      updated_by: adminUser.uid,
    });
    if (error) {
      throw new Error(`Database Error: Unable to save festival theme (${error.message}).`);
    }

    this.invalidatePublishedThemeCache();
    return true;
  }
}
