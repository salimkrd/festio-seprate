/**
 * Green Room Management Service (Supabase Postgres)
 *
 * Two-Stage Green Room Workflow:
 * 1. Stage 1 (Reporting Desk): Record verified contestant attendance (`green_room_reports`)
 *    without assigning Code Letters yet. Operators can report, undo, or mark absent freely.
 * 2. Stage 2 (Code Letter Allocation): Once Reporting is closed for `N` reported contestants,
 *    assign strictly `A..N` Code Letters (`green_room_assignments`) via either:
 *      - Batch Random Shuffle (allocating all pending reported contestants at once), or
 *      - Individual Spin-Wheel reveal (`checkInContestant`) drawing from the exact `A..N` pool.
 *    Supports Late Arrivals (Option A) before judge marking starts by assigning the next
 *    contiguous sequential Code Letter (`N+1`, e.g. `I` after `A..H`) without invalidating slips.
 */

import {
  allocateShuffledCodeLetters,
  getNextSequentialCodeLetterForLateArrival,
  getRandomAvailableCodeLetter,
} from './greenRoomCodeAllocator';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { writeAuditLog } from '@/lib/supabase/audit';
import { rowToRegistrationRecord } from '@/lib/supabase/mappers';
import { AuthService } from './authService';
import {
  codeLetterToIndex,
  indexToCodeLetter,
  isValidCodeLetter,
  parseParticipantQrPayload,
} from '@/domain/greenRoom';
import { QrSignerService } from './qrSignerService';
import {
  GreenRoomContestantStatus,
  GreenRoomReportingStatus,
  GreenRoomReportStatus,
} from '@/types/fest';
import {
  FirestoreGreenRoomAssignment,
  FirestoreGreenRoomReport,
  GreenRoomPhaseState,
} from '@/types/firestore';
import {
  buildGreenRoomRosterSnapshot,
  assertGreenRoomEntryMatchesRegistration,
} from '@/domain/greenRoomRoster';
import type { Database, Json } from '@/types/supabase';

type GrRow = Database['public']['Tables']['green_room_assignments']['Row'];
type GrReportRow = Database['public']['Tables']['green_room_reports']['Row'];
type GrCounterRow = Database['public']['Tables']['green_room_counters']['Row'];
type CompRow = Database['public']['Tables']['competitions']['Row'];

function normalizeGroupMemberIds(regData: Record<string, unknown>): string[] {
  return Array.isArray(regData.groupMemberIds)
    ? regData.groupMemberIds.map((v) => String(v).trim()).filter(Boolean)
    : [];
}

function normalizeGroupMemberSnapshots(
  regData: Record<string, unknown>
): Array<{ id: string; name: string; bib: string }> {
  if (!Array.isArray(regData.groupMemberSnapshots)) return [];
  return regData.groupMemberSnapshots
    .map((member) => {
      if (!member || typeof member !== 'object') return null;
      const rec = member as Record<string, unknown>;
      const id = String(rec.id || '').trim();
      const name = String(rec.name || '').trim();
      const bib = String(rec.bib || '').trim();
      return id && name ? { id, name, bib } : null;
    })
    .filter((m): m is { id: string; name: string; bib: string } => m !== null);
}

function parseGroupSize(regData: Record<string, unknown>): number | undefined {
  if (
    regData.groupSize !== '' &&
    regData.groupSize !== null &&
    regData.groupSize !== undefined &&
    Number.isInteger(Number(regData.groupSize)) &&
    Number(regData.groupSize) >= 0
  ) {
    return Number(regData.groupSize);
  }
  return undefined;
}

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

function rowToGreenRoomReportRecord(row: GrReportRow): FirestoreGreenRoomReport {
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
    reportStatus: row.report_status as GreenRoomReportStatus,
    reportedAt: row.reported_at,
    reportedBy: row.reported_by,
    reportedByRole: row.reported_by_role as 'ADMIN' | 'GREEN_ROOM_STAFF',
    ...(row.notes ? { notes: row.notes } : {}),
    ...(row.check_in_method
      ? { checkInMethod: row.check_in_method as 'QR_SCAN' | 'MANUAL_LOOKUP' }
      : {}),
    qrVerified: row.qr_verified,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function buildAssignmentFromRegistration(params: {
  competitionId: string;
  compRow: CompRow;
  registrationId: string;
  regData: Record<string, unknown>;
  codeLetter: string;
  codeIndex: number;
  operator: { uid: string; role: string };
  resolvedMethod: 'QR_SCAN' | 'MANUAL_LOOKUP';
  qrVerified: boolean;
  notes?: string;
  now: string;
}): {
  assignment: FirestoreGreenRoomAssignment;
  insertRow: Database['public']['Tables']['green_room_assignments']['Insert'];
} {
  const {
    competitionId,
    compRow,
    registrationId,
    regData,
    codeLetter,
    codeIndex,
    operator,
    resolvedMethod,
    qrVerified,
    notes,
    now,
  } = params;
  const assignmentDocId = `${competitionId}_${registrationId}`;
  const resolvedType = (compRow.type || regData.type || 'SOLO') as 'SOLO' | 'GROUP';
  const normalizedGroupMemberIds = normalizeGroupMemberIds(regData);
  const normalizedGroupMemberSnapshots = normalizeGroupMemberSnapshots(regData);
  const parsedGroupSize = parseGroupSize(regData);

  const assignment: FirestoreGreenRoomAssignment = {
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
    groupSize: parsedGroupSize,
    codeLetter,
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
    { id: assignmentDocId, data: assignment as unknown as Record<string, unknown> },
  ]);
  assertGreenRoomEntryMatchesRegistration(previewRoster.entries[0], {
    ...regData,
    id: registrationId,
    competitionId,
  });

  const insertRow: Database['public']['Tables']['green_room_assignments']['Insert'] = {
    id: assignmentDocId,
    competition_id: competitionId,
    competition_code: assignment.competitionCode,
    competition_name: assignment.competitionName,
    category_id: assignment.categoryId,
    category_name: assignment.categoryName,
    stage_id: assignment.stageId,
    stage_name: assignment.stageName,
    registration_id: registrationId,
    registration_code: assignment.registrationCode,
    participant_id: assignment.participantId ?? null,
    participant_name: assignment.participantName,
    participant_name_snapshot: assignment.participantNameSnapshot || '',
    team_id: assignment.teamId,
    team_code: assignment.teamCode,
    team_name: assignment.teamName,
    chest_number: assignment.chestNumber,
    type: resolvedType,
    group_members: (assignment.groupMembers || []) as NonNullable<Json>,
    group_member_ids: (normalizedGroupMemberIds || []) as NonNullable<Json>,
    group_member_snapshots: (normalizedGroupMemberSnapshots || []) as NonNullable<Json>,
    group_leader_id: assignment.groupLeaderId ?? null,
    group_size: assignment.groupSize ?? null,
    code_letter: codeLetter,
    code_index: codeIndex,
    status: 'CHECKED_IN',
    checked_in_at: now,
    checked_in_by: operator.uid,
    checked_in_by_role: assignment.checkedInByRole,
    notes: notes || '',
    check_in_method: resolvedMethod,
    qr_verified: qrVerified,
    created_at: now,
    updated_at: now,
  };

  return { assignment, insertRow };
}

function buildReportInsertRow(params: {
  competitionId: string;
  compRow: CompRow;
  registrationId: string;
  regData: Record<string, unknown>;
  reportStatus: GreenRoomReportStatus;
  operator: { uid: string; role: string };
  resolvedMethod: 'QR_SCAN' | 'MANUAL_LOOKUP';
  qrVerified: boolean;
  notes?: string;
  now: string;
}): Database['public']['Tables']['green_room_reports']['Insert'] {
  const {
    competitionId,
    compRow,
    registrationId,
    regData,
    reportStatus,
    operator,
    resolvedMethod,
    qrVerified,
    notes,
    now,
  } = params;
  const resolvedType = (compRow.type || regData.type || 'SOLO') as 'SOLO' | 'GROUP';

  return {
    id: `${competitionId}_${registrationId}`,
    competition_id: competitionId,
    competition_code: compRow.code || '',
    competition_name: compRow.name || '',
    category_id: compRow.category_id || '',
    category_name: compRow.category_name || '',
    stage_id: compRow.stage_id || '',
    stage_name: compRow.stage_name || '',
    registration_id: registrationId,
    registration_code: regData.code ? String(regData.code) : '',
    participant_id: regData.participantId ? String(regData.participantId) : null,
    participant_name: regData.participantName ? String(regData.participantName) : 'Contestant',
    participant_name_snapshot: regData.participantName ? String(regData.participantName) : '',
    team_id: regData.teamId ? String(regData.teamId) : '',
    team_code: regData.teamCode ? String(regData.teamCode) : '',
    team_name: regData.teamName ? String(regData.teamName) : '',
    chest_number: regData.chestNumber ? String(regData.chestNumber) : '',
    type: resolvedType,
    group_members: (Array.isArray(regData.groupMembers)
      ? regData.groupMembers.map((v) => String(v))
      : []) as NonNullable<Json>,
    group_member_ids: normalizeGroupMemberIds(regData) as NonNullable<Json>,
    group_member_snapshots: normalizeGroupMemberSnapshots(regData) as NonNullable<Json>,
    group_leader_id: regData.groupLeaderId ? String(regData.groupLeaderId) : null,
    group_size: parseGroupSize(regData) ?? null,
    report_status: reportStatus,
    check_in_method: resolvedMethod,
    qr_verified: qrVerified,
    notes: notes || '',
    reported_at: now,
    reported_by: operator.uid,
    reported_by_role: operator.role as 'ADMIN' | 'GREEN_ROOM_STAFF',
    created_at: now,
    updated_at: now,
  };
}

async function resolveParticipantAndRegistration(params: {
  admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>;
  competitionId: string;
  compRow: CompRow;
  participantIdentifier: string;
  checkInMethod?: 'QR_SCAN' | 'MANUAL_LOOKUP';
}) {
  const { admin, competitionId, compRow, participantIdentifier, checkInMethod } = params;
  const parsedQr = parseParticipantQrPayload(participantIdentifier);
  const isSignedQrFormat =
    (parsedQr.format === 'JSON_PAYLOAD' || parsedQr.format === 'COMPACT_V4') &&
    Boolean(parsedQr.token);

  let resolvedMethod: 'QR_SCAN' | 'MANUAL_LOOKUP';
  let qrVerified = false;

  if (checkInMethod === 'QR_SCAN') {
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
  } else if (checkInMethod === 'MANUAL_LOOKUP') {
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
      `Validation Error: Identifier "${participantIdentifier}" matches more than one registration in this competition. Action blocked to prevent selecting the wrong contestant.`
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

  const regStatus = String(matchingReg.data.status || '').trim().toUpperCase();
  if (regStatus !== 'APPROVED') {
    throw new Error(
      `Eligibility Error: Registration "${matchingReg.data.code || matchingReg.id}" has status "${regStatus || 'PENDING'}". Only APPROVED registrations can enter the Green Room.`
    );
  }

  return {
    registrationId: matchingReg.id,
    regData: matchingReg.data,
    mappedRegs,
    resolvedMethod,
    qrVerified,
  };
}

async function getMarkingLockState(
  admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  competitionId: string
): Promise<{ locked: boolean; reason?: string; lockRow: Database['public']['Tables']['competition_marking_locks']['Row'] | null }> {
  const [
    { data: resRow },
    { data: markRows },
    { data: submittedJudgeRows },
    { data: compRow },
    { data: lockRow },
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
  ]);

  if (resRow && ['PUBLISHED', 'READY_TO_PUBLISH', 'SEALED'].includes(resRow.result_status)) {
    return {
      locked: true,
      lockRow: lockRow || null,
      reason: 'Official results have already been finalized or published for this competition.',
    };
  }

  const hasActiveMarks = (markRows || []).some(
    (m) =>
      m.status === 'SUBMITTED' ||
      (m.scores && typeof m.scores === 'object' && Object.keys(m.scores as object).length > 0)
  );
  if (hasActiveMarks) {
    return {
      locked: true,
      lockRow: lockRow || null,
      reason: 'Judge draft marking has begun or scorecards have been submitted for this competition.',
    };
  }

  if (submittedJudgeRows && submittedJudgeRows.length > 0) {
    return {
      locked: true,
      lockRow: lockRow || null,
      reason: 'A juror has already submitted official marks for this competition.',
    };
  }

  if (compRow?.status === 'COMPLETED') {
    return {
      locked: true,
      lockRow: lockRow || null,
      reason: 'Competition status is marked as COMPLETED.',
    };
  }

  if (
    lockRow?.locked ||
    lockRow?.marking_started ||
    lockRow?.finalized ||
    lockRow?.reassignment_in_progress
  ) {
    return {
      locked: true,
      lockRow,
      reason: 'Judge marking has started or the Green Room roster has been frozen.',
    };
  }

  return { locked: false, lockRow: lockRow || null };
}

function resolveEffectivePhaseState(params: {
  competitionId: string;
  counterRow: GrCounterRow | null;
  activeReports: FirestoreGreenRoomReport[];
  activeAssignments: FirestoreGreenRoomAssignment[];
  markingLocked: boolean;
}): GreenRoomPhaseState {
  const { competitionId, counterRow, activeReports, activeAssignments, markingLocked } = params;
  const reportedCountFromRows = activeReports.filter((r) => r.reportStatus === 'REPORTED').length;

  let reportingStatus: GreenRoomReportingStatus = 'OPEN';
  const rawStatus = counterRow?.reporting_status;
  if (rawStatus === 'REPORTING_CLOSED' || rawStatus === 'CODES_ALLOCATED') {
    reportingStatus = rawStatus;
  } else if (activeAssignments.length > 0 && activeReports.length === 0) {
    // Backward compatibility for competitions checked in before two-stage reporting existed
    reportingStatus = 'CODES_ALLOCATED';
  }

  const reportedCount =
    reportedCountFromRows > 0
      ? reportedCountFromRows
      : Math.max(counterRow?.reported_count || 0, activeAssignments.length);

  return {
    competitionId,
    reportingStatus,
    reportedCount,
    reportingClosedAt: counterRow?.reporting_closed_at || undefined,
    reportingClosedBy: counterRow?.reporting_closed_by || undefined,
    codesAllocatedAt: counterRow?.codes_allocated_at || undefined,
    markingLocked,
  };
}

export interface CheckInContestantParams {
  competitionId: string;
  participantIdentifier: string;
  checkInMethod?: 'QR_SCAN' | 'MANUAL_LOOKUP';
  manualCodeLetter?: string;
  notes?: string;
  allowLateArrival?: boolean;
  operatorIdToken: string;
  scope?: unknown;
}

export interface CheckInResult {
  success: boolean;
  assignment: FirestoreGreenRoomAssignment;
  isExisting: boolean;
  isLateArrival?: boolean;
  checkInMethod: 'QR_SCAN' | 'MANUAL_LOOKUP';
  qrVerified: boolean;
  message: string;
}

export interface ReportContestantParams {
  competitionId: string;
  participantIdentifier: string;
  checkInMethod?: 'QR_SCAN' | 'MANUAL_LOOKUP';
  notes?: string;
  operatorIdToken: string;
}

export interface ReportContestantResult {
  success: boolean;
  report: FirestoreGreenRoomReport;
  isExisting: boolean;
  reportedCount: number;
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
  /**
   * Stage 1: Record contestant Reporting without assigning a Code Letter.
   */
  static async reportContestant(params: ReportContestantParams): Promise<ReportContestantResult> {
    const operator = await AuthService.assertAdminOrGreenRoom(params.operatorIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database Unavailable: Cannot process Green Room reporting.');
    }

    const { competitionId, participantIdentifier, notes } = params;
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

    const { registrationId, regData, mappedRegs, resolvedMethod, qrVerified } =
      await resolveParticipantAndRegistration({
        admin,
        competitionId,
        compRow,
        participantIdentifier,
        checkInMethod: params.checkInMethod,
      });

    const [{ data: counterRow }, { data: existingReportRow }, { data: allReportRows }] =
      await Promise.all([
        admin.from('green_room_counters').select('*').eq('competition_id', competitionId).maybeSingle(),
        admin
          .from('green_room_reports')
          .select('*')
          .eq('competition_id', competitionId)
          .eq('registration_id', registrationId)
          .maybeSingle(),
        admin.from('green_room_reports').select('*').eq('competition_id', competitionId),
      ]);

    const approvedIds = new Set(
      mappedRegs
        .filter((r) => String(r.data.status || '').trim().toUpperCase() === 'APPROVED')
        .map((r) => r.id)
    );

    if (existingReportRow && existingReportRow.report_status === 'REPORTED') {
      const existing = rowToGreenRoomReportRecord(existingReportRow);
      const currentReportedCount = (allReportRows || []).filter(
        (r) => r.report_status === 'REPORTED' && approvedIds.has(r.registration_id)
      ).length;
      return {
        success: true,
        report: existing,
        isExisting: true,
        reportedCount: currentReportedCount,
        checkInMethod: existing.checkInMethod ?? resolvedMethod,
        qrVerified: existing.qrVerified ?? qrVerified,
        message: `${existing.participantName} is already marked Reported.`,
      };
    }

    const currentPhase = counterRow?.reporting_status || 'OPEN';
    if (currentPhase !== 'OPEN') {
      throw new Error(
        'Workflow Error: Stage 1 Reporting is already closed for this competition. Use Late Arrival Check-In to admit this contestant with the next sequential Code Letter.'
      );
    }

    const now = new Date().toISOString();
    const insertRow = buildReportInsertRow({
      competitionId,
      compRow,
      registrationId,
      regData,
      reportStatus: 'REPORTED',
      operator,
      resolvedMethod,
      qrVerified,
      notes,
      now,
    });

    const { data: savedRow, error: repErr } = await admin
      .from('green_room_reports')
      .upsert(insertRow, { onConflict: 'competition_id,registration_id' })
      .select('*')
      .single();

    if (repErr || !savedRow) {
      throw new Error(`Unable to record Stage 1 report: ${repErr?.message || 'unknown error'}`);
    }

    const newReportedCount =
      (allReportRows || []).filter(
        (r) =>
          r.registration_id !== registrationId &&
          r.report_status === 'REPORTED' &&
          approvedIds.has(r.registration_id)
      ).length + 1;

    await Promise.all([
      admin.from('green_room_counters').upsert({
        competition_id: competitionId,
        reporting_status: 'OPEN',
        reported_count: newReportedCount,
        updated_at: now,
      }),
      writeAuditLog(admin, {
        action:
          resolvedMethod === 'QR_SCAN'
            ? 'GREEN_ROOM_STAGE1_QR_REPORTED'
            : 'GREEN_ROOM_STAGE1_MANUAL_REPORTED',
        actorId: operator.uid,
        actorEmail: operator.email,
        actorRole: operator.role,
        targetCollection: 'greenRoomReports',
        targetDocId: savedRow.id,
        details: {
          competitionId,
          registrationId,
          reportedCount: newReportedCount,
          checkInMethod: resolvedMethod,
          qrVerified,
        },
        timestamp: now,
      }),
    ]);

    const savedRecord = rowToGreenRoomReportRecord(savedRow);
    return {
      success: true,
      report: savedRecord,
      isExisting: false,
      reportedCount: newReportedCount,
      checkInMethod: resolvedMethod,
      qrVerified,
      message: `Marked ${savedRecord.participantName} as Reported (${newReportedCount} reported).`,
    };
  }

  /**
   * Stage 1: Toggle a contestant to REPORTED, ABSENT, or remove back to PENDING while Reporting is OPEN.
   */
  static async updateReportStatus(params: {
    competitionId: string;
    registrationId: string;
    reportStatus: 'REPORTED' | 'ABSENT' | 'PENDING';
    operatorIdToken: string;
  }): Promise<{
    report: FirestoreGreenRoomReport | null;
    reportedCount: number;
  }> {
    const operator = await AuthService.assertAdminOrGreenRoom(params.operatorIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database Unavailable: Cannot update reporting attendance.');
    }

    const { competitionId, registrationId, reportStatus } = params;
    if (!competitionId || !registrationId) {
      throw new Error('Validation Error: competitionId and registrationId are required.');
    }

    const [{ data: counterRow }, { data: existingAssignment }, { data: compRow }, { data: regRow }] =
      await Promise.all([
        admin.from('green_room_counters').select('*').eq('competition_id', competitionId).maybeSingle(),
        admin
          .from('green_room_assignments')
          .select('id, code_letter')
          .eq('competition_id', competitionId)
          .eq('registration_id', registrationId)
          .maybeSingle(),
        admin.from('competitions').select('*').eq('id', competitionId).maybeSingle(),
        admin
          .from('registrations')
          .select('*')
          .eq('id', registrationId)
          .eq('competition_id', competitionId)
          .maybeSingle(),
      ]);

    if (!compRow) {
      throw new Error(`Validation Error: Competition "${competitionId}" not found.`);
    }
    if (!regRow) {
      throw new Error(`Not Found: Registration "${registrationId}" does not belong to this competition.`);
    }
    if (existingAssignment) {
      throw new Error(
        `Conflict Error: Contestant already holds Code Letter ${existingAssignment.code_letter}. Reopen reporting before changing attendance.`
      );
    }

    const currentPhase = counterRow?.reporting_status || 'OPEN';
    if (currentPhase !== 'OPEN') {
      throw new Error(
        'Workflow Error: Reporting is locked. Reopen Reporting first if you need to undo or mark a contestant absent.'
      );
    }

    const now = new Date().toISOString();
    let savedReport: FirestoreGreenRoomReport | null = null;

    if (reportStatus === 'PENDING') {
      await admin
        .from('green_room_reports')
        .delete()
        .eq('competition_id', competitionId)
        .eq('registration_id', registrationId);
    } else {
      const regData = rowToRegistrationRecord(regRow);
      if (
        reportStatus === 'REPORTED' &&
        String(regData.status || '').trim().toUpperCase() !== 'APPROVED'
      ) {
        throw new Error('Eligibility Error: Only APPROVED registrations can be marked Reported.');
      }

      const row = buildReportInsertRow({
        competitionId,
        compRow,
        registrationId,
        regData,
        reportStatus,
        operator,
        resolvedMethod: 'MANUAL_LOOKUP',
        qrVerified: false,
        now,
      });

      const { data: upserted, error: upErr } = await admin
        .from('green_room_reports')
        .upsert(row, { onConflict: 'competition_id,registration_id' })
        .select('*')
        .single();
      if (upErr || !upserted) {
        throw new Error(`Unable to update report status: ${upErr?.message || 'unknown error'}`);
      }
      savedReport = rowToGreenRoomReportRecord(upserted);
    }

    const [{ data: remainingReports }, { data: regRows }] = await Promise.all([
      admin.from('green_room_reports').select('registration_id, report_status').eq('competition_id', competitionId),
      admin.from('registrations').select('id, status').eq('competition_id', competitionId),
    ]);

    const approvedIds = new Set(
      (regRows || [])
        .filter((r) => String(r.status || '').trim().toUpperCase() === 'APPROVED')
        .map((r) => r.id)
    );
    const reportedCount = (remainingReports || []).filter(
      (r) => r.report_status === 'REPORTED' && approvedIds.has(r.registration_id)
    ).length;

    await Promise.all([
      admin.from('green_room_counters').upsert({
        competition_id: competitionId,
        reporting_status: 'OPEN',
        reported_count: reportedCount,
        updated_at: now,
      }),
      writeAuditLog(admin, {
        action: `GREEN_ROOM_REPORT_${reportStatus}`,
        actorId: operator.uid,
        actorEmail: operator.email,
        actorRole: operator.role,
        targetCollection: 'greenRoomReports',
        targetDocId: `${competitionId}_${registrationId}`,
        details: { competitionId, registrationId, reportStatus, reportedCount },
        timestamp: now,
      }),
    ]);

    return { report: savedReport, reportedCount };
  }

  /**
   * Transition Stage 1 -> Stage 2 (`COMPLETE_REPORTING`) or unlock Stage 1 (`REOPEN_REPORTING`).
   */
  static async setReportingStage(params: {
    competitionId: string;
    action: 'COMPLETE_REPORTING' | 'REOPEN_REPORTING';
    resetExistingCodes?: boolean;
    operatorIdToken: string;
  }): Promise<{
    phase: GreenRoomPhaseState;
    message: string;
  }> {
    const operator = await AuthService.assertAdminOrGreenRoom(params.operatorIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database Unavailable: Cannot update Green Room reporting stage.');
    }

    const { competitionId, action, resetExistingCodes } = params;
    if (!competitionId) {
      throw new Error('Validation Error: competitionId is required.');
    }

    const lockCheck = await getMarkingLockState(admin, competitionId);
    if (lockCheck.locked) {
      throw new Error(`Lock Error: ${lockCheck.reason}`);
    }

    const [{ data: reportRows }, { data: regRows }, { data: grRows }] = await Promise.all([
      admin.from('green_room_reports').select('*').eq('competition_id', competitionId),
      admin.from('registrations').select('id, status').eq('competition_id', competitionId),
      admin.from('green_room_assignments').select('id, code_letter').eq('competition_id', competitionId),
    ]);

    const approvedIds = new Set(
      (regRows || [])
        .filter((r) => String(r.status || '').trim().toUpperCase() === 'APPROVED')
        .map((r) => r.id)
    );
    const reportedCount = (reportRows || []).filter(
      (r) => r.report_status === 'REPORTED' && approvedIds.has(r.registration_id)
    ).length;

    const now = new Date().toISOString();

    if (action === 'COMPLETE_REPORTING') {
      if (reportedCount < 1) {
        throw new Error(
          'Validation Error: Mark at least one contestant as Reported before closing Stage 1 reporting.'
        );
      }

      const assignedCount = (grRows || []).length;
      const nextStatus: GreenRoomReportingStatus =
        assignedCount >= reportedCount && assignedCount > 0 ? 'CODES_ALLOCATED' : 'REPORTING_CLOSED';

      const { data: counterRow, error: cntErr } = await admin
        .from('green_room_counters')
        .upsert({
          competition_id: competitionId,
          reporting_status: nextStatus,
          reported_count: reportedCount,
          reporting_closed_at: now,
          reporting_closed_by: operator.uid,
          updated_at: now,
        })
        .select('*')
        .single();

      if (cntErr) {
        throw new Error(`Unable to close reporting: ${cntErr.message}`);
      }

      await writeAuditLog(admin, {
        action: 'GREEN_ROOM_REPORTING_CLOSED',
        actorId: operator.uid,
        actorEmail: operator.email,
        actorRole: operator.role,
        targetCollection: 'greenRoomCounters',
        targetDocId: competitionId,
        details: {
          competitionId,
          reportedCount,
          codePoolRange: `A..${indexToCodeLetter(reportedCount - 1)}`,
        },
        timestamp: now,
      });

      return {
        phase: {
          competitionId,
          reportingStatus: nextStatus,
          reportedCount,
          reportingClosedAt: counterRow?.reporting_closed_at || now,
          reportingClosedBy: counterRow?.reporting_closed_by || operator.uid,
          codesAllocatedAt: counterRow?.codes_allocated_at || undefined,
          markingLocked: false,
        },
        message: `Reporting closed for ${reportedCount} contestant(s). Code Letter pool locked strictly to A–${indexToCodeLetter(reportedCount - 1)}.`,
      };
    }

    // REOPEN_REPORTING
    const existingCodes = (grRows || []).length;
    if (existingCodes > 0 && !resetExistingCodes) {
      throw new Error(
        `Confirmation Required: ${existingCodes} contestant(s) already have Code Letters assigned. Confirm reset to clear un-judged Code Letters and reopen Stage 1 Reporting.`
      );
    }

    if (existingCodes > 0 && resetExistingCodes) {
      await admin.from('green_room_assignments').delete().eq('competition_id', competitionId);
    }

    await Promise.all([
      admin.from('green_room_counters').upsert({
        competition_id: competitionId,
        next_index: 0,
        reporting_status: 'OPEN',
        reported_count: reportedCount,
        reporting_closed_at: null,
        reporting_closed_by: null,
        codes_allocated_at: null,
        updated_at: now,
      }),
      admin.from('competition_marking_locks').upsert({
        competition_id: competitionId,
        updated_at: now,
      }),
      writeAuditLog(admin, {
        action: 'GREEN_ROOM_REPORTING_REOPENED',
        actorId: operator.uid,
        actorEmail: operator.email,
        actorRole: operator.role,
        targetCollection: 'greenRoomCounters',
        targetDocId: competitionId,
        details: {
          competitionId,
          clearedCodeAssignments: existingCodes,
          reportedCount,
        },
        timestamp: now,
      }),
    ]);

    return {
      phase: {
        competitionId,
        reportingStatus: 'OPEN',
        reportedCount,
        markingLocked: false,
      },
      message:
        existingCodes > 0
          ? `Cleared ${existingCodes} un-judged Code Letters and reopened Stage 1 Reporting.`
          : 'Stage 1 Reporting reopened.',
    };
  }

  /**
   * Stage 2 (Batch Shuffle Mode): Randomly shuffle & assign contiguous Code Letters A..ReportedCount
   * to all remaining REPORTED contestants that do not yet have a Code Letter.
   */
  static async allocateBatchCodeLetters(params: {
    competitionId: string;
    operatorIdToken: string;
  }): Promise<{
    assignments: FirestoreGreenRoomAssignment[];
    newlyAllocatedCount: number;
    reportedCount: number;
    codeRange: string;
    message: string;
  }> {
    const operator = await AuthService.assertAdminOrGreenRoom(params.operatorIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database Unavailable: Cannot allocate Code Letters.');
    }

    const { competitionId } = params;
    if (!competitionId) {
      throw new Error('Validation Error: competitionId is required.');
    }

    const lockCheck = await getMarkingLockState(admin, competitionId);
    if (lockCheck.locked) {
      throw new Error(`Lock Error: Cannot allocate Code Letters. ${lockCheck.reason}`);
    }

    const [{ data: compRow }, { data: counterRow }, { data: reportRows }, { data: grRows }, { data: regRows }] =
      await Promise.all([
        admin.from('competitions').select('*').eq('id', competitionId).maybeSingle(),
        admin.from('green_room_counters').select('*').eq('competition_id', competitionId).maybeSingle(),
        admin.from('green_room_reports').select('*').eq('competition_id', competitionId),
        admin.from('green_room_assignments').select('*').eq('competition_id', competitionId),
        admin.from('registrations').select('*').eq('competition_id', competitionId),
      ]);

    if (!compRow) {
      throw new Error(`Validation Error: Competition "${competitionId}" not found.`);
    }

    const currentPhase = counterRow?.reporting_status || 'OPEN';
    if (currentPhase === 'OPEN') {
      throw new Error(
        'Workflow Error: Finish Stage 1 Reporting first before batch-allocating Code Letters.'
      );
    }

    const mappedRegs = (regRows || []).map((row) => ({ id: row.id, data: rowToRegistrationRecord(row) }));
    const registrationById = new Map(mappedRegs.map((r) => [r.id, r.data]));
    const approvedIds = new Set(
      mappedRegs
        .filter((r) => String(r.data.status || '').trim().toUpperCase() === 'APPROVED')
        .map((r) => r.id)
    );

    const activeReports = (reportRows || []).filter(
      (r) => r.report_status === 'REPORTED' && approvedIds.has(r.registration_id)
    );
    if (activeReports.length === 0) {
      throw new Error('Validation Error: No reported approved contestants exist for Code Letter allocation.');
    }

    const existingRoster = buildGreenRoomRosterSnapshot(
      competitionId,
      (grRows || []).map((row) => ({
        id: row.id,
        data: rowToGreenRoomRecord(row) as unknown as Record<string, unknown>,
      }))
    );

    const assignedRegIds = new Set(existingRoster.entries.map((e) => e.registrationId));
    const assignedCodes = existingRoster.entries.map((e) => e.codeLetter);
    const pendingReports = activeReports.filter((r) => !assignedRegIds.has(r.registration_id));
    const reportedCount = Math.max(activeReports.length, existingRoster.entries.length);
    const codeRange = reportedCount > 1 ? `A–${indexToCodeLetter(reportedCount - 1)}` : 'A';

    if (pendingReports.length === 0) {
      const now = new Date().toISOString();
      await admin.from('green_room_counters').upsert({
        competition_id: competitionId,
        reporting_status: 'CODES_ALLOCATED',
        reported_count: reportedCount,
        codes_allocated_at: counterRow?.codes_allocated_at || now,
        updated_at: now,
      });
      return {
        assignments: (grRows || []).map(rowToGreenRoomRecord).sort((a, b) => a.codeIndex - b.codeIndex),
        newlyAllocatedCount: 0,
        reportedCount,
        codeRange,
        message: `All ${reportedCount} reported contestants already hold Code Letters (${codeRange}).`,
      };
    }

    const shuffled = allocateShuffledCodeLetters(
      pendingReports.map((r) => r.registration_id),
      assignedCodes,
      reportedCount
    );

    const now = new Date().toISOString();
    const reportByRegId = new Map(pendingReports.map((r) => [r.registration_id, r]));
    const insertRows: Database['public']['Tables']['green_room_assignments']['Insert'][] = [];

    for (const allocation of shuffled) {
      const regData = registrationById.get(allocation.registrationId);
      const reportRow = reportByRegId.get(allocation.registrationId);
      if (!regData) {
        throw new Error(
          `Roster Integrity Error: Reported registration "${allocation.registrationId}" is missing live registration data.`
        );
      }
      const { insertRow } = buildAssignmentFromRegistration({
        competitionId,
        compRow,
        registrationId: allocation.registrationId,
        regData,
        codeLetter: allocation.codeLetter,
        codeIndex: allocation.codeIndex,
        operator,
        resolvedMethod: (reportRow?.check_in_method as 'QR_SCAN' | 'MANUAL_LOOKUP') || 'MANUAL_LOOKUP',
        qrVerified: Boolean(reportRow?.qr_verified),
        notes: reportRow?.notes || '',
        now,
      });
      insertRows.push(insertRow);
    }

    const { data: insertedRows, error: insErr } = await admin
      .from('green_room_assignments')
      .insert(insertRows)
      .select('*');

    if (insErr) {
      throw new Error(`Conflict Error: Could not allocate batch Code Letters (${insErr.message}).`);
    }

    const totalAssigned = existingRoster.entries.length + insertRows.length;

    await Promise.all([
      admin.from('green_room_counters').upsert({
        competition_id: competitionId,
        next_index: totalAssigned,
        reporting_status: 'CODES_ALLOCATED',
        reported_count: reportedCount,
        codes_allocated_at: now,
        updated_at: now,
      }),
      admin.from('competition_marking_locks').upsert({
        competition_id: competitionId,
        updated_at: now,
      }),
      writeAuditLog(admin, {
        action: 'GREEN_ROOM_BATCH_CODES_ALLOCATED',
        actorId: operator.uid,
        actorEmail: operator.email,
        actorRole: operator.role,
        targetCollection: 'greenRoomAssignments',
        targetDocId: competitionId,
        details: {
          competitionId,
          reportedCount,
          newlyAllocatedCount: insertRows.length,
          codeRange,
        },
        timestamp: now,
      }),
    ]);

    const combined = [...(grRows || []), ...(insertedRows || [])]
      .map(rowToGreenRoomRecord)
      .sort((a, b) => a.codeIndex - b.codeIndex);

    return {
      assignments: combined,
      newlyAllocatedCount: insertRows.length,
      reportedCount,
      codeRange,
      message: `Randomly shuffled & assigned Code Letters ${codeRange} to ${insertRows.length} reported contestant(s) with zero gaps.`,
    };
  }

  /**
   * Stage 2: Individual Spin-Wheel / Manual check-in OR Option A Late Arrival after Reporting closed.
   */
  static async checkInContestant(params: CheckInContestantParams): Promise<CheckInResult> {
    const operator = await AuthService.assertAdminOrGreenRoom(params.operatorIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database Unavailable: Cannot process Green Room check-in.');
    }

    const { competitionId, participantIdentifier, manualCodeLetter, notes, allowLateArrival } = params;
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

    const { registrationId, regData, mappedRegs, resolvedMethod, qrVerified } =
      await resolveParticipantAndRegistration({
        admin,
        competitionId,
        compRow,
        participantIdentifier,
        checkInMethod: params.checkInMethod,
      });

    const assignmentDocId = `${competitionId}_${registrationId}`;

    const [
      { data: existingRow },
      { data: lockRow },
      { data: grRows },
      { data: resultRows },
      { data: counterRow },
      { data: reportRows },
    ] = await Promise.all([
      admin.from('green_room_assignments').select('*').eq('id', assignmentDocId).maybeSingle(),
      admin
        .from('competition_marking_locks')
        .select('*')
        .eq('competition_id', competitionId)
        .maybeSingle(),
      admin.from('green_room_assignments').select('*').eq('competition_id', competitionId),
      admin.from('results').select('ranks').eq('competition_id', competitionId),
      admin.from('green_room_counters').select('*').eq('competition_id', competitionId).maybeSingle(),
      admin.from('green_room_reports').select('*').eq('competition_id', competitionId),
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

    const fullLock = await getMarkingLockState(admin, competitionId);
    if (fullLock.locked) {
      throw new Error(
        `Lock Error: Green Room check-in is locked because ${fullLock.reason || 'judge marking has started.'}`
      );
    }

    const reportedRows = (reportRows || []).filter(
      (r) => r.report_status === 'REPORTED' && approvedRegistrationIds.has(r.registration_id)
    );
    const reportedRegIds = new Set(reportedRows.map((r) => r.registration_id));

    const rawReportingStatus = counterRow?.reporting_status;
    const isLegacyMode =
      (!rawReportingStatus || rawReportingStatus === 'OPEN') &&
      reportedRows.length === 0 &&
      activeGrRows.length > 0;

    if (!isLegacyMode && (!rawReportingStatus || rawReportingStatus === 'OPEN')) {
      throw new Error(
        'Workflow Error: Stage 1 Reporting is still OPEN. Mark contestants as Reported first and click "Finish Reporting" before assigning Code Letters.'
      );
    }

    const now = new Date().toISOString();
    const isAlreadyReported = reportedRegIds.has(registrationId);
    let isLateArrival = false;

    if (!isLegacyMode && !isAlreadyReported) {
      if (!allowLateArrival) {
        throw new Error(
          `Not Reported Error: "${regData.participantName || registrationId}" was not marked Reported in Stage 1. Confirm Late Arrival to admit them and assign the next Code Letter.`
        );
      }
      isLateArrival = true;
      const lateReportRow = buildReportInsertRow({
        competitionId,
        compRow,
        registrationId,
        regData,
        reportStatus: 'REPORTED',
        operator,
        resolvedMethod,
        qrVerified,
        notes: notes || 'Late arrival admitted after Stage 1 reporting closed',
        now,
      });
      const { error: repInsErr } = await admin
        .from('green_room_reports')
        .upsert(lateReportRow, { onConflict: 'competition_id,registration_id' });
      if (repInsErr) {
        throw new Error(`Unable to record late arrival report: ${repInsErr.message}`);
      }
      reportedRegIds.add(registrationId);
    }

    const poolCount = isLegacyMode
      ? approvedRegistrationIds.size
      : Math.max(reportedRegIds.size, roster.entries.length + 1);

    if (roster.entries.length >= poolCount) {
      throw new Error('Conflict Error: Every reported contestant already has a Green Room Code Letter.');
    }

    let assignedCode = '';
    if (manualCodeLetter) {
      const cleanManual = manualCodeLetter.trim().toUpperCase();
      if (!isValidCodeLetter(cleanManual)) {
        throw new Error(
          `Validation Error: Invalid manual Code Letter "${manualCodeLetter}". Must be A-Z or AA-ZZ.`
        );
      }
      if (codeLetterToIndex(cleanManual) >= poolCount) {
        throw new Error(
          `Validation Error: Code Letter "${cleanManual}" is outside the A..${indexToCodeLetter(poolCount - 1)} range for ${poolCount} reported entries.`
        );
      }
      if (roster.codeToRegistration.has(cleanManual)) {
        throw new Error(
          `Conflict Error: Code Letter "${cleanManual}" has already been assigned in competition "${compRow.name}". Choose another code or use automatic assignment.`
        );
      }
      assignedCode = cleanManual;
    } else if (isLateArrival || rawReportingStatus === 'CODES_ALLOCATED') {
      // Option A: Preserve already-printed slips and append the next contiguous Code Letter (e.g. I after A..H).
      assignedCode = getNextSequentialCodeLetterForLateArrival(assignedCodes);
    } else {
      // Stage 2 Spin Wheel reveal strictly over the A..ReportedCount pool
      assignedCode = getRandomAvailableCodeLetter(assignedCodes, poolCount);
    }

    const codeIndex = codeLetterToIndex(assignedCode);
    const { assignment: finalAssignment, insertRow } = buildAssignmentFromRegistration({
      competitionId,
      compRow,
      registrationId,
      regData,
      codeLetter: assignedCode,
      codeIndex,
      operator,
      resolvedMethod,
      qrVerified,
      notes,
      now,
    });

    const { error: insErr } = await admin.from('green_room_assignments').insert(insertRow);
    if (insErr) {
      throw new Error(`Conflict Error: Could not assign Code Letter (${insErr.message}).`);
    }

    const nextAssignedCount = assignedCodes.length + 1;
    const nextReportingStatus: GreenRoomReportingStatus =
      !isLegacyMode && nextAssignedCount >= poolCount
        ? 'CODES_ALLOCATED'
        : ((rawReportingStatus as GreenRoomReportingStatus) || 'OPEN');

    await Promise.all([
      admin.from('green_room_counters').upsert({
        competition_id: competitionId,
        next_index: nextAssignedCount,
        reporting_status: nextReportingStatus,
        reported_count: isLegacyMode ? counterRow?.reported_count || 0 : reportedRegIds.size,
        ...(nextReportingStatus === 'CODES_ALLOCATED'
          ? { codes_allocated_at: counterRow?.codes_allocated_at || now }
          : {}),
        updated_at: now,
      }),
      admin.from('competition_marking_locks').upsert({
        competition_id: competitionId,
        updated_at: now,
      }),
      writeAuditLog(admin, {
        action: isLateArrival
          ? 'GREEN_ROOM_LATE_ARRIVAL_CODE_ASSIGNED'
          : resolvedMethod === 'QR_SCAN'
            ? 'GREEN_ROOM_QR_CHECK_IN'
            : 'GREEN_ROOM_MANUAL_CHECK_IN',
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
          isLateArrival,
          poolCount,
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
      isLateArrival,
      checkInMethod: resolvedMethod,
      qrVerified,
      message: isLateArrival
        ? `Late arrival admitted! Assigned next contiguous Code Letter ${assignedCode}.`
        : `Successfully assigned Code Letter ${assignedCode} to contestant.`,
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

    const lockCheck = await getMarkingLockState(admin, competitionId);
    if (lockCheck.locked) {
      throw new Error(`Lock Error: Code Letter reassignment is locked. ${lockCheck.reason}`);
    }

    const [{ data: grRows }, { data: regRows }, { data: reportRows }, { data: counterRow }] =
      await Promise.all([
        admin.from('green_room_assignments').select('*').eq('competition_id', competitionId),
        admin.from('registrations').select('*').eq('competition_id', competitionId),
        admin.from('green_room_reports').select('registration_id, report_status').eq('competition_id', competitionId),
        admin.from('green_room_counters').select('reporting_status').eq('competition_id', competitionId).maybeSingle(),
      ]);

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

    const reportedRegCount = (reportRows || []).filter(
      (r) => r.report_status === 'REPORTED' && approvedRegistrationIds.has(r.registration_id)
    ).length;
    const isTwoStage =
      reportedRegCount > 0 ||
      counterRow?.reporting_status === 'REPORTING_CLOSED' ||
      counterRow?.reporting_status === 'CODES_ALLOCATED';
    const poolCount = isTwoStage
      ? Math.max(reportedRegCount, roster.entries.length)
      : approvedRegistrationIds.size;

    if (codeLetterToIndex(cleanNewCode) >= poolCount) {
      throw new Error(
        `Validation Error: Code Letter "${cleanNewCode}" is outside the A..${indexToCodeLetter(poolCount - 1)} range for ${poolCount} ${isTwoStage ? 'reported' : 'approved'} entries.`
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

  static async getCompetitionGreenRoomState(
    competitionId: string,
    operatorIdToken: string
  ): Promise<{
    roster: FirestoreGreenRoomAssignment[];
    reports: FirestoreGreenRoomReport[];
    phase: GreenRoomPhaseState;
  }> {
    await AuthService.assertAdminOrGreenRoom(operatorIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      return {
        roster: [],
        reports: [],
        phase: {
          competitionId,
          reportingStatus: 'OPEN',
          reportedCount: 0,
          markingLocked: false,
        },
      };
    }

    const [{ data: grRows }, { data: reportRows }, { data: regRows }, { data: counterRow }, lockCheck] =
      await Promise.all([
        admin.from('green_room_assignments').select('*').eq('competition_id', competitionId),
        admin.from('green_room_reports').select('*').eq('competition_id', competitionId),
        admin.from('registrations').select('id, status').eq('competition_id', competitionId),
        admin.from('green_room_counters').select('*').eq('competition_id', competitionId).maybeSingle(),
        getMarkingLockState(admin, competitionId),
      ]);

    const liveApprovedRegIds = new Set(
      (regRows || [])
        .filter((r) => String(r.status || '').trim().toUpperCase() === 'APPROVED')
        .map((r) => r.id)
    );

    const roster = (grRows || [])
      .map(rowToGreenRoomRecord)
      .filter((a) => liveApprovedRegIds.has(a.registrationId))
      .sort((a, b) => (a.codeIndex ?? 0) - (b.codeIndex ?? 0));

    const reports = (reportRows || [])
      .map(rowToGreenRoomReportRecord)
      .filter((r) => liveApprovedRegIds.has(r.registrationId))
      .sort((a, b) => a.reportedAt.localeCompare(b.reportedAt));

    const phase = resolveEffectivePhaseState({
      competitionId,
      counterRow: counterRow || null,
      activeReports: reports,
      activeAssignments: roster,
      markingLocked: lockCheck.locked,
    });

    return { roster, reports, phase };
  }

  static async getCompetitionRoster(
    competitionId: string,
    operatorIdToken: string,
    _scopeOverride?: unknown
  ): Promise<FirestoreGreenRoomAssignment[]> {
    const state = await GreenRoomService.getCompetitionGreenRoomState(competitionId, operatorIdToken);
    return state.roster;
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
