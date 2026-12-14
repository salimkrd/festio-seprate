import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import {
  rowToCompetitionRecord,
  rowToGreenRoomRecord,
  rowToJudgeAssignmentRecord,
  rowToRegistrationRecord,
} from '@/lib/supabase/mappers';
import { verifyJudgeAssignment, JudgeAssignmentRecord } from '@/domain/judgeAuth';
import {
  buildGreenRoomRosterSnapshot,
  assertGreenRoomEntryMatchesRegistration,
} from '@/domain/greenRoomRoster';

/**
 * Server API Endpoint for Secure Jury Authentication (/api/judge/login)
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { accessCode, competitionId, secret } = body;

    const cleanCode = (accessCode || '').trim().toUpperCase();
    if (!cleanCode) {
      return NextResponse.json(
        { error: 'Please provide your assigned Juror Access Code (e.g. JRY-4101).' },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json(
        { error: 'Database service unavailable. Please check system configuration.' },
        { status: 503 }
      );
    }

    let assignmentRow = (
      await admin.from('judge_assignments').select('*').eq('access_code', cleanCode).maybeSingle()
    ).data;

    if (!assignmentRow) {
      assignmentRow = (
        await admin.from('judge_assignments').select('*').eq('id', cleanCode.toLowerCase()).maybeSingle()
      ).data;
    }

    if (!assignmentRow) {
      assignmentRow = (
        await admin.from('judge_assignments').select('*').eq('id', cleanCode).maybeSingle()
      ).data;
    }

    if (!assignmentRow) {
      const { data: allRows } = await admin.from('judge_assignments').select('*');
      assignmentRow =
        (allRows || []).find(
          (row) =>
            String(row.access_code || '').trim().toUpperCase() === cleanCode ||
            row.id.toUpperCase() === cleanCode
        ) || null;
    }

    if (!assignmentRow) {
      return NextResponse.json(
        { error: 'Invalid Access Code. Please check the WhatsApp invitation or contact fest conveners.' },
        { status: 404 }
      );
    }

    const assignment = rowToJudgeAssignmentRecord(assignmentRow) as unknown as JudgeAssignmentRecord;

    if (assignment.revoked || assignment.status === 'REVOKED') {
      return NextResponse.json(
        { error: 'This jury assignment has been revoked by the administrator.' },
        { status: 403 }
      );
    }

    if (assignment.expiresAt && new Date(assignment.expiresAt) < new Date()) {
      return NextResponse.json(
        { error: 'This jury access code has expired. Please request a new link from the admin desk.' },
        { status: 403 }
      );
    }

    if (competitionId && assignment.competitionId && assignment.competitionId !== competitionId) {
      return NextResponse.json(
        { error: 'Access denied: This juror assignment is valid for a different stage competition.' },
        { status: 403 }
      );
    }

    const cleanSecret = (secret || '').trim();
    if (assignment.secretHash) {
      if (!cleanSecret) {
        return NextResponse.json(
          { error: 'Juror PIN or Secret is required for authentication.' },
          { status: 401 }
        );
      }
      const authResult = await verifyJudgeAssignment(assignment, cleanSecret);
      if (!authResult.valid) {
        return NextResponse.json(
          { error: `Invalid Juror Secret / PIN (${authResult.reason || 'Verification Failed'}).` },
          { status: 401 }
        );
      }
    } else if (process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { error: 'This juror assignment has no security credentials configured. Please contact the administrator.' },
        { status: 403 }
      );
    }

    let competitionData: Record<string, unknown> | null = null;
    let registrations: Array<{
      id: string;
      codeLetter: string;
      codeIndex: number;
      status: string;
    }> = [];
    let rosterVersion = '';

    const effectiveCompId = assignment.competitionId || competitionId;
    if (effectiveCompId) {
      const { data: compRow } = await admin
        .from('competitions')
        .select('*')
        .eq('id', effectiveCompId)
        .maybeSingle();
      if (compRow) {
        competitionData = rowToCompetitionRecord(compRow);
      }

      try {
        const [{ data: grRows }, { data: regRows }] = await Promise.all([
          admin.from('green_room_assignments').select('*').eq('competition_id', effectiveCompId),
          admin.from('registrations').select('*').eq('competition_id', effectiveCompId),
        ]);

        const roster = buildGreenRoomRosterSnapshot(
          effectiveCompId,
          (grRows || []).map((row) => ({ id: row.id, data: rowToGreenRoomRecord(row) }))
        );
        const approvedRegistrationIds = new Set(
          (regRows || [])
            .filter((row) => String(row.status || '').trim().toUpperCase() === 'APPROVED')
            .map((row) => row.id)
        );
        const registrationById = new Map(
          (regRows || []).map((row) => [row.id, rowToRegistrationRecord(row)])
        );
        for (const entry of roster.entries) {
          if (!approvedRegistrationIds.has(entry.registrationId)) {
            throw new Error(
              `Roster Integrity Error: Code Letter "${entry.codeLetter}" does not point to an approved registration.`
            );
          }
          const liveRegistration = registrationById.get(entry.registrationId);
          if (!liveRegistration) {
            throw new Error(
              'Roster Integrity Error: A Code Letter has no live registration identity record.'
            );
          }
          assertGreenRoomEntryMatchesRegistration(entry, liveRegistration);
        }

        rosterVersion = roster.version;
        registrations = roster.entries.map((item) => ({
          id: item.codeLetter,
          codeLetter: item.codeLetter,
          codeIndex: item.codeIndex,
          status: item.status,
        }));
      } catch (e) {
        const message = e instanceof Error ? e.message : 'unknown roster error';
        console.error('[JudgeLogin] Anonymous roster integrity check failed:', message);
        return NextResponse.json(
          {
            error:
              'The Green Room Code Letter roster could not be verified. Judge access to mark entry is blocked; contact the administrator.',
            code: 'ROSTER_INTEGRITY_ERROR',
          },
          { status: 409, headers: { 'Cache-Control': 'no-store' } }
        );
      }
    }

    const sanitizedAssignment = {
      id: assignment.id,
      judgeName: assignment.judgeName || 'Juror',
      judgePhone: assignment.judgePhone || '',
      competitionId: assignment.competitionId || effectiveCompId,
      competitionCode:
        assignment.competitionCode || (competitionData ? (competitionData.code as string) : 'CMP-X'),
      competitionName:
        assignment.competitionName ||
        (competitionData ? (competitionData.name as string) : 'Stage Competition'),
      categoryName:
        assignment.categoryName ||
        (competitionData ? (competitionData.categoryName as string) : 'General'),
      type: assignment.type || (competitionData ? (competitionData.type as string) : 'SOLO'),
      stageName:
        assignment.stageName || (competitionData ? (competitionData.stageName as string) : 'Main Stage'),
      accessCode: assignment.accessCode,
      issuedAt: assignment.issuedAt || '',
      expiresAt: assignment.expiresAt || '',
      status: assignment.status || 'ACTIVE',
    };

    return NextResponse.json(
      {
        success: true,
        assignment: sanitizedAssignment,
        competition: competitionData,
        contestants: registrations,
        registrations,
        rosterVersion,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: unknown) {
    console.error('[JudgeLogin] Error during authentication:', error);
    const message =
      error instanceof Error ? error.message : 'Internal Server Error during juror verification.';
    const lower = message.toLowerCase();
    const status = lower.includes('not found') ? 404 : lower.includes('unauthorized') ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
