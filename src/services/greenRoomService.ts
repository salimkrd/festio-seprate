/**
 * Green Room Management Service (Supabase Postgres)
 *
 * Features:
 * 1. Code Letter Assignment (A..Z, AA..ZZ) per competition with DB unique constraints.
 * 2. Idempotent check-ins: repeated scans return existing code assignment.
 * 3. Group competition support: one code letter per group registration.
 * 4. Safe reassignment rules with mandatory reasoning and audit trail.
 * 5. Contestant status transitions (CHECKED_IN, ON_STAGE, COMPLETED, ABSENT).
 * 6. Strict RBAC (Admin & Green Room Staff only).
 */

import { getRandomAvailableCodeLetter } from './greenRoomCodeAllocator';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { writeAuditLog } from '@/lib/supabase/audit';
import { rowToRegistrationRecord } from '@/lib/supabase/mappers';
import { AuthService } from './authService';
import { codeLetterToIndex, isValidCodeLetter, parseParticipantQrPayload } from '@/domain/greenRoom';
import { QrSignerService } from './qrSignerService';
import { GreenRoomContestantStatus } from '@/types/fest';
import { FirestoreGreenRoomAssignment } from '@/types/firestore';
import {
  buildGreenRoomRosterSnapshot,
  assertGreenRoomEntryMatchesRegistration,
} from '@/domain/greenRoomRoster';
import type { Database, Json } from '@/types/supabase';

type GrRow = Database['public']['Tables']['green_room_assignments']['Row'];

function rowToGreenRoomRecord(row: GrRow): FirestoreGreenRoomAssignment {
  return {
    id: row.id,
    competitionId: row.competition_id,
    competitionCode: row.competition_code,
    competitionName: row.competition_name,
    categoryId: row.category_id,
    categoryName: row.category_name,
    stageId: row.stage_id,
    stageName: row.stage_name,
    registrationId: row.registration_id,
    registrationCode: row.registration_code,
    ...(row.participant_id ? { participantId: row.participant_id } : {}),
    participantName: row.participant_name,
    ...(row.participant_name_snapshot ? { participantNameSnapshot: row.participant_name_snapshot } : {}),
    teamId: row.team_id,
    teamCode: row.team_code,
    teamName: row.team_name,
    chestNumber: row.chest_number,
    type: row.type as 'SOLO' | 'GROUP',
    ...(Array.isArray(row.group_members) && row.group_members.length > 0
      ? { groupMembers: row.group_members.map(String) }
      : {}),
    ...(Array.isArray(row.group_member_ids)
      ? { groupMemberIds: row.group_member_ids.map(String) }
      : {}),
    ...(Array.isArray(row.group_member_snapshots) && row.group_member_snapshots.length > 0
      ? {
          groupMemberSnapshots: row.group_member_snapshots as Array<{
            id: string;
            name: string;
            bib: string;
          }>,
        }
      : {}),
    ...(row.group_leader_id ? { groupLeaderId: row.group_leader_id } : {}),
    ...(row.group_size !== null ? { groupSize: row.group_size } : {}),
    codeLetter: row.code_letter,
    codeIndex: row.code_index,
    status: row.status as GreenRoomContestantStatus,
    checkedInAt: row.checked_in_at,
    checkedInBy: row.checked_in_by,
    checkedInByRole: row.checked_in_by_role as 'ADMIN' | 'GREEN_ROOM_STAFF',
    ...(row.notes ? { notes: row.notes } : {}),
    ...(row.reassigned_from ? { reassignedFrom: row.reassigned_from } : {}),
    ...(row.reassigned_at ? { reassignedAt: row.reassigned_at } : {}),
    ...(row.reassignment_reason ? { reassignmentReason: row.reassignment_reason } : {}),
    ...(row.check_in_method
      ? { checkInMethod: row.check_in_method as 'QR_SCAN' | 'MANUAL_LOOKUP' }
      : {}),
    qrVerified: row.qr_verified,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CheckInContestantParams {
  competitionId: string;
  participantIdentifier: string;
  checkInMethod?: 'QR_SCAN' | 'MANUAL_LOOKUP';
  manualCodeLetter?: string;
  notes?: string;
  operatorIdToken: string;
  scope?: unknown;
}

export interface CheckInResult {
  success: boolean;
  assignment: FirestoreGreenRoomAssignment;
  isExisting: boolean;
  checkInMethod: 'QR_SCAN' | 'MANUAL_LOOKUP';
  qrVerified: boolean;
  message: string;
}

export interface ReassignCodeParams {
  competitionId: string;
  registrationId: string;
  newCodeLetter: string;
  reason: string;
  operatorIdToken: string;
  scope?: unknown;
}

export interface UpdateStatusParams {
  competitionId: string;
  registrationId: string;
  status: GreenRoomContestantStatus;
  operatorIdToken: string;
  scope?: unknown;
}

export class GreenRoomService {
  static async checkInContestant(params: CheckInContestantParams): Promise<CheckInResult> {
    const operator = await AuthService.assertAdminOrGreenRoom(params.operatorIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database Unavailable: Cannot process Green Room check-in.');
    }

    const { competitionId, participantIdentifier, manualCodeLetter, notes } = params;
    if (!competitionId || !participantIdentifier) {
      throw new Error('Validation Error: competitionId and participantIdentifier are required.');
    }

    const { data: compRow } = await admin
      .from('competitions')
      .select('*')
      .eq('id', competitionId)
      .maybeSingle();

    if (!compRow) {
      throw new Error(`Validation Error: Competition "${competitionId}" not found.`);
    }

    const parsedQr = parseParticipantQrPayload(participantIdentifier);
    const requestedMethod = params.checkInMethod;

    let resolvedMethod: 'QR_SCAN' | 'MANUAL_LOOKUP';
    let qrVerified = false;
    const isSignedQrFormat =
      (parsedQr.format === 'JSON_PAYLOAD' || parsedQr.format === 'COMPACT_V4') &&
      Boolean(parsedQr.token);

    if (requestedMethod === 'QR_SCAN') {
      if (!isSignedQrFormat || !parsedQr.token) {
        throw new Error(
          'Validation Error: QR_SCAN requires an authentic server-signed QR payload. Plain identifiers and manual searches must use MANUAL_LOOKUP.'
        );
      }
      if (
        !QrSignerService.verifyParticipantQrToken(
          parsedQr.participantId || '',
          parsedQr.bib || '',
          parsedQr.token
        )
      ) {
        throw new Error(
          'Validation Error: Invalid or tampered QR verification token. Participant credentials could not be authenticated.'
        );
      }
      resolvedMethod = 'QR_SCAN';
      qrVerified = true;
    } else if (requestedMethod === 'MANUAL_LOOKUP') {
      resolvedMethod = 'MANUAL_LOOKUP';
      qrVerified = false;
    } else if (isSignedQrFormat && parsedQr.token) {
      if (
        !QrSignerService.verifyParticipantQrToken(
          parsedQr.participantId || '',
          parsedQr.bib || '',
          parsedQr.token
        )
      ) {
        throw new Error(
          'Validation Error: Invalid or tampered QR verification token. Participant credentials could not be authenticated.'
        );
      }
      resolvedMethod = 'QR_SCAN';
      qrVerified = true;
    } else {
      resolvedMethod = 'MANUAL_LOOKUP';
      qrVerified = false;
    }

    const candidateIdentifiers = Array.from(
      new Set(
        [
          parsedQr.participantId,
          parsedQr.bib,
          participantIdentifier.trim(),
          participantIdentifier.trim().toUpperCase(),
        ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      )
    );

    const { data: regRows } = await admin
      .from('registrations')
      .select('*')
      .eq('competition_id', competitionId);

    if (!regRows || regRows.length === 0) {
      throw new Error(`Validation Error: No registrations found for competition "${compRow.name}".`);
    }

    const matchesRegistrationIdentifier = (data: Record<string, unknown>, id: string): boolean => {
      const cleanChest = String(data.chestNumber || '').trim().toUpperCase();
      const cleanBib = String(data.bib || '').trim().toUpperCase();
      const cleanPartId = String(data.participantId || '').trim();
      const cleanLeaderId = String(data.groupLeaderId || '').trim();
      const cleanCode = String(data.code || '').trim().toUpperCase();
      const cleanDocId = id.trim();

      const groupMembers = Array.isArray(data.groupMembers)
        ? data.groupMembers.map((m) => String(m).trim())
        : [];
      const groupMemberIds = Array.isArray(data.groupMemberIds)
        ? data.groupMemberIds.map((m) => String(m).trim())
        : [];
      const groupSnapshotKeys = Array.isArray(data.groupMemberSnapshots)
        ? data.groupMemberSnapshots.flatMap((m) => {
            if (!m || typeof m !== 'object') return [];
            const item = m as Record<string, unknown>;
            return [String(item.id || '').trim(), String(item.bib || '').trim().toUpperCase()].filter(
              Boolean
            );
          })
        : [];
      const inGroup = candidateIdentifiers.some(
        (cid) =>
          groupMembers.includes(cid) ||
          groupMemberIds.includes(cid) ||
          groupSnapshotKeys.includes(cid)
      );

      return (
        candidateIdentifiers.includes(cleanDocId) ||
        candidateIdentifiers.includes(cleanPartId) ||
        candidateIdentifiers.includes(cleanLeaderId) ||
        candidateIdentifiers.includes(cleanBib) ||
        candidateIdentifiers.includes(cleanChest) ||
        candidateIdentifiers.includes(cleanCode) ||
        inGroup
      );
    };

    const mappedRegs = regRows.map((row) => ({
      id: row.id,
      data: rowToRegistrationRecord(row),
    }));
    const matchingRegs = mappedRegs.filter((r) => matchesRegistrationIdentifier(r.data, r.id));

    if (matchingRegs.length > 1) {
      throw new Error(
        `Validation Error: Identifier "${participantIdentifier}" matches more than one registration in this competition. Check-in has been blocked to prevent assigning a Code Letter to the wrong contestant.`
      );
    }

    const matchingReg = matchingRegs[0];
    if (!matchingReg) {
      const { data: otherRows } = await admin.from('registrations').select('*').limit(200);
      const otherReg = (otherRows || []).find((row) =>
        matchesRegistrationIdentifier(rowToRegistrationRecord(row), row.id)
      );
      if (otherReg) {
        throw new Error(
          `Eligibility Error: Contestant is registered for "${otherReg.competition_name || 'another competition'}", not "${compRow.name}".`
        );
      }
      throw new Error(
        `Eligibility Error: Contestant identifier "${participantIdentifier}" is not registered for competition "${compRow.name}".`
      );
    }

    const regData = matchingReg.data;
    const registrationId = matchingReg.id;

    const regStatus = String(regData.status || '').trim().toUpperCase();
    if (regStatus !== 'APPROVED') {
      throw new Error(
        `Eligibility Error: Registration "${regData.code || registrationId}" has status "${regStatus || 'PENDING'}". Only APPROVED registrations can be checked into the Green Room.`
      );
    }

    const assignmentDocId = `${competitionId}_${registrationId}`;

    const [{ data: existingRow }, { data: lockRow }, { data: grRows }, { data: resultRows }] =
      await Promise.all([
        admin.from('green_room_assignments').select('*').eq('id', assignmentDocId).maybeSingle(),
        admin
          .from('competition_marking_locks')
          .select('*')
          .eq('competition_id', competitionId)
          .maybeSingle(),
        admin.from('green_room_assignments').select('*').eq('competition_id', competitionId),
        admin.from('results').select('ranks').eq('competition_id', competitionId),
      ]);

    const approvedRegistrationIds = new Set(
      mappedRegs
        .filter((r) => String(r.data.status || '').trim().toUpperCase() === 'APPROVED')
        .map((r) => r.id)
    );
    const registrationById = new Map(mappedRegs.map((r) => [r.id, r.data]));

    const resultReferencedRegIds = new Set<string>();
    (resultRows || []).forEach((row) => {
      const ranks = row.ranks;
      if (Array.isArray(ranks)) {
        ranks.forEach((rank) => {
          if (rank && typeof rank === 'object') {
            const id = String((rank as Record<string, unknown>).registrationId || '').trim();
            if (id) resultReferencedRegIds.add(id);
          }
        });
      }
    });

    const canPruneOrphans = !(lockRow?.locked || lockRow?.marking_started || lockRow?.finalized);
    const orphanIds = canPruneOrphans
      ? (grRows || [])
          .filter(
            (r) =>
              r.registration_id &&
              !registrationById.has(r.registration_id) &&
              !resultReferencedRegIds.has(r.registration_id)
          )
          .map((r) => r.id)
      : [];

    if (orphanIds.length > 0) {
      await admin.from('green_room_assignments').delete().in('id', orphanIds);
    }

    const orphanSet = new Set(orphanIds);
    const activeGrRows = (grRows || []).filter((r) => !orphanSet.has(r.id));

    const roster = buildGreenRoomRosterSnapshot(
      competitionId,
      activeGrRows.map((row) => ({
        id: row.id,
        data: rowToGreenRoomRecord(row) as unknown as Record<string, unknown>,
      }))
    );

    for (const entry of roster.entries) {
      if (!approvedRegistrationIds.has(entry.registrationId)) {
        throw new Error(
          `Roster Integrity Error: Code Letter "${entry.codeLetter}" points to a registration that is no longer approved.`
        );
      }
      const liveReg = registrationById.get(entry.registrationId);
      if (!liveReg) {
        throw new Error('Roster Integrity Error: A Green Room Code Letter has no live registration record.');
      }
      assertGreenRoomEntryMatchesRegistration(entry, liveReg);
    }

    const assignedCodes = roster.entries.map((entry) => entry.codeLetter);
    const eligibleCount = approvedRegistrationIds.size;

    if (existingRow) {
      const existing = rowToGreenRoomRecord(existingRow);
      const mapped = roster.registrationToCode.get(registrationId);
      if (!mapped || mapped.codeLetter !== String(existing.codeLetter || '').trim().toUpperCase()) {
        throw new Error(
          'Roster Integrity Error: Existing check-in record does not match the canonical Green Room roster.'
        );
      }

      return {
        success: true,
        assignment: existing,
        isExisting: true,
        checkInMethod: existing.checkInMethod ?? resolvedMethod,
        qrVerified: existing.qrVerified ?? qrVerified,
        message: `Contestant already checked in. Existing Code Letter: ${mapped.codeLetter}`,
      };
    }

    if (
      lockRow?.locked ||
      lockRow?.marking_started ||
      lockRow?.finalized ||
      lockRow?.reassignment_in_progress
    ) {
      throw new Error(
        'Lock Error: Green Room check-in is locked because judge marking has started. New contestants cannot be added after the judging roster is frozen.'
      );
    }

    if (roster.entries.length >= eligibleCount) {
      throw new Error('Conflict Error: Every approved registration already has a Green Room Code Letter.');
    }

    let assignedCode = '';
    if (manualCodeLetter) {
      const cleanManual = manualCodeLetter.trim().toUpperCase();
      if (!isValidCodeLetter(cleanManual)) {
        throw new Error(
          `Validation Error: Invalid manual Code Letter "${manualCodeLetter}". Must be A-Z or AA-ZZ.`
        );
      }
      if (codeLetterToIndex(cleanManual) >= eligibleCount) {
        throw new Error(
          `Validation Error: Code Letter "${cleanManual}" is outside the A..N range for ${eligibleCount} approved entries.`
        );
      }
      if (roster.codeToRegistration.has(cleanManual)) {
        throw new Error(
          `Conflict Error: Code Letter "${cleanManual}" has already been assigned in competition "${compRow.name}". Choose another code or use automatic assignment.`
        );
      }
      assignedCode = cleanManual;
    } else {
      assignedCode = getRandomAvailableCodeLetter(assignedCodes, eligibleCount);
    }

    const codeIndex = codeLetterToIndex(assignedCode);
    const now = new Date().toISOString();
    const resolvedType = (compRow.type || regData.type || 'SOLO') as 'SOLO' | 'GROUP';

    const normalizedGroupMemberIds = Array.isArray(regData.groupMemberIds)
      ? regData.groupMemberIds.map((v) => String(v).trim()).filter(Boolean)
      : resolvedType === 'GROUP'
        ? []
        : [];
    const normalizedGroupMemberSnapshots = Array.isArray(regData.groupMemberSnapshots)
      ? regData.groupMemberSnapshots
          .map((member) => {
            if (!member || typeof member !== 'object') return null;
            const rec = member as Record<string, unknown>;
            const id = String(rec.id || '').trim();
            const name = String(rec.name || '').trim();
            const bib = String(rec.bib || '').trim();
            return id && name ? { id, name, bib } : null;
          })
          .filter((m): m is { id: string; name: string; bib: string } => m !== null)
      : [];

    const finalAssignment: FirestoreGreenRoomAssignment = {
      id: assignmentDocId,
      competitionId,
      competitionCode: compRow.code || '',
      competitionName: compRow.name || '',
      categoryId: compRow.category_id || '',
      categoryName: compRow.category_name || '',
      stageId: compRow.stage_id || '',
      stageName: compRow.stage_name || '',
      registrationId,
      registrationCode: regData.code ? String(regData.code) : '',
      participantId: regData.participantId ? String(regData.participantId) : undefined,
      participantName: regData.participantName ? String(regData.participantName) : 'Contestant',
      participantNameSnapshot: regData.participantName ? String(regData.participantName) : '',
      teamId: regData.teamId ? String(regData.teamId) : '',
      teamCode: regData.teamCode ? String(regData.teamCode) : '',
      teamName: regData.teamName ? String(regData.teamName) : '',
      chestNumber: regData.chestNumber ? String(regData.chestNumber) : '',
      type: resolvedType,
      groupMembers: Array.isArray(regData.groupMembers)
        ? regData.groupMembers.map((v) => String(v))
        : undefined,
      groupMemberIds: normalizedGroupMemberIds,
      groupMemberSnapshots: normalizedGroupMemberSnapshots,
      groupLeaderId: regData.groupLeaderId ? String(regData.groupLeaderId) : undefined,
      groupSize:
        regData.groupSize !== '' &&
        regData.groupSize !== null &&
        regData.groupSize !== undefined &&
        Number.isInteger(Number(regData.groupSize)) &&
        Number(regData.groupSize) >= 0
          ? Number(regData.groupSize)
          : undefined,
      codeLetter: assignedCode,
      codeIndex,
      status: 'CHECKED_IN',
      checkedInAt: now,
      checkedInBy: operator.uid,
      checkedInByRole: operator.role as 'ADMIN' | 'GREEN_ROOM_STAFF',
      notes: notes || '',
      checkInMethod: resolvedMethod,
      qrVerified,
      createdAt: now,
      updatedAt: now,
    };

    const previewRoster = buildGreenRoomRosterSnapshot(competitionId, [
      { id: assignmentDocId, data: finalAssignment as unknown as Record<string, unknown> },
    ]);
    assertGreenRoomEntryMatchesRegistration(previewRoster.entries[0], {
      ...regData,
      id: registrationId,
      competitionId,
    });

    const { error: insErr } = await admin.from('green_room_assignments').insert({
      id: assignmentDocId,
      competition_id: competitionId,
      competition_code: finalAssignment.competitionCode,
      competition_name: finalAssignment.competitionName,
      category_id: finalAssignment.categoryId,
      category_name: finalAssignment.categoryName,
      stage_id: finalAssignment.stageId,
      stage_name: finalAssignment.stageName,
      registration_id: registrationId,
      registration_code: finalAssignment.registrationCode,
      participant_id: finalAssignment.participantId ?? null,
      participant_name: finalAssignment.participantName,
      participant_name_snapshot: finalAssignment.participantNameSnapshot || '',
      team_id: finalAssignment.teamId,
      team_code: finalAssignment.teamCode,
      team_name: finalAssignment.teamName,
      chest_number: finalAssignment.chestNumber,
      type: resolvedType,
      group_members: (finalAssignment.groupMembers || []) as NonNullable<Json>,
      group_member_ids: (normalizedGroupMemberIds || []) as NonNullable<Json>,
      group_member_snapshots: (normalizedGroupMemberSnapshots || []) as NonNullable<Json>,
      group_leader_id: finalAssignment.groupLeaderId ?? null,
      group_size: finalAssignment.groupSize ?? null,
      code_letter: assignedCode,
      code_index: codeIndex,
      status: 'CHECKED_IN',
      checked_in_at: now,
      checked_in_by: operator.uid,
      checked_in_by_role: finalAssignment.checkedInByRole,
      notes: notes || '',
      check_in_method: resolvedMethod,
      qr_verified: qrVerified,
      created_at: now,
      updated_at: now,
    });

    if (insErr) {
      throw new Error(`Conflict Error: Could not assign Code Letter (${insErr.message}).`);
    }

    await Promise.all([
      admin.from('green_room_counters').upsert({
        competition_id: competitionId,
        next_index: assignedCodes.length + 1,
        updated_at: now,
      }),
      admin.from('competition_marking_locks').upsert({
        competition_id: competitionId,
        updated_at: now,
      }),
      writeAuditLog(admin, {
        action: resolvedMethod === 'QR_SCAN' ? 'GREEN_ROOM_QR_CHECK_IN' : 'GREEN_ROOM_MANUAL_CHECK_IN',
        actorId: operator.uid,
        actorEmail: operator.email,
        actorRole: operator.role,
        targetCollection: 'greenRoomAssignments',
        targetDocId: assignmentDocId,
        details: {
          competitionId,
          registrationId,
          codeLetter: assignedCode,
          codeIndex,
          type: finalAssignment.type,
          isManual: Boolean(manualCodeLetter),
          checkInMethod: resolvedMethod,
          qrVerified,
        },
        timestamp: now,
      }),
    ]);

    return {
      success: true,
      assignment: finalAssignment,
      isExisting: false,
      checkInMethod: resolvedMethod,
      qrVerified,
      message: `Successfully assigned Code Letter ${assignedCode} to contestant.`,
    };
  }

  static async reassignCodeLetter(params: ReassignCodeParams): Promise<FirestoreGreenRoomAssignment> {
    const operator = await AuthService.assertAdminOrGreenRoom(params.operatorIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database Unavailable: Cannot reassign Code Letter.');
    }

    const { competitionId, registrationId, newCodeLetter, reason } = params;
    if (!competitionId || !registrationId || !newCodeLetter || !reason || reason.trim().length < 5) {
      throw new Error(
        'Validation Error: competitionId, registrationId, newCodeLetter, and reason (min 5 chars) are required.'
      );
    }

    const cleanNewCode = newCodeLetter.trim().toUpperCase();
    if (!isValidCodeLetter(cleanNewCode)) {
      throw new Error(`Validation Error: Invalid Code Letter "${newCodeLetter}". Must be A-Z or AA-ZZ.`);
    }

    const [
      { data: resRow },
      { data: markRows },
      { data: submittedJudgeRows },
      { data: compRow },
      { data: lockRow },
      { data: grRows },
      { data: regRows },
    ] = await Promise.all([
      admin.from('results').select('result_status').eq('competition_id', competitionId).maybeSingle(),
      admin.from('mark_entries').select('status, scores').eq('competition_id', competitionId),
      admin
        .from('judge_assignments')
        .select('id')
        .eq('competition_id', competitionId)
        .eq('status', 'SUBMITTED')
        .limit(1),
      admin.from('competitions').select('status').eq('id', competitionId).maybeSingle(),
      admin
        .from('competition_marking_locks')
        .select('*')
        .eq('competition_id', competitionId)
        .maybeSingle(),
      admin.from('green_room_assignments').select('*').eq('competition_id', competitionId),
      admin.from('registrations').select('*').eq('competition_id', competitionId),
    ]);

    if (resRow && ['PUBLISHED', 'READY_TO_PUBLISH', 'SEALED'].includes(resRow.result_status)) {
      throw new Error(
        'Lock Error: Code Letter reassignment is locked. Official results have already been finalized or published for this competition.'
      );
    }

    const hasActiveMarks = (markRows || []).some(
      (m) =>
        m.status === 'SUBMITTED' ||
        (m.scores && typeof m.scores === 'object' && Object.keys(m.scores as object).length > 0)
    );
    if (hasActiveMarks) {
      throw new Error(
        'Lock Error: Code Letter reassignment is locked. Judge draft marking has begun or scorecards have been submitted for this competition.'
      );
    }

    if (submittedJudgeRows && submittedJudgeRows.length > 0) {
      throw new Error(
        'Lock Error: Code Letter reassignment is locked. A juror has already submitted official marks for this competition.'
      );
    }

    if (compRow?.status === 'COMPLETED') {
      throw new Error('Lock Error: Code Letter reassignment is locked. Competition status is marked as COMPLETED.');
    }

    if (
      lockRow?.locked ||
      lockRow?.marking_started ||
      lockRow?.finalized ||
      lockRow?.reassignment_in_progress
    ) {
      throw new Error(
        'Lock Error: Code Letter reassignment is locked. Judge marking has started or the Green Room roster has been frozen.'
      );
    }

    const assignmentDocId = `${competitionId}_${registrationId}`;
    const targetRow = (grRows || []).find((r) => r.id === assignmentDocId);
    if (!targetRow) {
      throw new Error(`Not Found: No Green Room assignment found for registration "${registrationId}".`);
    }

    const roster = buildGreenRoomRosterSnapshot(
      competitionId,
      (grRows || []).map((row) => ({
        id: row.id,
        data: rowToGreenRoomRecord(row) as unknown as Record<string, unknown>,
      }))
    );

    const currentData = rowToGreenRoomRecord(targetRow);
    const currentEntry = roster.registrationToCode.get(registrationId);
    if (!currentEntry || currentEntry.codeLetter !== String(currentData.codeLetter || '').trim().toUpperCase()) {
      throw new Error(
        'Roster Integrity Error: Target registration does not match its canonical Green Room assignment.'
      );
    }

    const mappedRegs = (regRows || []).map((r) => ({ id: r.id, data: rowToRegistrationRecord(r) }));
    const approvedRegistrationIds = new Set(
      mappedRegs
        .filter((r) => String(r.data.status || '').trim().toUpperCase() === 'APPROVED')
        .map((r) => r.id)
    );
    if (!approvedRegistrationIds.has(registrationId)) {
      throw new Error('Eligibility Error: Only an approved registration can keep a Green Room Code Letter.');
    }

    const registrationById = new Map(mappedRegs.map((r) => [r.id, r.data]));
    for (const entry of roster.entries) {
      if (!approvedRegistrationIds.has(entry.registrationId)) {
        throw new Error(
          `Roster Integrity Error: Code Letter "${entry.codeLetter}" points to a registration that is no longer approved.`
        );
      }
      const liveReg = registrationById.get(entry.registrationId);
      if (!liveReg) {
        throw new Error('Roster Integrity Error: A Green Room Code Letter has no live registration record.');
      }
      assertGreenRoomEntryMatchesRegistration(entry, liveReg);
    }

    const eligibleCount = approvedRegistrationIds.size;
    if (codeLetterToIndex(cleanNewCode) >= eligibleCount) {
      throw new Error(
        `Validation Error: Code Letter "${cleanNewCode}" is outside the A..N range for ${eligibleCount} approved entries.`
      );
    }

    const oldCode = currentEntry.codeLetter;
    if (oldCode === cleanNewCode) {
      throw new Error(`Validation Error: Contestant is already assigned Code Letter "${cleanNewCode}".`);
    }

    const occupiedByOther = roster.codeToRegistration.get(cleanNewCode);
    if (occupiedByOther && occupiedByOther !== registrationId) {
      throw new Error(`Conflict Error: Code Letter "${cleanNewCode}" is already in use by another contestant.`);
    }

    const now = new Date().toISOString();
    const newIndex = codeLetterToIndex(cleanNewCode);

    const { data: updatedRow, error: updErr } = await admin
      .from('green_room_assignments')
      .update({
        code_letter: cleanNewCode,
        code_index: newIndex,
        reassigned_from: oldCode,
        reassigned_at: now,
        reassignment_reason: reason.trim(),
        updated_at: now,
      })
      .eq('id', assignmentDocId)
      .select('*')
      .single();

    if (updErr || !updatedRow) {
      throw new Error(`Unable to reassign Code Letter: ${updErr?.message || 'unknown error'}`);
    }

    await Promise.all([
      admin.from('competition_marking_locks').upsert({
        competition_id: competitionId,
        updated_at: now,
      }),
      writeAuditLog(admin, {
        action: 'GREEN_ROOM_CODE_REASSIGNED',
        actorId: operator.uid,
        actorEmail: operator.email,
        actorRole: operator.role,
        targetCollection: 'greenRoomAssignments',
        targetDocId: assignmentDocId,
        details: {
          competitionId,
          registrationId,
          oldCode,
          newCode: cleanNewCode,
          reason: reason.trim(),
        },
        timestamp: now,
      }),
    ]);

    return rowToGreenRoomRecord(updatedRow);
  }

  static async updateContestantStatus(params: UpdateStatusParams): Promise<FirestoreGreenRoomAssignment> {
    const operator = await AuthService.assertAdminOrGreenRoom(params.operatorIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database Unavailable: Cannot update contestant status.');
    }

    const { competitionId, registrationId, status } = params;
    const assignmentDocId = `${competitionId}_${registrationId}`;

    const now = new Date().toISOString();
    const { data: updatedRow, error } = await admin
      .from('green_room_assignments')
      .update({ status, updated_at: now })
      .eq('id', assignmentDocId)
      .select('*')
      .maybeSingle();

    if (error || !updatedRow) {
      throw new Error(
        `Not Found: Green Room assignment for registration "${registrationId}" does not exist.`
      );
    }

    await writeAuditLog(admin, {
      action: 'GREEN_ROOM_STATUS_CHANGED',
      actorId: operator.uid,
      actorEmail: operator.email,
      actorRole: operator.role,
      targetCollection: 'greenRoomAssignments',
      targetDocId: assignmentDocId,
      details: {
        competitionId,
        registrationId,
        newStatus: status,
      },
      timestamp: now,
    });

    return rowToGreenRoomRecord(updatedRow);
  }

  static async getCompetitionRoster(
    competitionId: string,
    operatorIdToken: string,
    _scopeOverride?: unknown
  ): Promise<FirestoreGreenRoomAssignment[]> {
    await AuthService.assertAdminOrGreenRoom(operatorIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) return [];

    const [{ data: grRows }, { data: regRows }] = await Promise.all([
      admin.from('green_room_assignments').select('*').eq('competition_id', competitionId),
      admin.from('registrations').select('id, status').eq('competition_id', competitionId),
    ]);

    const liveApprovedRegIds = new Set(
      (regRows || [])
        .filter((r) => String(r.status || '').trim().toUpperCase() === 'APPROVED')
        .map((r) => r.id)
    );

    return (grRows || [])
      .map(rowToGreenRoomRecord)
      .filter((a) => liveApprovedRegIds.has(a.registrationId))
      .sort((a, b) => (a.codeIndex ?? 0) - (b.codeIndex ?? 0));
  }

  static async resolveCodeLettersToRegistrations(
    competitionId: string,
    _scope?: unknown
  ): Promise<Map<string, string>> {
    const admin = getSupabaseAdmin();
    if (!admin) return new Map();

    const [{ data: grRows }, { data: regRows }] = await Promise.all([
      admin.from('green_room_assignments').select('*').eq('competition_id', competitionId),
      admin.from('registrations').select('*').eq('competition_id', competitionId),
    ]);

    const roster = buildGreenRoomRosterSnapshot(
      competitionId,
      (grRows || []).map((row) => ({
        id: row.id,
        data: rowToGreenRoomRecord(row) as unknown as Record<string, unknown>,
      }))
    );
    const registrationById = new Map(
      (regRows || []).map((row) => [row.id, rowToRegistrationRecord(row)])
    );
    for (const entry of roster.entries) {
      const liveReg = registrationById.get(entry.registrationId);
      if (!liveReg || String(liveReg.status || '').trim().toUpperCase() !== 'APPROVED') {
        throw new Error('Roster Integrity Error: Code Letter does not resolve to a current approved registration.');
      }
      assertGreenRoomEntryMatchesRegistration(entry, liveReg);
    }
    return roster.codeToRegistration;
  }
}
