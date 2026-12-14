import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import {
  rowToGreenRoomRecord,
  rowToJudgeAssignmentRecord,
  rowToRegistrationRecord,
} from '@/lib/supabase/mappers';
import { verifyHash, JudgeAssignmentRecord } from '@/domain/judgeAuth';
import {
  buildGreenRoomRosterSnapshot,
  assertGreenRoomEntryMatchesRegistration,
} from '@/domain/greenRoomRoster';

export const dynamic = 'force-dynamic';

function error(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    {
      status,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

/** Returns a server-verified, anonymous-only receipt for an already-submitted scorecard. */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const assignmentId = typeof body?.assignmentId === 'string' ? body.assignmentId.trim() : '';
    const competitionId = typeof body?.competitionId === 'string' ? body.competitionId.trim() : '';
    const secret = typeof body?.secret === 'string' ? body.secret.trim() : '';
    const verificationHash =
      typeof body?.verificationHash === 'string' ? body.verificationHash.trim() : '';

    if (!assignmentId || !competitionId || !secret || !verificationHash) {
      return error(
        'The receipt link is incomplete. Open the receipt from the completed judge session.',
        400
      );
    }

    const admin = getSupabaseAdmin();
    if (!admin) return error('The receipt verification service is temporarily unavailable.', 503);

    const [{ data: assignmentRow }, { data: markEntry }, { data: competitionRow }] = await Promise.all([
      admin.from('judge_assignments').select('*').eq('id', assignmentId).maybeSingle(),
      admin.from('mark_entries').select('*').eq('id', `me-${assignmentId}`).maybeSingle(),
      admin.from('competitions').select('*').eq('id', competitionId).maybeSingle(),
    ]);

    if (!assignmentRow || !markEntry || !competitionRow) {
      return error('The submitted scorecard receipt could not be found.', 404);
    }

    const mappedAssignment = rowToJudgeAssignmentRecord(assignmentRow);
    const assignment = mappedAssignment as unknown as JudgeAssignmentRecord;
    if (
      assignment.competitionId !== competitionId ||
      markEntry.competition_id !== competitionId ||
      markEntry.assignment_id !== assignmentId
    ) {
      return error('The receipt does not match this assigned competition.', 403);
    }
    if (
      assignment.revoked ||
      assignment.status !== 'SUBMITTED' ||
      markEntry.status !== 'SUBMITTED' ||
      markEntry.is_final !== true
    ) {
      return error('This scorecard has not been finalized as an official submission.', 409);
    }

    const storedHash = String(mappedAssignment.verificationHash || markEntry.verification_hash || '');
    if (
      !storedHash ||
      storedHash !== verificationHash ||
      String(markEntry.verification_hash || '') !== verificationHash
    ) {
      return error('The digital verification hash does not match the archived scorecard.', 403);
    }
    if (
      !assignment.secretHash ||
      !assignment.salt ||
      !(await verifyHash(secret, assignment.secretHash, assignment.salt))
    ) {
      return error('Judge session verification failed. Please use the original secure session.', 401);
    }

    const scoreRegistrationIds =
      markEntry.scores && typeof markEntry.scores === 'object' && !Array.isArray(markEntry.scores)
        ? Object.keys(markEntry.scores as Record<string, unknown>)
        : [];
    let anonymousRoster: Array<{ codeLetter: string; codeIndex: number }> = [];
    if (Array.isArray(markEntry.anonymous_roster)) {
      anonymousRoster = (markEntry.anonymous_roster as Array<unknown>)
        .filter((item): item is { codeLetter?: unknown; codeIndex?: unknown } =>
          Boolean(item && typeof item === 'object')
        )
        .filter((item) => /^[A-Z]{1,2}$/.test(String(item.codeLetter || '').toUpperCase()))
        .map((item) => ({
          codeLetter: String(item.codeLetter).toUpperCase(),
          codeIndex: Number.isFinite(Number(item.codeIndex)) ? Number(item.codeIndex) : 0,
        }));
    }

    if (Array.isArray(markEntry.code_registration_snapshot)) {
      const [{ data: grRows }, { data: regRows }] = await Promise.all([
        admin.from('green_room_assignments').select('*').eq('competition_id', competitionId),
        admin.from('registrations').select('*').eq('competition_id', competitionId),
      ]);
      const roster = buildGreenRoomRosterSnapshot(
        competitionId,
        (grRows || []).map((row) => ({ id: row.id, data: rowToGreenRoomRecord(row) }))
      );
      const registrationById = new Map(
        (regRows || []).map((row) => [row.id, rowToRegistrationRecord(row)])
      );
      for (const entry of roster.entries) {
        const liveRegistration = registrationById.get(entry.registrationId);
        if (
          !liveRegistration ||
          String(liveRegistration.status || '').trim().toUpperCase() !== 'APPROVED'
        ) {
          throw new Error(
            'Roster Integrity Error: The receipt cannot be matched to an approved registration.'
          );
        }
        assertGreenRoomEntryMatchesRegistration(entry, liveRegistration);
      }
      const archivedMapping = (markEntry.code_registration_snapshot as Array<unknown>)
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          registrationId: String(item.registrationId || ''),
          codeLetter: String(item.codeLetter || '').trim().toUpperCase(),
          codeIndex: Number(item.codeIndex),
        }))
        .sort((a, b) => a.codeIndex - b.codeIndex);
      const currentMapping = roster.entries.map(({ registrationId, codeLetter, codeIndex }) => ({
        registrationId,
        codeLetter,
        codeIndex,
      }));
      if (
        markEntry.roster_version !== roster.version ||
        JSON.stringify(archivedMapping) !== JSON.stringify(currentMapping)
      ) {
        return error(
          'The archived scorecard no longer matches the verified Green Room Code Letter roster.',
          409
        );
      }

      const expectedRegistrationIds = roster.entries.map((entry) => entry.registrationId).sort();
      if (
        JSON.stringify(scoreRegistrationIds.slice().sort()) !==
        JSON.stringify(expectedRegistrationIds)
      ) {
        return error(
          'The archived scorecard does not contain marks for the exact verified Green Room roster.',
          409
        );
      }
      const expectedAnonymousRoster = roster.entries.map(({ codeLetter, codeIndex }) => ({
        codeLetter,
        codeIndex,
      }));
      if (JSON.stringify(anonymousRoster) !== JSON.stringify(expectedAnonymousRoster)) {
        return error(
          'The archived anonymous Code Letter receipt does not match the verified Green Room roster.',
          409
        );
      }
    } else if (anonymousRoster.length === 0 && scoreRegistrationIds.length > 0) {
      const [{ data: grRows }, { data: regRows }] = await Promise.all([
        admin.from('green_room_assignments').select('*').eq('competition_id', competitionId),
        admin.from('registrations').select('*').eq('competition_id', competitionId),
      ]);
      const roster = buildGreenRoomRosterSnapshot(
        competitionId,
        (grRows || []).map((row) => ({ id: row.id, data: rowToGreenRoomRecord(row) }))
      );
      const registrationById = new Map(
        (regRows || []).map((row) => [row.id, rowToRegistrationRecord(row)])
      );
      for (const entry of roster.entries) {
        const liveRegistration = registrationById.get(entry.registrationId);
        if (
          !liveRegistration ||
          String(liveRegistration.status || '').trim().toUpperCase() !== 'APPROVED'
        ) {
          throw new Error(
            'Roster Integrity Error: The receipt cannot be matched to an approved registration.'
          );
        }
        assertGreenRoomEntryMatchesRegistration(entry, liveRegistration);
      }
      anonymousRoster = scoreRegistrationIds
        .map((registrationId) => {
          const item = roster.registrationToCode.get(registrationId);
          return item ? { codeLetter: item.codeLetter, codeIndex: item.codeIndex } : undefined;
        })
        .filter((item): item is { codeLetter: string; codeIndex: number } => Boolean(item));
      if (anonymousRoster.length !== scoreRegistrationIds.length) {
        return error('The legacy scorecard cannot be matched to the verified Green Room roster.', 409);
      }
    }

    anonymousRoster.sort((a, b) => a.codeIndex - b.codeIndex);
    return NextResponse.json(
      {
        success: true,
        verificationHash: storedHash,
        submittedAt: String(markEntry.submitted_at || mappedAssignment.submittedAt || ''),
        marksRecorded: scoreRegistrationIds.length,
        competition: {
          id: competitionRow.id,
          code: String(competitionRow.code || assignment.competitionCode || ''),
          name: String(competitionRow.name || assignment.competitionName || ''),
          categoryName: String(competitionRow.category_name || assignment.categoryName || ''),
          type: String(competitionRow.type || assignment.type || ''),
          stageName: String(competitionRow.stage_name || assignment.stageName || ''),
        },
        contestants: anonymousRoster,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'unknown error';
    console.error('[JudgeConfirmation] Receipt verification failed:', message);
    if (message.includes('Roster Integrity Error')) {
      return error(
        'The official receipt cannot be matched to a verified Green Room Code Letter roster.',
        409
      );
    }
    return error(
      'The official receipt could not be verified. Please retry using the original judge session.',
      500
    );
  }
}
