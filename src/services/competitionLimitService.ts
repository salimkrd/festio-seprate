import {
  doesCompetitionMatchLimitScope,
  normalizeMaxEntriesPerTeamInput,
  type CompetitionLimitScope,
} from '@/domain/competitionQuota';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { AuthService } from '@/services/authService';
import { ThemeService } from '@/services/themeService';
import type { Json } from '@/types/supabase';

export interface ApplyCompetitionLimitResult {
  success: true;
  updatedCount: number;
  maxEntriesPerTeam: number;
  targetType: CompetitionLimitScope;
  defaultUpdated: boolean;
}

const VALID_SCOPES: readonly CompetitionLimitScope[] = ['ALL', 'SOLO', 'GROUP'];

function normalizeScopeInput(value: unknown): CompetitionLimitScope {
  if (value === undefined || value === null || value === '') return 'ALL';
  if (typeof value === 'string' && VALID_SCOPES.includes(value as CompetitionLimitScope)) {
    return value as CompetitionLimitScope;
  }
  throw new Error('Validation Error: Invalid competition target scope. Choose ALL, SOLO, or GROUP.');
}

export class CompetitionLimitService {
  static async applyBulkPerTeamLimit(
    adminIdToken: string,
    input: {
      maxEntriesPerTeam: unknown;
      targetType?: unknown;
    },
    _scopeOverride?: unknown
  ): Promise<ApplyCompetitionLimitResult> {
    const adminUser = await AuthService.assertAdmin(adminIdToken);
    const maxEntriesPerTeam = normalizeMaxEntriesPerTeamInput(input.maxEntriesPerTeam);
    const targetType = normalizeScopeInput(input.targetType);

    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database service unavailable.');
    }

    const { data: compRows, error: compErr } = await admin
      .from('competitions')
      .select('id, type');
    if (compErr) {
      throw new Error(`Database error: ${compErr.message}`);
    }

    const matchingIds = (compRows || [])
      .filter((row) => doesCompetitionMatchLimitScope(String(row.type || 'SOLO'), targetType))
      .map((row) => row.id);

    const now = new Date().toISOString();

    if (matchingIds.length > 0) {
      const { error: updateErr } = await admin
        .from('competitions')
        .update({
          max_entries_per_team: maxEntriesPerTeam,
          updated_at: now,
        })
        .in('id', matchingIds);
      if (updateErr) {
        throw new Error(`Unable to update competitions: ${updateErr.message}`);
      }
    }

    if (targetType === 'ALL') {
      const { data: existingTheme } = await admin
        .from('settings')
        .select('value')
        .eq('key', 'publicTheme')
        .maybeSingle();
      const currentVal =
        existingTheme?.value && typeof existingTheme.value === 'object' && !Array.isArray(existingTheme.value)
          ? (existingTheme.value as Record<string, unknown>)
          : {};
      await admin.from('settings').upsert({
        key: 'publicTheme',
        is_public: true,
        value: {
          ...currentVal,
          defaultMaxEntriesPerTeam: maxEntriesPerTeam,
          updatedAt: now,
          updatedBy: adminUser.uid,
        } as NonNullable<Json>,
        updated_at: now,
        updated_by: adminUser.uid,
      });
      ThemeService.invalidatePublishedThemeCache();
    }

    return {
      success: true,
      updatedCount: matchingIds.length,
      maxEntriesPerTeam,
      targetType,
      defaultUpdated: targetType === 'ALL',
    };
  }
}
