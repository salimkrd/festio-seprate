import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { AuthService } from '@/services/authService';
import { ThemeService } from '@/services/themeService';
import { PosterService } from '@/services/posterService';
import { PRIMARY_FESTIVAL_ID } from '@/lib/festival/scope';
import {
  mapStoredCategory,
  mapStoredCompetition,
  mapStoredResult,
  mapStoredSchedule,
  mapStoredStage,
  mapStoredTeam,
} from '@/domain/festMappers';
import {
  rowToCategoryRecord,
  rowToCompetitionRecord,
  rowToJudgeAssignmentRecord,
  rowToParticipantRecord,
  rowToRegistrationRecord,
  rowToResultRecord,
  rowToScheduleRecord,
  rowToStageRecord,
  rowToTeamRecord,
} from '@/lib/supabase/mappers';
import { handleApiError } from '@/lib/apiErrorHelper';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized: Missing authentication token.' }, { status: 401 });
    }

    const user = await AuthService.verifySession(token);
    if (!['ADMIN', 'SUPER_ADMIN', 'TEAM_MANAGER', 'GREEN_ROOM_STAFF'].includes(user.role)) {
      return NextResponse.json({ error: 'Unauthorized: Staff access required.' }, { status: 403 });
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';

    const [
      theme,
      teamsRes,
      leaderboardRes,
      teamPrivateRes,
      categoriesRes,
      competitionsRes,
      stagesRes,
      schedulesRes,
      resultsRes,
      posters,
    ] = await Promise.all([
      ThemeService.getPublishedTheme().catch(() => null),
      admin.from('teams').select('*'),
      admin.from('leaderboard').select('*'),
      isAdmin ? admin.from('team_private').select('*') : Promise.resolve({ data: [] }),
      admin.from('categories').select('*'),
      admin.from('competitions').select('*'),
      admin.from('stages').select('*'),
      admin.from('schedules').select('*'),
      isAdmin
        ? admin.from('results').select('*')
        : admin.from('results').select('*').eq('result_status', 'PUBLISHED'),
      isAdmin
        ? PosterService.listAdmin(token).catch(() => [])
        : PosterService.listReleased().catch(() => []),
    ]);

    const lbByTeamId = new Map((leaderboardRes.data || []).map((row) => [row.team_id, row]));
    const privByTeamId = new Map((teamPrivateRes.data || []).map((row) => [row.team_id, row]));

    const teams = (teamsRes.data || []).map((row, idx) => {
      const priv = privByTeamId.get(row.id);
      const merged = {
        ...rowToTeamRecord(row, lbByTeamId.get(row.id)),
        ...(priv
          ? {
              managerUid: priv.manager_uid || undefined,
              managerName: priv.manager_name || undefined,
              managerEmail: priv.manager_email || undefined,
              managerPhone: priv.manager_phone || undefined,
              portalAccess: priv.portal_access,
              provisioningStatus: priv.provisioning_status,
              invitationStatus: priv.invitation_status,
              invitationExpiresAt: priv.invitation_expires_at || undefined,
              invitationSentAt: priv.invitation_sent_at || undefined,
              invitationRedeemedAt: priv.invitation_redeemed_at || undefined,
              invitationRevokedAt: priv.invitation_revoked_at || undefined,
              invitationRedeemed: priv.invitation_redeemed,
              invitationProvider: priv.invitation_provider || undefined,
              lastDeliveryError: priv.last_delivery_error || undefined,
            }
          : {}),
      };
      return mapStoredTeam(row.id, merged, idx + 1, { sanitizePublic: !isAdmin });
    });

    let participants: Array<Record<string, unknown>> = [];
    let registrations: Array<Record<string, unknown>> = [];
    let judgeAssignments: Array<Record<string, unknown>> = [];
    let lockedRegistrationIds: string[] = [];
    const entriesCountByCompetitionId = new Map<string, number>();

    const tallyCompetitionEntries = (rows: Array<{ competition_id: string | null; status: string | null }>) => {
      for (const r of rows) {
        if (!r.competition_id) continue;
        if (r.status === 'REJECTED' || r.status === 'CANCELLED') continue;
        entriesCountByCompetitionId.set(
          r.competition_id,
          (entriesCountByCompetitionId.get(r.competition_id) || 0) + 1
        );
      }
    };

    if (isAdmin) {
      const [partRes, regRes, assignRes, grRes, grRepRes] = await Promise.all([
        admin.from('participants').select('*'),
        admin.from('registrations').select('*'),
        admin.from('judge_assignments').select('*'),
        admin.from('green_room_assignments').select('registration_id'),
        admin.from('green_room_reports').select('registration_id').eq('report_status', 'REPORTED'),
      ]);
      participants = (partRes.data || []).map(rowToParticipantRecord);
      registrations = (regRes.data || []).map(rowToRegistrationRecord);
      tallyCompetitionEntries(regRes.data || []);
      judgeAssignments = (assignRes.data || []).map((row) => ({
        ...rowToJudgeAssignmentRecord(row),
        status: row.status === 'ACTIVE' ? 'NOT_STARTED' : row.status,
      }));
      lockedRegistrationIds = Array.from(
        new Set([
          ...(grRes.data || []).map((r) => r.registration_id),
          ...(grRepRes.data || []).map((r) => r.registration_id),
        ].filter(Boolean))
      );
    } else if (user.role === 'GREEN_ROOM_STAFF') {
      const [approvedRes, allCountsRes] = await Promise.all([
        admin.from('registrations').select('*').eq('status', 'APPROVED'),
        admin.from('registrations').select('competition_id, status'),
      ]);
      registrations = (approvedRes.data || []).map(rowToRegistrationRecord);
      tallyCompetitionEntries(allCountsRes.data || []);
    } else if (user.role === 'TEAM_MANAGER' && user.teamId) {
      const [partRes, regRes, grRes, grRepRes, allCountsRes] = await Promise.all([
        admin.from('participants').select('*').eq('team_id', user.teamId),
        admin.from('registrations').select('*').eq('team_id', user.teamId),
        admin.from('green_room_assignments').select('registration_id').eq('team_id', user.teamId),
        admin
          .from('green_room_reports')
          .select('registration_id')
          .eq('team_id', user.teamId)
          .eq('report_status', 'REPORTED'),
        admin.from('registrations').select('competition_id, status'),
      ]);
      participants = (partRes.data || []).map(rowToParticipantRecord);
      registrations = (regRes.data || []).map(rowToRegistrationRecord);
      tallyCompetitionEntries(allCountsRes.data || []);
      lockedRegistrationIds = Array.from(
        new Set([
          ...(grRes.data || []).map((r) => r.registration_id),
          ...(grRepRes.data || []).map((r) => r.registration_id),
        ].filter(Boolean))
      );
    }

    return NextResponse.json(
      {
        festivalId: PRIMARY_FESTIVAL_ID,
        role: user.role,
        teamId: user.teamId || null,
        generatedAt: new Date().toISOString(),
        theme,
        teams,
        categories: (categoriesRes.data || []).map((row) =>
          mapStoredCategory(row.id, rowToCategoryRecord(row))
        ),
        competitions: (competitionsRes.data || []).map((row) =>
          mapStoredCompetition(row.id, {
            ...rowToCompetitionRecord(row),
            entriesCount: entriesCountByCompetitionId.get(row.id) || 0,
          })
        ),
        stages: (stagesRes.data || []).map((row) =>
          mapStoredStage(row.id, rowToStageRecord(row))
        ),
        schedules: (schedulesRes.data || []).map((row) =>
          mapStoredSchedule(row.id, rowToScheduleRecord(row))
        ),
        results: (resultsRes.data || []).map((row) =>
          mapStoredResult(row.id, rowToResultRecord(row))
        ),
        posters,
        participants,
        registrations,
        judgeAssignments,
        lockedRegistrationIds,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
