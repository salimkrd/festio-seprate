/**
 * Single-Festival Backup & Restore Service (Supabase Postgres).
 *
 * Exports and restores all festival Postgres tables in dependency-safe order
 * and requires explicit confirmation ID (`primary`) before writing.
 */

import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { writeAuditLog } from '@/lib/supabase/audit';
import { PRIMARY_FESTIVAL_ID } from '@/lib/festival/scope';
import { FestivalService } from './festivalService';

export const BACKUP_SCHEMA_VERSION = 3;

export const BACKUP_TABLES_ORDER = [
  'festival_config',
  'settings',
  'scoring_profiles',
  'poster_templates',
  'categories',
  'teams',
  'team_private',
  'stages',
  'competitions',
  'schedules',
  'participants',
  'registrations',
  'judges',
  'judge_assignments',
  'mark_entries',
  'green_room_assignments',
  'green_room_reports',
  'green_room_counters',
  'competition_marking_locks',
  'results',
  'points_ledger',
  'leaderboard',
  'gallery_images',
  'result_posters',
  'result_poster_drafts',
  'system_counters',
] as const;

export type BackupTableName = (typeof BACKUP_TABLES_ORDER)[number];

const TABLE_CONFLICT_KEY: Record<BackupTableName, string> = {
  festival_config: 'id',
  settings: 'key',
  scoring_profiles: 'id',
  poster_templates: 'id',
  categories: 'id',
  teams: 'id',
  team_private: 'team_id',
  stages: 'id',
  competitions: 'id',
  schedules: 'id',
  participants: 'id',
  registrations: 'id',
  judges: 'id',
  judge_assignments: 'id',
  mark_entries: 'id',
  green_room_assignments: 'id',
  green_room_reports: 'id',
  green_room_counters: 'competition_id',
  competition_marking_locks: 'competition_id',
  results: 'id',
  points_ledger: 'id',
  leaderboard: 'team_id',
  gallery_images: 'id',
  result_posters: 'result_id',
  result_poster_drafts: 'result_id',
  system_counters: 'id',
};

export interface ScopedBackupDocument {
  id: string;
  data: Record<string, unknown>;
}

export interface ScopedFestivalBackupPackage {
  schemaVersion: number;
  festivalId: string;
  festivalSlug?: string;
  isLegacyRoot: boolean;
  exportedAt: string;
  exportedBy: string;
  counts: Record<string, number>;
  collections: Record<string, ScopedBackupDocument[]>;
}

function getRowPrimaryKey(table: BackupTableName, row: Record<string, unknown>): string {
  const conflictCol = TABLE_CONFLICT_KEY[table];
  return String(row[conflictCol] || row.id || '');
}

export class ScopedBackupService {
  static async exportFestivalBackup(
    exportedBy: string
  ): Promise<ScopedFestivalBackupPackage> {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database service unavailable.');

    const collections: Record<string, ScopedBackupDocument[]> = {};
    const counts: Record<string, number> = {};

    await Promise.all(
      BACKUP_TABLES_ORDER.map(async (tableName) => {
        const { data, error } = await admin.from(tableName).select('*');
        if (error) {
          collections[tableName] = [];
          counts[tableName] = 0;
          return;
        }
        const docs = (data || []).map((row) => {
          const rec = row as unknown as Record<string, unknown>;
          return {
            id: getRowPrimaryKey(tableName, rec),
            data: rec,
          };
        });
        collections[tableName] = docs;
        counts[tableName] = docs.length;
      })
    );

    return {
      schemaVersion: BACKUP_SCHEMA_VERSION,
      festivalId: PRIMARY_FESTIVAL_ID,
      festivalSlug: PRIMARY_FESTIVAL_ID,
      isLegacyRoot: true,
      exportedAt: new Date().toISOString(),
      exportedBy,
      counts,
      collections,
    };
  }

  static async restoreFestivalBackup(params: {
    backup: ScopedFestivalBackupPackage;
    confirmFestivalId: string;
    restoredBy: string;
  }): Promise<{ success: boolean; restoredCounts: Record<string, number> }> {
    const { backup, confirmFestivalId, restoredBy } = params;
    if (
      !backup ||
      typeof backup !== 'object' ||
      backup.schemaVersion !== BACKUP_SCHEMA_VERSION
    ) {
      throw new Error('Validation Error: Unsupported or malformed festival backup schema.');
    }
    const cleanConfirm = confirmFestivalId?.trim();
    if (cleanConfirm !== PRIMARY_FESTIVAL_ID && cleanConfirm !== 'legacy-root') {
      throw new Error(
        `Validation Error: Confirmation festivalId mismatch. Expected "${PRIMARY_FESTIVAL_ID}".`
      );
    }
    if (!backup.collections || typeof backup.collections !== 'object') {
      throw new Error('Validation Error: Backup package has no collections map.');
    }

    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database service unavailable.');

    const restoredCounts: Record<string, number> = {};
    const CHUNK_SIZE = 200;

    for (const tableName of BACKUP_TABLES_ORDER) {
      const entries = backup.collections[tableName];
      if (!Array.isArray(entries) || entries.length === 0) {
        restoredCounts[tableName] = 0;
        continue;
      }

      const rows: Record<string, unknown>[] = [];
      for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue;
        const row = entry.data && typeof entry.data === 'object' ? { ...entry.data } : null;
        if (!row) continue;
        rows.push(row);
      }

      if (rows.length > 0) {
        const conflictCol = TABLE_CONFLICT_KEY[tableName];
        for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
          const chunk = rows.slice(i, i + CHUNK_SIZE);
          const { error } = await admin
            .from(tableName)
            .upsert(chunk as never[], { onConflict: conflictCol });
          if (error) {
            throw new Error(`Restore Error (${tableName}): ${error.message}`);
          }
        }
      }
      restoredCounts[tableName] = rows.length;
    }

    await writeAuditLog(admin, {
      action: 'FESTIVAL_BACKUP_RESTORE',
      actorId: restoredBy,
      actorRole: 'SUPER_ADMIN',
      targetCollection: 'festival_config',
      targetDocId: PRIMARY_FESTIVAL_ID,
      details: { restoredCounts },
    });

    return { success: true, restoredCounts };
  }

  static async exportPlatformRegistry(exportedBy: string) {
    const primary = await FestivalService.getPrimaryRootFestival();
    return {
      schemaVersion: BACKUP_SCHEMA_VERSION,
      kind: 'PLATFORM_REGISTRY_BACKUP',
      exportedAt: new Date().toISOString(),
      exportedBy,
      counts: {
        festivals: 1,
        festivalSlugs: 1,
      },
      festivals: [primary],
      festivalSlugs: [{ id: primary.slug, festivalId: primary.id }],
    };
  }
}
