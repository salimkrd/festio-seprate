/**
 * Points Ledger Service (Supabase Postgres)
 *
 * Enforces:
 * - Idempotent ledger entry commits
 * - Reversal / correction handling
 * - Recalculation of the official team championship leaderboard
 */

import { getSupabaseAdmin } from '@/lib/supabase/admin';
import {
  PointsLedgerEntry,
  recalculateTeamChampionship,
  CompetitionRankInput,
} from '@/domain/ledger';
import { CompetitionType, getChampionshipPointsWithProfile } from '@/domain/scoring';
import type { Grade } from '@/domain/scoring';
import { AuthService } from './authService';
import { ScoringProfileService } from './scoringProfileService';

export class PointsLedgerService {
  static async publishResultsPoints(params: {
    results: Array<{
      resultId: string;
      competition: {
        id: string;
        code: string;
        name: string;
        type: CompetitionType;
      };
      ranks: CompetitionRankInput[];
      scoringProfileId?: string;
      scoringProfileVersion?: number;
    }>;
    adminIdToken: string;
    scope?: unknown;
    markAnnounced?: boolean;
  }): Promise<{ success: boolean; resultsPublished: number; entriesCommitted: number }> {
    if (!params.adminIdToken || typeof params.adminIdToken !== 'string') {
      throw new Error('Unauthorized: Admin ID token is required to commit points to the festival ledger.');
    }

    const adminUser = await AuthService.assertAdmin(params.adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database service unavailable.');
    }

    const activeProfile = await ScoringProfileService.getActiveProfile();
    let entriesCommitted = 0;

    for (const result of params.results) {
      const publishedAt = new Date().toISOString();
      const stampedProfileId = result.scoringProfileId || activeProfile.id;
      const stampedProfileVersion = result.scoringProfileVersion ?? activeProfile.version;

      await admin.from('points_ledger').delete().eq('result_id', result.resultId);

      if (result.ranks.length > 0) {
        const rows = result.ranks.map((rank) => {
          const entryId = `${result.resultId}_${rank.registrationId}`;
          const pts =
            rank.officialPoints !== undefined
              ? rank.officialPoints
              : getChampionshipPointsWithProfile(
                  result.competition.type,
                  rank.grade,
                  rank.rank,
                  activeProfile
                );

          return {
            id: entryId,
            result_id: result.resultId,
            competition_id: result.competition.id,
            competition_code: result.competition.code,
            competition_name: result.competition.name,
            competition_type: result.competition.type,
            team_id: rank.teamId,
            team_code: rank.teamCode,
            team_name: rank.teamName,
            registration_id: rank.registrationId,
            candidate_name: rank.candidateName,
            bib: rank.bib,
            score: rank.score,
            rank: rank.rank,
            grade: rank.grade,
            points: pts,
            status: 'COMMITTED',
            published_at: publishedAt,
            scoring_profile_id: stampedProfileId,
            scoring_profile_version: stampedProfileVersion,
          };
        });

        const { error: insErr } = await admin.from('points_ledger').insert(rows);
        if (insErr) {
          throw new Error(`Unable to commit points ledger: ${insErr.message}`);
        }
      }

      const { error: resErr } = await admin
        .from('results')
        .update({
          result_status: 'PUBLISHED',
          published_date: publishedAt,
          published_by: adminUser.uid,
          scoring_profile_id: stampedProfileId,
          scoring_profile_version: stampedProfileVersion,
          updated_at: publishedAt,
          ...(params.markAnnounced === true
            ? {
                announced: true,
                announced_at: publishedAt,
                announced_by: adminUser.uid,
              }
            : {}),
        })
        .eq('id', result.resultId);
      if (resErr) {
        throw new Error(`Unable to mark result published: ${resErr.message}`);
      }

      entriesCommitted += result.ranks.length;
    }

    await this.syncLeaderboardFromLedger();
    return {
      success: true,
      resultsPublished: params.results.length,
      entriesCommitted,
    };
  }

  static async publishResultPoints(params: {
    resultId: string;
    competition: {
      id: string;
      code: string;
      name: string;
      type: CompetitionType;
    };
    ranks: CompetitionRankInput[];
    scoringProfileId?: string;
    scoringProfileVersion?: number;
    adminIdToken: string;
    scope?: unknown;
    markAnnounced?: boolean;
  }): Promise<{ success: boolean; entriesCommitted: number }> {
    const res = await this.publishResultsPoints({
      results: [
        {
          resultId: params.resultId,
          competition: params.competition,
          ranks: params.ranks,
          scoringProfileId: params.scoringProfileId,
          scoringProfileVersion: params.scoringProfileVersion,
        },
      ],
      adminIdToken: params.adminIdToken,
      markAnnounced: params.markAnnounced,
    });
    return { success: res.success, entriesCommitted: res.entriesCommitted };
  }

  static async reverseResultPoints(
    resultId: string,
    reason: string,
    adminIdToken: string,
    _scopeOverride?: unknown
  ): Promise<boolean> {
    if (!adminIdToken || typeof adminIdToken !== 'string') {
      throw new Error('Unauthorized: Admin ID token is required to reverse points in the festival ledger.');
    }

    await AuthService.assertAdmin(adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) return true;

    const reversedAt = new Date().toISOString();
    const { data: reversedRows } = await admin
      .from('points_ledger')
      .update({
        status: 'REVERSED',
        reversal_reason: reason,
      })
      .eq('result_id', resultId)
      .eq('status', 'COMMITTED')
      .select('team_id');

    await admin
      .from('results')
      .update({
        result_status: 'REVISION_REQUIRED',
        published_date: null,
        announced: false,
        announced_at: null,
        announced_by: null,
        updated_at: reversedAt,
      })
      .eq('id', resultId);

    if (reversedRows && reversedRows.length > 0) {
      await this.syncLeaderboardFromLedger();
    }
    return true;
  }

  static async syncLeaderboardFromLedger(_scope?: unknown): Promise<void> {
    const admin = getSupabaseAdmin();
    if (!admin) return;

    const [{ data: teamRows }, { data: ledgerRows }] = await Promise.all([
      admin.from('teams').select('id, code, name, color'),
      admin.from('points_ledger').select('*').eq('status', 'COMMITTED'),
    ]);

    const teams = teamRows || [];
    const baseTeams = teams.map((t) => ({ id: t.id, code: t.code, name: t.name }));

    const activeLedger: PointsLedgerEntry[] = (ledgerRows || []).map((row) => ({
      id: row.id,
      resultId: row.result_id,
      competitionId: row.competition_id,
      competitionCode: row.competition_code,
      competitionName: row.competition_name,
      competitionType: row.competition_type as CompetitionType,
      teamId: row.team_id,
      teamCode: row.team_code,
      teamName: row.team_name,
      registrationId: row.registration_id,
      candidateName: row.candidate_name,
      bib: row.bib,
      score: Number(row.score || 0),
      rank: (row.rank === 1 || row.rank === 2 || row.rank === 3 ? row.rank : null),
      grade: row.grade as Grade,
      points: Number(row.points || 0),
      status: 'COMMITTED',
      publishedAt: row.published_at,
      scoringProfileId: row.scoring_profile_id || undefined,
      scoringProfileVersion: row.scoring_profile_version ?? undefined,
    }));

    const aggregated = recalculateTeamChampionship(baseTeams, activeLedger);
    if (aggregated.length === 0) return;

    const colorById = new Map(teams.map((t) => [t.id, t.color || '#2563EB']));
    const now = new Date().toISOString();

    const lbRows = aggregated.map((agg) => ({
      team_id: agg.teamId,
      team_code: agg.teamCode,
      team_name: agg.teamName,
      color: colorById.get(agg.teamId) || '#2563EB',
      solo_points: agg.soloPoints,
      group_points: agg.groupPoints,
      total_points: agg.totalPoints,
      first_count: agg.firstCount,
      second_count: agg.secondCount,
      third_count: agg.thirdCount,
      rank: agg.rank,
      last_updated: now,
    }));

    await admin.from('leaderboard').upsert(lbRows, { onConflict: 'team_id' });
  }
}
