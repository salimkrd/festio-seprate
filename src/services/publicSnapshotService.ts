import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { PRIMARY_FESTIVAL_ID } from '@/lib/festival/scope';
import {
  rowToCategoryRecord,
  rowToCompetitionRecord,
  rowToResultRecord,
  rowToScheduleRecord,
  rowToStageRecord,
  rowToTeamRecord,
} from '@/lib/supabase/mappers';
import {
  mapStoredCategory,
  mapStoredCompetition,
  mapStoredResult,
  mapStoredSchedule,
  mapStoredStage,
  mapStoredTeam,
} from '@/domain/festMappers';
import { PosterService, type ReleasedPoster } from '@/services/posterService';
import { ThemeService } from '@/services/themeService';
import type {
  Category,
  Competition,
  CompetitionResult,
  PublicThemeSettings,
  ScheduleSlot,
  Stage,
  Team,
} from '@/types/fest';

export interface PublicFestivalSnapshot {
  festivalId: string;
  generatedAt: string;
  theme: PublicThemeSettings | null;
  teams: Team[];
  categories: Category[];
  competitions: Competition[];
  stages: Stage[];
  schedules: ScheduleSlot[];
  results: CompetitionResult[];
  posters: ReleasedPoster[];
}

export class PublicSnapshotService {
  static async getSnapshot(_scope?: unknown): Promise<PublicFestivalSnapshot> {
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database service unavailable.');
    }

    const [
      theme,
      teamsRes,
      leaderboardRes,
      categoriesRes,
      competitionsRes,
      stagesRes,
      schedulesRes,
      resultsRes,
    ] = await Promise.all([
      ThemeService.getPublishedTheme().catch(() => null),
      admin.from('teams').select('*'),
      admin.from('leaderboard').select('*'),
      admin.from('categories').select('*'),
      admin.from('competitions').select('*'),
      admin.from('stages').select('*'),
      admin.from('schedules').select('*'),
      admin.from('results').select('*').eq('result_status', 'PUBLISHED'),
    ]);

    const lbByTeamId = new Map((leaderboardRes.data || []).map((row) => [row.team_id, row]));
    const resultRows = resultsRes.data || [];
    const posters = await PosterService.listReleased(undefined, resultRows).catch(() => []);

    return {
      festivalId: PRIMARY_FESTIVAL_ID,
      generatedAt: new Date().toISOString(),
      theme,
      teams: (teamsRes.data || []).map((row, idx) =>
        mapStoredTeam(
          row.id,
          rowToTeamRecord(row, lbByTeamId.get(row.id)),
          idx + 1,
          { sanitizePublic: true }
        )
      ),
      categories: (categoriesRes.data || []).map((row) =>
        mapStoredCategory(row.id, rowToCategoryRecord(row))
      ),
      competitions: (competitionsRes.data || []).map((row) =>
        mapStoredCompetition(row.id, rowToCompetitionRecord(row))
      ),
      stages: (stagesRes.data || []).map((row) => mapStoredStage(row.id, rowToStageRecord(row))),
      schedules: (schedulesRes.data || []).map((row) =>
        mapStoredSchedule(row.id, rowToScheduleRecord(row))
      ),
      results: resultRows.map((row) => mapStoredResult(row.id, rowToResultRecord(row))),
      posters,
    };
  }
}
