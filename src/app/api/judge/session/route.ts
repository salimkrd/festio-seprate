import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import {
  rowToGreenRoomRecord,
  rowToJudgeAssignmentRecord,
  rowToRegistrationRecord,
} from '@/lib/supabase/mappers';
import { verifyJudgeAssignment, JudgeAssignmentRecord } from '@/domain/judgeAuth';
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

/**
 * Returns only the assigned competition rubric, anonymous Green Room code letters,
 * and the current draft scorecard.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const assignmentId = typeof body?.assignmentId === 'string' ? body.assignmentId.trim() : '';
    const competitionId = typeof body?.competitionId === 'string' ? body.competitionId.trim() : '';
    const secret = typeof body?.secret === 'string' ? body.secret.trim() : '';

    if (!assignmentId || !competitionId || !secret) {
      return error(
        'The secure judge session is incomplete. Sign in again using the official invitation.',
        400
      );
    }

    const admin = getSupabaseAdmin();
    if (!admin) return error('The judging service is temporarily unavailable. Please try again.', 503);

    const { data: assignmentRow } = await admin
      .from('judge_assignments')
      .select('*')
      .eq('id', assignmentId)
      .maybeSingle();
    if (!assignmentRow) return error('This judge assignment could not be found. Sign in again.', 404);

    const mappedAssignment = rowToJudgeAssignmentRecord(assignmentRow);
    const assignment = mappedAssignment as unknown as JudgeAssignmentRecord;
    if (assignment.competitionId !== competitionId) {
      return error('This secure link does not match the assigned competition.', 403);
    }
    if (assignment.revoked || assignment.status === 'REVOKED') {
      return error('This judge assignment has been revoked by the administrator.', 403);
    }

    const isSubmitted = assignment.status === 'SUBMITTED';
    if (
      !isSubmitted &&
      (assignment.status === 'EXPIRED' ||
        (assignment.expiresAt && new Date(assignment.expiresAt).getTime() < Date.now()))
    ) {
      return error('This judge assignment has expired. Contact the festival administrator.', 410);
    }

    const verification = await verifyJudgeAssignment(assignment, secret);
    if (!verification.valid) {
      return error('The secure judge session could not be verified. Please sign in again.', 401);
    }

    const [{ data: compRow }, { data: grRows }, { data: rawMarkEntry }, { data: regRows }] =
      await Promise.all([
        admin.from('competitions').select('*').eq('id', competitionId).maybeSingle(),
        admin.from('green_room_assignments').select('*').eq('competition_id', competitionId),
        admin.from('mark_entries').select('*').eq('id', `me-${assignmentId}`).maybeSingle(),
        admin.from('registrations').select('*').eq('competition_id', competitionId),
      ]);

    if (!compRow) return error('The assigned competition is no longer available.', 404);
    const criteria = Array.isArray(compRow.criteria)
      ? (compRow.criteria as Array<Record<string, unknown>>)
          .map((item) => ({
            id: String(item.id || ''),
            name: String(item.name || ''),
            maxMarks: Number(item.maxMarks || 0),
          }))
          .filter((item) => Boolean(item.id && item.name && Number.isFinite(item.maxMarks) && item.maxMarks > 0))
      : [];

    const rosterSnapshot = buildGreenRoomRosterSnapshot(
      competitionId,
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
    for (const entry of rosterSnapshot.entries) {
      if (!approvedRegistrationIds.has(entry.registrationId)) {
        throw new Error(
          `Roster Integrity Error: Code Letter "${entry.codeLetter}" does not point to an approved registration. Judging has been blocked.`
        );
      }
      const liveRegistration = registrationById.get(entry.registrationId);
      if (!liveRegistration) {
        throw new Error('Roster Integrity Error: A Code Letter has no live registration identity record.');
      }
      assertGreenRoomEntryMatchesRegistration(entry, liveRegistration);
    }

    const roster = rosterSnapshot.entries;
    const codeByRegistration = new Map<string, string>(
      roster.map((item) => [item.registrationId, item.codeLetter] as [string, string])
    );
    const rawScores =
      rawMarkEntry?.status === 'DRAFT' &&
      rawMarkEntry.scores &&
      typeof rawMarkEntry.scores === 'object' &&
      !Array.isArray(rawMarkEntry.scores)
        ? (rawMarkEntry.scores as Record<string, unknown>)
        : {};

    const draftScores: Record<string, Record<string, number> | number> = {};
    let staleDraft = false;
    for (const [registrationId, value] of Object.entries(rawScores)) {
      const codeLetter = codeByRegistration.get(registrationId);
      if (!codeLetter) {
        staleDraft = true;
        continue;
      }
      draftScores[codeLetter] = value as Record<string, number> | number;
    }

    return NextResponse.json(
      {
        success: true,
        isSubmitted,
        verificationHash: isSubmitted
          ? mappedAssignment.verificationHash || rawMarkEntry?.verification_hash || ''
          : '',
        submittedAt: isSubmitted
          ? mappedAssignment.submittedAt || rawMarkEntry?.submitted_at || ''
          : '',
        assignment: {
          id: assignmentRow.id,
          competitionId,
          status: assignment.status || 'ACTIVE',
          expiresAt: assignment.expiresAt || '',
        },
        competition: {
          id: compRow.id,
          code: String(compRow.code || assignment.competitionCode || ''),
          name: String(compRow.name || assignment.competitionName || ''),
          categoryName: String(compRow.category_name || assignment.categoryName || ''),
          type: String(compRow.type || assignment.type || ''),
          stageName: String(compRow.stage_name || assignment.stageName || ''),
          criteria,
        },
        contestants: roster.map(({ codeLetter, codeIndex, status }) => ({
          codeLetter,
          codeIndex,
          status,
        })),
        rosterVersion: rosterSnapshot.version,
        scores: isSubmitted ? {} : draftScores,
        draftRemarks: rawMarkEntry?.status === 'DRAFT' ? String(rawMarkEntry.remarks || '') : '',
        draftUpdatedAt: rawMarkEntry?.status === 'DRAFT' ? String(rawMarkEntry.updated_at || '') : '',
        staleDraft,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'unknown error';
    console.error('[JudgeSession] Unable to load assigned judge session:', message);
    if (message.includes('Roster Integrity Error')) {
      return error(
        'The anonymous Green Room roster has an integrity problem. Mark entry has been blocked; contact the administrator to reconcile the Code Letters.',
        409
      );
    }
    return error('The assigned judge session could not be loaded. Check your connection and retry.', 500);
  }
}
