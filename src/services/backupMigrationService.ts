/**
 * Local Data Backup & Export Utility (Single-Fest Edition).
 *
 * Exports and snapshots browser-cached festival state as downloadable JSON
 * without requiring legacy client-side Firestore SDK access.
 */

import {
  Category,
  Competition,
  Participant,
  Registration,
  ScheduleSlot,
  Stage,
  Team,
} from '@/types/fest';

export interface LocalFestBackupData {
  version: string;
  timestamp: string;
  exportedAt: string;
  project: string;
  counts: Record<string, number>;
  data: {
    theme?: unknown;
    categories?: Category[];
    teams?: Team[];
    competitions?: Competition[];
    stages?: Stage[];
    schedules?: ScheduleSlot[];
    participants?: Participant[];
    registrations?: Registration[];
    markEntries?: unknown[];
    results?: unknown[];
    pointsLedger?: unknown[];
  };
}

export interface CollectionDryRun<T> {
  collectionName: string;
  totalLocal: number;
  validToMigrate: T[];
  duplicates: Array<{ id: string; nameOrCode: string; reason: string }>;
  invalid: Array<{ item: unknown; errors: string[] }>;
}

export interface DryRunMigrationReport {
  timestamp: string;
  hasItemsToMigrate: boolean;
  totalToMigrateCount: number;
  categories: CollectionDryRun<Category>;
  teams: CollectionDryRun<Team>;
  competitions: CollectionDryRun<Competition>;
  stages: CollectionDryRun<Stage>;
  schedules: CollectionDryRun<ScheduleSlot>;
  participants: CollectionDryRun<Participant>;
  registrations: CollectionDryRun<Registration>;
}

export class BackupMigrationService {
  private static parseLocalArray<T>(key: string): T[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  static exportLocalBackup(): LocalFestBackupData {
    const categories = this.parseLocalArray<Category>('fest_categories_v2');
    const teams = this.parseLocalArray<Team>('fest_teams_v2');
    const competitions = this.parseLocalArray<Competition>('fest_competitions_v2');
    const stages = this.parseLocalArray<Stage>('fest_stages_v2');
    const schedules = this.parseLocalArray<ScheduleSlot>('fest_schedules_v2');
    const participants = this.parseLocalArray<Participant>('fest_participants_v2');
    const registrations = this.parseLocalArray<Registration>('fest_registrations_v2');
    const markEntries = this.parseLocalArray<unknown>('fest_mark_entries_v2');
    const results = this.parseLocalArray<unknown>('fest_results_v2');
    const pointsLedger = this.parseLocalArray<unknown>('fest_points_ledger_v2');

    let theme: unknown = null;
    if (typeof window !== 'undefined') {
      try {
        const rawTheme = localStorage.getItem('fest_theme_settings_v2');
        if (rawTheme) theme = JSON.parse(rawTheme);
      } catch {}
    }

    return {
      version: '3.0-supabase',
      timestamp: new Date().toISOString(),
      exportedAt: new Date().toLocaleString(),
      project: 'festio-supabase',
      counts: {
        categories: categories.length,
        teams: teams.length,
        competitions: competitions.length,
        stages: stages.length,
        schedules: schedules.length,
        participants: participants.length,
        registrations: registrations.length,
        markEntries: markEntries.length,
        results: results.length,
        pointsLedger: pointsLedger.length,
      },
      data: {
        theme,
        categories,
        teams,
        competitions,
        stages,
        schedules,
        participants,
        registrations,
        markEntries,
        results,
        pointsLedger,
      },
    };
  }

  static downloadLocalBackup(): { filename: string; sizeBytes: number } {
    const backup = this.exportLocalBackup();
    const jsonString = JSON.stringify(backup, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const filename = `festio_local_backup_${Date.now()}.json`;

    if (typeof window !== 'undefined') {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    return { filename, sizeBytes: blob.size };
  }

  static createSafeLocalSnapshot(): string {
    if (typeof window === 'undefined') return '';
    try {
      const snapshotKey = `fest_auto_snapshot_${Date.now()}`;
      const backup = this.exportLocalBackup();
      localStorage.setItem(snapshotKey, JSON.stringify(backup));
      return snapshotKey;
    } catch {
      return '';
    }
  }
}
