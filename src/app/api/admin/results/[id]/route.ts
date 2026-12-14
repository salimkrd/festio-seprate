import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { PointsLedgerService } from '@/services/pointsLedgerService';
import { JudgeService } from '@/services/judgeService';
import { ScoringProfileService } from '@/services/scoringProfileService';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import {
  rowToCompetitionRecord,
  rowToRegistrationRecord,
  rowToResultRecord,
} from '@/lib/supabase/mappers';
import {
  calculateGradeFromPercentageWithProfile,
  getChampionshipPointsWithProfile,
  Grade,
} from '@/domain/scoring';
import {
  recoverResultRankIntegrity,
  type RegistrationIdentityRecord,
  type GreenRoomAssignmentIdentityRecord,
} from '@/domain/resultRankIntegrity';
import type { CompetitionResult } from '@/types/fest';
import type { Json } from '@/types/supabase';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authorization = req.headers.get('authorization') || '';
    const adminIdToken = authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : '';
    if (!adminIdToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing administrator authentication token.' },
        { status: 401 }
      );
    }

    const adminUser = await AuthService.assertAdmin(adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const { id } = await params;
    const body = await req.json();

    const { data: resultRow } = await admin.from('results').select('*').eq('id', id).maybeSingle();
    if (!resultRow) {
      return NextResponse.json({ error: 'Result not found.' }, { status: 404 });
    }

    const result = rowToResultRecord(resultRow) as unknown as CompetitionResult;

    if (body.action === 'CONFIRM') {
      if (!['READY_FOR_REVIEW', 'REVISION_REQUIRED'].includes(result.resultStatus)) {
        return NextResponse.json(
          { error: 'Validation Error: Result is not eligible for rank confirmation.' },
          { status: 400 }
        );
      }
      if (result.marksStatus !== 'COMPLETE') {
        return NextResponse.json(
          { error: 'Validation Error: Submitted marks must be complete before confirmation.' },
          { status: 400 }
        );
      }
      if (!Array.isArray(body.ranks) || body.ranks.length === 0) {
        return NextResponse.json(
          { error: 'Validation Error: Result ranks must be an array.' },
          { status: 400 }
        );
      }

      const { data: compRow } = await admin
        .from('competitions')
        .select('*')
        .eq('id', result.competitionId)
        .maybeSingle();
      if (!compRow) {
        return NextResponse.json(
          { error: 'Validation Error: Competition no longer exists.' },
          { status: 400 }
        );
      }

      const maxMarks = 100;
      const rawRanks = body.ranks as Array<Record<string, unknown>>;
      if (
        rawRanks.some(
          (rank) =>
            !rank ||
            typeof rank !== 'object' ||
            typeof rank.registrationId !== 'string' ||
            !rank.registrationId.trim() ||
            typeof rank.score !== 'number' ||
            !Number.isFinite(rank.score) ||
            rank.score < 0 ||
            rank.score > maxMarks ||
            ![1, 2, 3, null].includes(rank.rank as number | null)
        )
      ) {
        throw new Error(
          'Validation Error: Result ranks contain invalid registration, mark or position data.'
        );
      }

      const rankRegIds = Array.from(new Set(rawRanks.map((r) => String(r.registrationId))));

      const [{ data: sourceRows }, { data: targetRegRows }, { data: grRows }] = await Promise.all([
        admin.from('registrations').select('*').in('id', rankRegIds),
        admin.from('registrations').select('*').eq('competition_id', result.competitionId),
        admin.from('green_room_assignments').select('*').eq('competition_id', result.competitionId),
      ]);

      const sourceById = new Map(
        (sourceRows || []).map((row) => [
          row.id,
          rowToRegistrationRecord(row) as unknown as RegistrationIdentityRecord,
        ])
      );
      const targetRegistrations = (targetRegRows || []).map(
        (row) => rowToRegistrationRecord(row) as unknown as RegistrationIdentityRecord
      );
      const greenRoomAssignments = (grRows || []).map((row) => ({
        id: row.id,
        competitionId: row.competition_id,
        registrationId: row.registration_id,
        participantId: row.participant_id || undefined,
        participantName: row.participant_name,
        teamId: row.team_id,
        teamCode: row.team_code,
        teamName: row.team_name,
        chestNumber: row.chest_number,
        codeLetter: row.code_letter,
      })) as unknown as GreenRoomAssignmentIdentityRecord[];

      const currentCompetition = rowToCompetitionRecord(compRow);

      const foreignCompetitionIds = Array.from(
        new Set(
          (sourceRows || [])
            .filter((row) => row.competition_id !== result.competitionId)
            .map((row) => String(row.competition_id || ''))
            .filter(Boolean)
        )
      );

      const duplicateCompetitionIds = new Set<string>();
      if (foreignCompetitionIds.length > 0) {
        const { data: foreignCompRows } = await admin
          .from('competitions')
          .select('*')
          .in('id', foreignCompetitionIds);
        const normalizeIdentity = (value: unknown) =>
          String(value ?? '')
            .trim()
            .toLocaleLowerCase()
            .replace(/\s+/g, ' ');
        for (const candidateRow of foreignCompRows || []) {
          const candidate = rowToCompetitionRecord(candidateRow);
          const isExactDuplicate =
            normalizeIdentity(candidate.code) === normalizeIdentity(currentCompetition.code) &&
            normalizeIdentity(candidate.name) === normalizeIdentity(currentCompetition.name) &&
            normalizeIdentity(candidate.categoryId) ===
              normalizeIdentity(currentCompetition.categoryId) &&
            normalizeIdentity(candidate.type) === normalizeIdentity(currentCompetition.type);
          if (isExactDuplicate) duplicateCompetitionIds.add(candidateRow.id);
        }
      }

      const {
        ranks: recoveredRanks,
        recoveredFromGreenRoomAssignments,
      } = recoverResultRankIntegrity({
        competitionId: result.competitionId,
        ranks: rawRanks.map((rank) => ({
          rank: rank.rank as 1 | 2 | 3 | null,
          registrationId: String(rank.registrationId),
          bib: typeof rank.bib === 'string' ? rank.bib : '',
          candidateName: typeof rank.candidateName === 'string' ? rank.candidateName : '',
          teamId: typeof rank.teamId === 'string' ? rank.teamId : '',
          teamCode: typeof rank.teamCode === 'string' ? rank.teamCode : '',
          teamName: typeof rank.teamName === 'string' ? rank.teamName : '',
          teamColor: typeof rank.teamColor === 'string' ? rank.teamColor : '#2563EB',
          score: rank.score as number,
          grade: typeof rank.grade === 'string' ? (rank.grade as Grade) : 'NO_GRADE',
          officialPoints: 0,
          totalEarnedPoints: 0,
          codeLetter: typeof rank.codeLetter === 'string' ? rank.codeLetter : undefined,
        })),
        sourceRegistrations: rankRegIds.map((regId) => sourceById.get(regId)),
        targetRegistrations,
        duplicateCompetitionIds,
        greenRoomAssignments,
      });

      const activeProfile = await ScoringProfileService.getActiveProfile();
      const ranks = recoveredRanks.map((rank) => {
        const percentage = (rank.score / maxMarks) * 100;
        const grade = calculateGradeFromPercentageWithProfile(percentage, activeProfile);
        const position = rank.rank;
        const points = getChampionshipPointsWithProfile(
          result.type,
          grade as Grade,
          position,
          activeProfile
        );
        return {
          ...rank,
          grade,
          officialPoints: points,
          totalEarnedPoints: points,
        };
      });

      await admin
        .from('results')
        .update({
          ranks: ranks as unknown as NonNullable<Json>,
          scoring_profile_id: activeProfile.id,
          scoring_profile_version: activeProfile.version,
          result_status: 'READY_TO_PUBLISH',
          marks_status: 'COMPLETE',
          updated_at: new Date().toISOString(),
        })
        .eq('id', id);

      return NextResponse.json(
        {
          success: true,
          ranks,
          recoveredFromGreenRoomAssignments,
        },
        { status: 200 }
      );
    }

    if (body.action === 'PUBLISH') {
      if (result.resultStatus !== 'READY_TO_PUBLISH') {
        return NextResponse.json(
          { error: 'Validation Error: Result is not ready for publication.' },
          { status: 400 }
        );
      }
      const markAnnounced = body.markAnnounced === true;
      const resultRanks = Array.isArray(result.ranks) ? result.ranks : [];
      const outcome = await PointsLedgerService.publishResultPoints({
        resultId: id,
        competition: {
          id: result.competitionId,
          code: result.competitionCode,
          name: result.competitionName,
          type: result.type,
        },
        ranks: resultRanks,
        scoringProfileId: result.scoringProfileId || undefined,
        scoringProfileVersion:
          typeof result.scoringProfileVersion === 'number'
            ? result.scoringProfileVersion
            : undefined,
        adminIdToken,
        markAnnounced,
      });
      return NextResponse.json(outcome, { status: 200 });
    }

    if (body.action === 'ANNOUNCE') {
      if (!['READY_TO_PUBLISH', 'PUBLISHED'].includes(result.resultStatus)) {
        return NextResponse.json(
          { error: 'Validation Error: Result must be confirmed before it can be marked as announced.' },
          { status: 400 }
        );
      }
      const announcedAt = new Date().toISOString();
      await admin
        .from('results')
        .update({
          announced: true,
          announced_at: announcedAt,
          announced_by: adminUser.uid,
          updated_at: announcedAt,
        })
        .eq('id', id);
      return NextResponse.json(
        {
          success: true,
          announced: true,
          announcedAt,
          announcedBy: adminUser.uid,
        },
        { status: 200 }
      );
    }

    if (body.action === 'UNANNOUNCE') {
      const updatedAt = new Date().toISOString();
      await admin
        .from('results')
        .update({
          announced: false,
          announced_at: null,
          announced_by: null,
          updated_at: updatedAt,
        })
        .eq('id', id);
      return NextResponse.json(
        {
          success: true,
          announced: false,
          announcedAt: null,
          announcedBy: null,
        },
        { status: 200 }
      );
    }

    if (body.action === 'UNPUBLISH') {
      if (result.resultStatus !== 'PUBLISHED') {
        return NextResponse.json(
          { error: 'Validation Error: Only published results can be unpublished.' },
          { status: 400 }
        );
      }
      const success = await PointsLedgerService.reverseResultPoints(
        id,
        typeof body.reason === 'string' && body.reason.trim()
          ? body.reason.trim()
          : 'Administrative review',
        adminIdToken
      );
      let resultRecalculated = false;
      if (success && result.competitionId) {
        await JudgeService.refreshResultForCompetition(result.competitionId);
        const { data: refreshed } = await admin
          .from('results')
          .select('result_status')
          .eq('id', id)
          .maybeSingle();
        resultRecalculated = refreshed?.result_status === 'READY_FOR_REVIEW';
      }
      return NextResponse.json({ success, resultRecalculated }, { status: 200 });
    }

    return NextResponse.json(
      { error: 'Validation Error: action must be CONFIRM, PUBLISH, UNPUBLISH, ANNOUNCE, or UNANNOUNCE.' },
      { status: 400 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    const status = message.toLowerCase().includes('unauthorized')
      ? 401
      : message.toLowerCase().includes('validation error')
        ? 400
        : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
