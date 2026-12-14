/**
 * Judge Service (Supabase Postgres)
 * Manages judge assignments, cryptographic password verification, and mark scoring.
 */

import { createHash, randomUUID } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { rowToCompetitionRecord, rowToRegistrationRecord } from '@/lib/supabase/mappers';
import {
  createJudgeAssignment,
  verifyJudgeAssignment,
  JudgeAssignmentRecord,
  GeneratedCredentials,
  VerificationResult,
} from '@/domain/judgeAuth';
import { AuthService } from './authService';
import { buildAdminJudgeScorecard } from '@/domain/judgeScorecard';
import { isJudgeAssignmentActive, isJudgeAssignmentExpired } from '@/domain/judgeAssignmentStatus';
import { isValidJudgeTotalMark } from '@/domain/judgeMarks';
import { assignCompetitionPositions, calculateGrade, getChampionshipPoints } from '@/domain/scoring';
import {
  buildGreenRoomRosterSnapshot,
  assertGreenRoomEntryMatchesRegistration,
  GreenRoomRosterEntry,
} from '@/domain/greenRoomRoster';
import type { Database, Json } from '@/types/supabase';

type JudgeAssignRow = Database['public']['Tables']['judge_assignments']['Row'];
type MarkEntryRow = Database['public']['Tables']['mark_entries']['Row'];
type GrRow = Database['public']['Tables']['green_room_assignments']['Row'];

function grRowToRecord(row: GrRow): Record<string, unknown> {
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
    participantId: row.participant_id,
    participantName: row.participant_name,
    participantNameSnapshot: row.participant_name_snapshot,
    teamId: row.team_id,
    teamCode: row.team_code,
    teamName: row.team_name,
    chestNumber: row.chest_number,
    type: row.type,
    groupMembers: row.group_members,
    groupMemberIds: row.group_member_ids,
    groupMemberSnapshots: row.group_member_snapshots,
    groupLeaderId: row.group_leader_id,
    groupSize: row.group_size,
    codeLetter: row.code_letter,
    codeIndex: row.code_index,
    status: row.status,
  };
}

function rowToAssignmentRecord(row: JudgeAssignRow): JudgeAssignmentRecord {
  return {
    id: row.id,
    judgeName: row.judge_name,
    judgePhone: row.judge_phone,
    competitionId: row.competition_id,
    competitionCode: row.competition_code,
    competitionName: row.competition_name,
    categoryName: row.category_name,
    type: (row.type === 'GROUP' ? 'GROUP' : 'SOLO'),
    stageName: row.stage_name,
    accessCode: row.access_code,
    secretHash: row.secret_hash,
    salt: row.salt,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    revoked: row.revoked,
    status: row.status as JudgeAssignmentRecord['status'],
  };
}

export class JudgeService {
  private static isMarkRecordSubmitted(markRow?: MarkEntryRow | null): boolean {
    if (!markRow) return false;
    return String(markRow.status || '').toUpperCase() === 'SUBMITTED' || markRow.is_final === true;
  }

  private static toAssignmentStatusShape(row: JudgeAssignRow) {
    return {
      status: row.status,
      expiresAt: row.expires_at,
      revoked: row.revoked === true,
    };
  }

  private static collectAssignedJudgeNames(
    rows: JudgeAssignRow[],
    revokedIds: Set<string>,
    extraNames: string[] = []
  ): string[] {
    const names = rows
      .filter((row) => {
        if (revokedIds.has(row.id)) return false;
        const status = String(row.status || '').toUpperCase();
        return row.revoked !== true && status !== 'REVOKED' && status !== 'EXPIRED';
      })
      .map((row) => String(row.judge_name || '').trim())
      .filter(Boolean);

    for (const extraName of extraNames) {
      const trimmed = extraName.trim();
      if (trimmed) names.push(trimmed);
    }

    return Array.from(new Set(names));
  }

  static async issueAssignment(params: {
    judgeName: string;
    judgePhone: string;
    competitionId: string;
    competitionCode: string;
    competitionName: string;
    categoryName?: string;
    type?: 'SOLO' | 'GROUP';
    stageName: string;
    durationHours?: number;
    baseUrl?: string;
    autoRevokeExpired?: boolean;
    adminIdToken: string;
    scope?: unknown;
  }): Promise<GeneratedCredentials & { autoRevokedExpiredCount: number; autoRevokedExpiredIds: string[] }> {
    if (!params.adminIdToken || typeof params.adminIdToken !== 'string') {
      throw new Error('Unauthorized: Admin ID token is required to issue judge assignments.');
    }
    const adminUser = await AuthService.assertAdmin(params.adminIdToken);
    const admin = getSupabaseAdmin();
    const docId = `asgn-${randomUUID()}`;
    const autoRevokeExpired = params.autoRevokeExpired !== false;

    const creds = await createJudgeAssignment({
      id: docId,
      judgeName: params.judgeName,
      judgePhone: params.judgePhone,
      competitionId: params.competitionId,
      competitionCode: params.competitionCode,
      competitionName: params.competitionName,
      categoryName: params.categoryName,
      type: params.type,
      stageName: params.stageName,
      durationHours: params.durationHours,
      baseUrl: params.baseUrl,
    });

    const autoRevokedExpiredIds: string[] = [];

    if (admin) {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      const [{ data: compRow }, { data: resRow }, { data: existingAssignments }] = await Promise.all([
        admin.from('competitions').select('id').eq('id', params.competitionId).maybeSingle(),
        admin.from('results').select('result_status').eq('id', `res-${params.competitionId}`).maybeSingle(),
        admin.from('judge_assignments').select('*').eq('competition_id', params.competitionId),
      ]);

      const resultStatus = String(resRow?.result_status || '').toUpperCase();
      const canRevokeExpired =
        autoRevokeExpired &&
        resultStatus !== 'PUBLISHED' &&
        resultStatus !== 'READY_TO_PUBLISH';

      const candidateRows = canRevokeExpired
        ? (existingAssignments || []).filter((row) =>
            isJudgeAssignmentExpired(this.toAssignmentStatusShape(row), nowMs)
          )
        : [];

      const candidateMarkIds = candidateRows.map((r) => `me-${r.id}`);
      const { data: markRows } =
        candidateMarkIds.length > 0
          ? await admin.from('mark_entries').select('*').in('id', candidateMarkIds)
          : { data: [] as MarkEntryRow[] };
      const markById = new Map((markRows || []).map((m) => [m.id, m]));

      const revokedIds = new Set<string>();
      for (const row of candidateRows) {
        if (this.isMarkRecordSubmitted(markById.get(`me-${row.id}`))) continue;
        revokedIds.add(row.id);
        autoRevokedExpiredIds.push(row.id);
      }

      if (autoRevokedExpiredIds.length > 0) {
        await admin
          .from('judge_assignments')
          .update({
            revoked: true,
            status: 'REVOKED',
            revoked_at: nowIso,
            revoked_by: adminUser.uid,
            revoke_reason: 'AUTO_EXPIRED_ON_REASSIGN',
            updated_at: nowIso,
          })
          .in('id', autoRevokedExpiredIds);
      }

      const a = creds.assignment;
      const expiresAtMs = new Date(a.expiresAt).getTime();
      const { error: insErr } = await admin.from('judge_assignments').insert({
        id: a.id,
        judge_name: a.judgeName,
        judge_phone: a.judgePhone,
        competition_id: a.competitionId,
        competition_code: a.competitionCode,
        competition_name: a.competitionName,
        category_name: params.categoryName || a.categoryName || '',
        type: params.type || a.type || 'SOLO',
        stage_name: a.stageName,
        access_code: a.accessCode,
        secret_hash: a.secretHash,
        salt: a.salt,
        issued_at: a.issuedAt,
        expires_at: a.expiresAt,
        expires_at_ms: Number.isFinite(expiresAtMs) ? expiresAtMs : nowMs + 86_400_000,
        revoked: a.revoked,
        status: a.status,
        created_at: nowIso,
        updated_at: nowIso,
      });
      if (insErr) {
        throw new Error(`Unable to create judge assignment: ${insErr.message}`);
      }

      if (compRow) {
        const assignedJudges = this.collectAssignedJudgeNames(
          existingAssignments || [],
          revokedIds,
          [params.judgeName]
        );
        await admin
          .from('competitions')
          .update({ assigned_judges: assignedJudges as NonNullable<Json>, updated_at: nowIso })
          .eq('id', params.competitionId);
      }
    }

    return {
      ...creds,
      autoRevokedExpiredCount: autoRevokedExpiredIds.length,
      autoRevokedExpiredIds,
    };
  }

  static async authenticateJudge(
    accessCode: string,
    secret: string,
    _scope?: unknown
  ): Promise<VerificationResult> {
    const admin = getSupabaseAdmin();
    if (!admin) return { valid: false, reason: 'NOT_FOUND' };

    const { data: row } = await admin
      .from('judge_assignments')
      .select('*')
      .eq('access_code', accessCode.trim().toUpperCase())
      .maybeSingle();

    if (!row) return { valid: false, reason: 'NOT_FOUND' };
    return verifyJudgeAssignment(rowToAssignmentRecord(row), secret);
  }

  private static async validateScoresPayload(
    admin: SupabaseClient<Database>,
    competitionId: string,
    scores: Record<string, Record<string, number> | number>,
    expectedRosterVersion: string,
    allowPartial = false
  ): Promise<{
    resolvedRegistrations: Map<string, string>;
    rosterEntries: GreenRoomRosterEntry[];
    rosterVersion: string;
  }> {
    if (
      !scores ||
      typeof scores !== 'object' ||
      Array.isArray(scores) ||
      (!allowPartial && Object.keys(scores).length === 0)
    ) {
      throw new Error('Validation Error: At least one participant score must be provided.');
    }
    if (!/^[a-f0-9]{64}$/.test(expectedRosterVersion || '')) {
      throw new Error(
        'Stale Mapping Error: The judging screen has no valid Green Room roster version. Refresh the judge session.'
      );
    }

    const [{ data: compRow }, { data: regRows }, { data: grRows }] = await Promise.all([
      admin.from('competitions').select('*').eq('id', competitionId).maybeSingle(),
      admin.from('registrations').select('*').eq('competition_id', competitionId),
      admin.from('green_room_assignments').select('*').eq('competition_id', competitionId),
    ]);

    if (!compRow) {
      throw new Error(`Validation Error: Competition "${competitionId}" no longer exists.`);
    }
    if (!regRows || regRows.length === 0) {
      throw new Error(
        `Validation Error: Competition "${competitionId}" has zero registrations. Scoring cannot proceed.`
      );
    }

    const criteriaList = Array.isArray(compRow.criteria)
      ? (compRow.criteria as Array<{ id: string; name: string; maxMarks: number }>)
      : [];
    const compMaxMarks =
      criteriaList.length > 0
        ? criteriaList.reduce((acc, c) => acc + (c.maxMarks || 0), 0)
        : 100;

    const mappedRegs = regRows.map((r) => ({ id: r.id, data: rowToRegistrationRecord(r) }));
    const approvedRegistrationIds = new Set(
      mappedRegs
        .filter((r) => String(r.data.status || '').trim().toUpperCase() === 'APPROVED')
        .map((r) => r.id)
    );

    const ineligibleKeys = new Map<string, string>();
    const directContestantIdentifiers = new Set<string>();

    mappedRegs.forEach(({ id: regId, data }) => {
      directContestantIdentifiers.add(regId);
      if (data.participantId) directContestantIdentifiers.add(String(data.participantId).trim());
      if (data.chestNumber) {
        directContestantIdentifiers.add(String(data.chestNumber).trim());
        directContestantIdentifiers.add(String(data.chestNumber).trim().toUpperCase());
      }
      if (data.code) {
        directContestantIdentifiers.add(String(data.code).trim());
        directContestantIdentifiers.add(String(data.code).trim().toUpperCase());
      }
      if (!approvedRegistrationIds.has(regId)) {
        const rawStatus = data.status;
        const displayStatus =
          typeof rawStatus === 'string' && rawStatus.trim()
            ? rawStatus.trim().toUpperCase()
            : 'MISSING';
        const reason = `ineligible registration (status: ${displayStatus})`;
        ineligibleKeys.set(regId, reason);
        if (data.participantId) ineligibleKeys.set(String(data.participantId), reason);
        if (data.chestNumber) ineligibleKeys.set(String(data.chestNumber), reason);
        if (data.code) ineligibleKeys.set(String(data.code), reason);
      }
    });

    const normalizedScoreKeys = new Map<string, string>();
    for (const scoreKey of Object.keys(scores)) {
      const cleanKey = scoreKey.trim();
      const cleanUpperKey = cleanKey.toUpperCase();
      if (ineligibleKeys.has(scoreKey) || ineligibleKeys.has(cleanKey)) {
        throw new Error(
          `Validation Error: This score key resolves to an ${ineligibleKeys.get(scoreKey) || ineligibleKeys.get(cleanKey)}. Only Code Letters assigned to approved registrations can be scored.`
        );
      }
      if (directContestantIdentifiers.has(cleanKey) || directContestantIdentifiers.has(cleanUpperKey)) {
        throw new Error(
          'Validation Error: Direct contestant identifiers are not accepted. Judges must submit scores using only assigned anonymous Green Room Code Letters.'
        );
      }
      if (!cleanUpperKey) {
        throw new Error('Validation Error: Empty Code Letter score keys are not allowed.');
      }
      if (normalizedScoreKeys.has(cleanUpperKey)) {
        throw new Error(
          `Validation Error: Duplicate Code Letter key "${cleanUpperKey}" was supplied more than once.`
        );
      }
      normalizedScoreKeys.set(cleanUpperKey, scoreKey);
    }

    if (approvedRegistrationIds.size === 0) {
      throw new Error(
        `Validation Error: Competition "${competitionId}" has zero eligible approved registrations. Scoring cannot proceed.`
      );
    }
    if (!grRows || grRows.length === 0) {
      throw new Error(
        `Validation Error: No contestants have checked in to the Green Room for competition "${competitionId}". No Code Letter is assigned to an eligible registration, so scoring cannot proceed.`
      );
    }

    const roster = buildGreenRoomRosterSnapshot(
      competitionId,
      grRows.map((row) => ({ id: row.id, data: grRowToRecord(row) }))
    );
    if (roster.version !== expectedRosterVersion) {
      throw new Error(
        'Stale Mapping Error: The Green Room Code Letter roster changed after this judge opened the scorecard. No marks were saved. Refresh the roster and verify every Code Letter again.'
      );
    }

    const registrationById = new Map(mappedRegs.map((r) => [r.id, r.data]));
    for (const entry of roster.entries) {
      if (!approvedRegistrationIds.has(entry.registrationId)) {
        throw new Error(
          `Roster Integrity Error: Code Letter "${entry.codeLetter}" points to a registration that is not currently approved. Judging has been blocked.`
        );
      }
      const liveReg = registrationById.get(entry.registrationId);
      if (!liveReg) {
        throw new Error('Roster Integrity Error: A Code Letter has no live registration identity record.');
      }
      assertGreenRoomEntryMatchesRegistration(entry, liveReg);
    }

    const missingCodes = roster.entries
      .map((entry) => entry.codeLetter)
      .filter((codeLetter) => !normalizedScoreKeys.has(codeLetter));
    const unexpectedCodes = Array.from(normalizedScoreKeys.keys()).filter(
      (codeLetter) => !roster.codeToRegistration.has(codeLetter)
    );
    if (unexpectedCodes.length > 0) {
      throw new Error(
        `Validation Error: Code Letter "${unexpectedCodes[0]}" is not a valid assigned Green Room Code Letter in the current roster.`
      );
    }
    if (!allowPartial && (missingCodes.length > 0 || normalizedScoreKeys.size !== roster.entries.length)) {
      throw new Error(
        `Validation Error: Marks are required for every checked-in Code Letter. Missing: ${missingCodes.join(', ') || 'roster count mismatch'}.`
      );
    }

    const scoredRegistrationIds = new Set<string>();
    const resolvedRegistrations = new Map<string, string>();

    for (const [cleanUpperKey, originalScoreKey] of normalizedScoreKeys.entries()) {
      const resolvedRegId = roster.codeToRegistration.get(cleanUpperKey);
      if (!resolvedRegId) {
        throw new Error(
          `Validation Error: Code Letter "${cleanUpperKey}" is not a valid assigned Green Room code for competition "${competitionId}".`
        );
      }
      if (!approvedRegistrationIds.has(resolvedRegId)) {
        throw new Error(
          `Validation Error: Code Letter "${cleanUpperKey}" is not assigned to an approved registration.`
        );
      }
      if (scoredRegistrationIds.has(resolvedRegId)) {
        throw new Error(
          `Validation Error: More than one Code Letter resolves to the same registration for "${originalScoreKey}".`
        );
      }
      scoredRegistrationIds.add(resolvedRegId);
      resolvedRegistrations.set(originalScoreKey, resolvedRegId);

      const scoreVal = scores[originalScoreKey];
      if (typeof scoreVal === 'number') {
        if (!isValidJudgeTotalMark(scoreVal)) {
          throw new Error(
            `Validation Error: Total mark for Code Letter "${cleanUpperKey}" (${scoreVal}) must be a whole number from 0 to 100.`
          );
        }
      } else if (typeof scoreVal === 'object' && scoreVal !== null && !Array.isArray(scoreVal)) {
        const critEntries = Object.entries(scoreVal);
        if (critEntries.length === 0) {
          throw new Error(
            `Validation Error: Criteria marks for Code Letter "${cleanUpperKey}" cannot be empty.`
          );
        }

        let participantTotal = 0;
        const seenCriterionIds = new Set<string>();
        for (const [critKey, critMark] of critEntries) {
          if (typeof critMark !== 'number' || !Number.isFinite(critMark) || critMark < 0) {
            throw new Error(
              `Validation Error: Criterion "${critKey}" score for Code "${cleanUpperKey}" must be a non-negative number.`
            );
          }
          if (criteriaList.length > 0) {
            const rubricCriterion = criteriaList.find(
              (c) => c.id === critKey || c.name.toLowerCase() === critKey.toLowerCase()
            );
            if (!rubricCriterion) {
              throw new Error(
                `Validation Error: Criterion "${critKey}" is not part of the competition rubric.`
              );
            }
            seenCriterionIds.add(rubricCriterion.id);
            if (critMark > rubricCriterion.maxMarks) {
              throw new Error(
                `Validation Error: Criterion "${critKey}" score (${critMark}) exceeds its maximum of ${rubricCriterion.maxMarks}.`
              );
            }
          } else if (critMark > 100) {
            throw new Error(`Validation Error: Criterion "${critKey}" must be between 0 and 100.`);
          }
          participantTotal += critMark;
        }

        if (criteriaList.length > 0) {
          const missingCriteria = criteriaList.filter((c) => !seenCriterionIds.has(c.id));
          if (missingCriteria.length > 0) {
            throw new Error(
              `Validation Error: Code "${cleanUpperKey}" is missing criterion marks: ${missingCriteria.map((c) => c.name || c.id).join(', ')}.`
            );
          }
        }
        if (participantTotal > 100 || participantTotal > compMaxMarks) {
          throw new Error(
            `Validation Error: Criteria total for Code "${cleanUpperKey}" must not exceed 100 or the competition maximum.`
          );
        }
      } else {
        throw new Error(`Validation Error: Invalid score format for Code Letter "${cleanUpperKey}".`);
      }
    }

    return {
      resolvedRegistrations,
      rosterEntries: roster.entries,
      rosterVersion: roster.version,
    };
  }

  static async saveDraftMarks(params: {
    assignmentId: string;
    competitionId: string;
    secret: string;
    rosterVersion: string;
    scores: Record<string, Record<string, number> | number>;
    remarks?: string;
    scope?: unknown;
  }): Promise<{ success: boolean; markEntryId: string; updatedAt: string }> {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Unavailable: Cannot save draft marks.');

    const { data: assignRow } = await admin
      .from('judge_assignments')
      .select('*')
      .eq('id', params.assignmentId)
      .maybeSingle();

    if (!assignRow) throw new Error('Unauthorized: Judge assignment not found.');
    const assignment = rowToAssignmentRecord(assignRow);

    if (assignment.competitionId !== params.competitionId) {
      throw new Error(
        `Unauthorized: Scope violation. Judge assignment is bound to competition "${assignment.competitionId}", cannot save marks for "${params.competitionId}".`
      );
    }
    if (assignment.revoked || assignment.status === 'REVOKED') {
      throw new Error('Unauthorized: Assignment has been revoked.');
    }
    if (assignment.status === 'SUBMITTED') {
      throw new Error('Unauthorized: Scorecard has already been finalized and submitted. Marks are immutable.');
    }
    if (assignment.expiresAt && new Date(assignment.expiresAt) < new Date()) {
      throw new Error('Unauthorized: Assignment has expired.');
    }

    const authResult = await verifyJudgeAssignment(assignment, params.secret);
    if (!authResult.valid) {
      throw new Error(`Unauthorized: Judge authentication failed (${authResult.reason}).`);
    }

    const { resolvedRegistrations, rosterVersion } = await this.validateScoresPayload(
      admin,
      params.competitionId,
      params.scores,
      params.rosterVersion,
      true
    );
    const normalizedScores = Object.fromEntries(
      Object.entries(params.scores).map(([key, value]) => [resolvedRegistrations.get(key) || key, value])
    );

    const { data: lockRow } = await admin
      .from('competition_marking_locks')
      .select('reassignment_in_progress')
      .eq('competition_id', params.competitionId)
      .maybeSingle();
    if (lockRow?.reassignment_in_progress) {
      throw new Error(
        'Lock Conflict: Code Letter reassignment is currently in progress for this competition. Please retry.'
      );
    }

    const updatedAt = new Date().toISOString();
    const markEntryId = `me-${params.assignmentId}`;

    await Promise.all([
      admin.from('competition_marking_locks').upsert({
        competition_id: params.competitionId,
        locked: true,
        marking_started: true,
        locked_by: assignment.judgeName || params.assignmentId,
        locked_at: updatedAt,
        updated_at: updatedAt,
      }),
      admin.from('mark_entries').upsert({
        id: markEntryId,
        assignment_id: params.assignmentId,
        competition_id: params.competitionId,
        competition_code: assignment.competitionCode,
        competition_name: assignment.competitionName,
        category_name: assignment.categoryName || '',
        type: assignment.type || 'SOLO',
        judge_name: assignment.judgeName,
        judge_phone: assignment.judgePhone,
        status: 'DRAFT',
        is_final: false,
        scores: normalizedScores as NonNullable<Json>,
        roster_version: rosterVersion,
        remarks: params.remarks || '',
        updated_at: updatedAt,
      }),
      admin
        .from('judge_assignments')
        .update({
          status: 'IN_PROGRESS',
          last_draft_at: updatedAt,
          updated_at: updatedAt,
        })
        .eq('id', params.assignmentId),
    ]);

    return { success: true, markEntryId, updatedAt };
  }

  static async refreshResultForCompetition(competitionId: string, _scope?: unknown): Promise<void> {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Unavailable: Cannot refresh result positions.');
    await this.updateResultForCompetition(admin, competitionId);
  }

  private static async updateResultForCompetition(
    admin: SupabaseClient<Database>,
    competitionId: string
  ): Promise<void> {
    const [{ data: compRow }, { data: assignmentRows }, { data: regRows }, { data: grRows }] =
      await Promise.all([
        admin.from('competitions').select('*').eq('id', competitionId).maybeSingle(),
        admin.from('judge_assignments').select('*').eq('competition_id', competitionId),
        admin.from('registrations').select('*').eq('competition_id', competitionId),
        admin.from('green_room_assignments').select('*').eq('competition_id', competitionId),
      ]);

    if (!compRow) return;
    const assignments = (assignmentRows || []).filter(
      (a) => !a.revoked && a.status !== 'REVOKED' && a.status !== 'EXPIRED'
    );
    if (assignments.length === 0 || assignments.some((a) => a.status !== 'SUBMITTED')) return;

    const markIds = assignments.map((a) => `me-${a.id}`);
    const { data: markRows } = await admin.from('mark_entries').select('*').in('id', markIds);
    const markById = new Map((markRows || []).map((m) => [m.id, m]));
    const submittedMarks = assignments.map((a) => markById.get(`me-${a.id}`) || null);
    if (submittedMarks.some((m) => !m || m.status !== 'SUBMITTED')) return;

    const finalRoster = buildGreenRoomRosterSnapshot(
      competitionId,
      (grRows || []).map((row) => ({ id: row.id, data: grRowToRecord(row) }))
    );
    const mappedRegs = (regRows || []).map((r) => ({ id: r.id, data: rowToRegistrationRecord(r) }));
    const approvedRegistrationIds = new Set(
      mappedRegs
        .filter((r) => String(r.data.status || '').trim().toUpperCase() === 'APPROVED')
        .map((r) => r.id)
    );
    const finalRegistrationById = new Map(mappedRegs.map((r) => [r.id, r.data]));

    for (const entry of finalRoster.entries) {
      if (!approvedRegistrationIds.has(entry.registrationId)) {
        throw new Error(
          `Roster Integrity Error: Final result generation blocked because Code Letter "${entry.codeLetter}" no longer points to an approved registration.`
        );
      }
      const liveReg = finalRegistrationById.get(entry.registrationId);
      if (!liveReg) {
        throw new Error(
          'Roster Integrity Error: Final result generation blocked because a Code Letter has no live registration identity record.'
        );
      }
      assertGreenRoomEntryMatchesRegistration(entry, liveReg);
    }

    const expectedRegistrationIds = finalRoster.entries.map((e) => e.registrationId).sort();

    for (const mark of submittedMarks) {
      if (!mark) continue;
      const scoreMap =
        mark.scores && typeof mark.scores === 'object' && !Array.isArray(mark.scores)
          ? (mark.scores as Record<string, unknown>)
          : {};
      const submittedRegistrationIds = Object.keys(scoreMap).sort();
      if (submittedRegistrationIds.some((id) => !finalRoster.registrationToCode.has(id))) {
        throw new Error(
          'Roster Integrity Error: Final result generation blocked because a submitted score points to a registration outside the current Green Room roster.'
        );
      }

      if (typeof mark.roster_version === 'string') {
        if (mark.roster_version !== finalRoster.version) {
          throw new Error(
            'Stale Mapping Error: Final result generation blocked because a judge scorecard was recorded against a different Green Room roster version.'
          );
        }
        if (JSON.stringify(submittedRegistrationIds) !== JSON.stringify(expectedRegistrationIds)) {
          throw new Error(
            'Roster Integrity Error: Final result generation blocked because a new-format judge scorecard does not cover the exact Green Room roster.'
          );
        }

        const archivedRoster = Array.isArray(mark.anonymous_roster)
          ? (mark.anonymous_roster as Array<Record<string, unknown>>)
              .filter((item) => Boolean(item && typeof item === 'object'))
              .map((item) => ({
                codeLetter: String(item.codeLetter || '').trim().toUpperCase(),
                codeIndex: Number(item.codeIndex),
              }))
              .sort((a, b) => a.codeIndex - b.codeIndex)
          : [];
        const currentAnonymousRoster = finalRoster.entries.map(({ codeLetter, codeIndex }) => ({
          codeLetter,
          codeIndex,
        }));
        if (JSON.stringify(archivedRoster) !== JSON.stringify(currentAnonymousRoster)) {
          throw new Error(
            'Roster Integrity Error: Final result generation blocked because the archived anonymous roster does not match the official Green Room mapping.'
          );
        }

        const archivedMapping = Array.isArray(mark.code_registration_snapshot)
          ? (mark.code_registration_snapshot as Array<Record<string, unknown>>)
              .filter((item) => Boolean(item && typeof item === 'object'))
              .map((item) => ({
                registrationId: String(item.registrationId || ''),
                codeLetter: String(item.codeLetter || '').trim().toUpperCase(),
                codeIndex: Number(item.codeIndex),
              }))
              .sort((a, b) => a.codeIndex - b.codeIndex)
          : [];
        const currentMapping = finalRoster.entries.map(({ registrationId, codeLetter, codeIndex }) => ({
          registrationId,
          codeLetter,
          codeIndex,
        }));
        if (JSON.stringify(archivedMapping) !== JSON.stringify(currentMapping)) {
          throw new Error(
            'Roster Integrity Error: Final result generation blocked because the archived Code Letter-to-registration mapping does not match the official Green Room mapping.'
          );
        }
      }
    }

    const criteria = Array.isArray(compRow.criteria)
      ? (compRow.criteria as Array<{ id: string; name?: string; maxMarks?: number }>)
      : [];
    const maxMarks = criteria.length
      ? criteria.reduce((total, c) => total + Number(c.maxMarks || 0), 0)
      : 100;
    if (maxMarks <= 0) {
      throw new Error(`Validation Error: Competition "${competitionId}" has an invalid maximum mark value.`);
    }

    const criterionLookup = new Map<string, string>();
    criteria.forEach((c) => {
      criterionLookup.set(String(c.id).trim().toLowerCase(), c.id);
      if (c.name) criterionLookup.set(c.name.trim().toLowerCase(), c.id);
    });

    const criterionMarksByRegistration = new Map<string, Map<string, number[]>>();
    const criterionScorecardTotalsByRegistration = new Map<string, number[]>();
    const legacyTotalsByRegistration = new Map<string, number[]>();

    submittedMarks.forEach((mark) => {
      if (!mark) return;
      const scorecard = (mark.scores || {}) as Record<string, Record<string, number> | number>;
      const hasVerifiedHundredPointSnapshot = typeof mark.roster_version === 'string';
      Object.entries(scorecard).forEach(([registrationId, value]) => {
        const resultCodeLetter =
          finalRoster.registrationToCode.get(registrationId)?.codeLetter || 'an unknown Code Letter';
        if (typeof value === 'number') {
          if (
            !Number.isFinite(value) ||
            value < 0 ||
            value > (hasVerifiedHundredPointSnapshot ? 100 : maxMarks)
          ) {
            throw new Error(
              `Validation Error: Stored total mark for Code "${resultCodeLetter}" is outside the allowed competition range.`
            );
          }
          const totals = legacyTotalsByRegistration.get(registrationId) || [];
          totals.push(
            hasVerifiedHundredPointSnapshot ? value : Number(((value / maxMarks) * 100).toFixed(2))
          );
          legacyTotalsByRegistration.set(registrationId, totals);
          return;
        }

        const byCriterion =
          criterionMarksByRegistration.get(registrationId) || new Map<string, number[]>();
        let scorecardTotal = 0;
        Object.entries(value).forEach(([criterionKey, rawScore]) => {
          const criterionId = criterionLookup.get(criterionKey.trim().toLowerCase());
          if (!criterionId) {
            throw new Error(
              `Validation Error: Unknown criterion "${criterionKey}" found in the submitted scorecard for Code "${resultCodeLetter}".`
            );
          }
          const markValue = Number(rawScore);
          if (!Number.isFinite(markValue)) {
            throw new Error(
              `Validation Error: Invalid mark for criterion "${criterionKey}" in the scorecard for Code "${resultCodeLetter}".`
            );
          }
          scorecardTotal += markValue;
          const values = byCriterion.get(criterionId) || [];
          values.push(markValue);
          byCriterion.set(criterionId, values);
        });
        criterionMarksByRegistration.set(registrationId, byCriterion);

        const scorecardTotals = criterionScorecardTotalsByRegistration.get(registrationId) || [];
        scorecardTotals.push(Number(((scorecardTotal / maxMarks) * 100).toFixed(2)));
        criterionScorecardTotalsByRegistration.set(registrationId, scorecardTotals);
      });
    });

    const approvedRegs = mappedRegs.filter(
      (r) => String(r.data.status || '').trim().toUpperCase() === 'APPROVED'
    );
    const evaluated = approvedRegs.flatMap((reg) => {
      const criterionMap = criterionMarksByRegistration.get(reg.id);
      const criterionScorecardTotals = criterionScorecardTotalsByRegistration.get(reg.id) || [];
      const legacyTotals = legacyTotalsByRegistration.get(reg.id) || [];

      let score: number;
      if (legacyTotals.length > 0 && criterionScorecardTotals.length > 0) {
        const allJudgeTotals = [...legacyTotals, ...criterionScorecardTotals];
        score = Number(
          (allJudgeTotals.reduce((s, v) => s + v, 0) / allJudgeTotals.length).toFixed(2)
        );
      } else if (criterionMap && criterionMap.size > 0) {
        const criterionAverages = criteria.map((criterion) => {
          const marks = criterionMap.get(criterion.id) || [];
          return marks.length ? marks.reduce((s, m) => s + m, 0) / marks.length : 0;
        });
        const criterionTotal = criterionAverages.reduce((s, a) => s + a, 0);
        score = Number(((criterionTotal / maxMarks) * 100).toFixed(2));
      } else {
        if (legacyTotals.length === 0) return [];
        score = Number((legacyTotals.reduce((s, v) => s + v, 0) / legacyTotals.length).toFixed(2));
      }

      return [
        {
          registrationId: reg.id,
          bib: String(reg.data.chestNumber || ''),
          candidateName: String(reg.data.participantName || ''),
          teamId: String(reg.data.teamId || ''),
          teamCode: String(reg.data.teamCode || ''),
          teamName: String(reg.data.teamName || ''),
          teamColor: '#2563EB',
          score,
          grade: calculateGrade(score, 100),
        },
      ];
    });

    const compType = compRow.type === 'GROUP' ? 'GROUP' : 'SOLO';
    const ranks = assignCompetitionPositions(evaluated).map((entry) => ({
      ...entry,
      officialPoints: getChampionshipPoints(compType, entry.grade, entry.rank),
      totalEarnedPoints: getChampionshipPoints(compType, entry.grade, entry.rank),
    }));

    const resultId = `res-${competitionId}`;
    const { data: existingResult } = await admin
      .from('results')
      .select('result_status')
      .eq('id', resultId)
      .maybeSingle();

    if (
      existingResult &&
      ['PUBLISHED', 'READY_TO_PUBLISH'].includes(existingResult.result_status)
    ) {
      return;
    }

    const now = new Date().toISOString();
    await admin.from('results').upsert({
      id: resultId,
      competition_id: competitionId,
      competition_code: compRow.code || '',
      competition_name: compRow.name || '',
      category_name: compRow.category_name || '',
      type: compType,
      stage_name: compRow.stage_name || 'Main Stage',
      marks_status: 'COMPLETE',
      result_status: 'READY_FOR_REVIEW',
      announced: false,
      announced_at: null,
      announced_by: null,
      ranks: ranks as unknown as NonNullable<Json>,
      poster_released: false,
      updated_at: now,
    });
  }

  static async submitMarks(params: {
    assignmentId: string;
    competitionId: string;
    secret: string;
    rosterVersion: string;
    scores: Record<string, Record<string, number> | number>;
    scope?: unknown;
  }): Promise<{
    success: boolean;
    marksRecorded: number;
    verificationHash: string;
    submittedAt: string;
    markEntryId: string;
  }> {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Unavailable: Cannot submit marks.');

    const { data: assignRow } = await admin
      .from('judge_assignments')
      .select('*')
      .eq('id', params.assignmentId)
      .maybeSingle();

    if (!assignRow) throw new Error('Unauthorized: Judge assignment not found.');
    const assignment = rowToAssignmentRecord(assignRow);

    if (assignment.competitionId !== params.competitionId) {
      throw new Error(
        `Unauthorized: Scope violation. Judge assignment is bound to competition "${assignment.competitionId}", cannot submit marks for "${params.competitionId}".`
      );
    }
    if (assignment.revoked || assignment.status === 'REVOKED') {
      throw new Error('Unauthorized: Assignment has been revoked.');
    }
    if (assignment.status === 'SUBMITTED') {
      throw new Error('Unauthorized: Scorecard has already been finalized and submitted. Marks are immutable.');
    }
    if (assignment.expiresAt && new Date(assignment.expiresAt) < new Date()) {
      throw new Error('Unauthorized: Assignment has expired.');
    }

    const authResult = await verifyJudgeAssignment(assignment, params.secret);
    if (!authResult.valid) {
      throw new Error(`Unauthorized: Judge authentication failed (${authResult.reason}).`);
    }

    const { resolvedRegistrations, rosterEntries, rosterVersion } = await this.validateScoresPayload(
      admin,
      params.competitionId,
      params.scores,
      params.rosterVersion,
      false
    );
    const normalizedScores = Object.fromEntries(
      Object.entries(params.scores).map(([key, value]) => [resolvedRegistrations.get(key)!, value])
    );

    const anonymousRoster = rosterEntries.map(({ codeLetter, codeIndex }) => ({
      codeLetter,
      codeIndex,
    }));
    const codeRegistrationSnapshot = rosterEntries.map(({ registrationId, codeLetter, codeIndex }) => ({
      registrationId,
      codeLetter,
      codeIndex,
    }));

    const submittedAt = new Date().toISOString();
    const hashPayload = `${params.assignmentId}:${params.competitionId}:${rosterVersion}:${submittedAt}:${JSON.stringify(normalizedScores)}:${JSON.stringify(codeRegistrationSnapshot)}`;
    const verificationHash = 'SHA256:' + createHash('sha256').update(hashPayload).digest('hex');
    const markEntryId = `me-${params.assignmentId}`;

    const { data: lockRow } = await admin
      .from('competition_marking_locks')
      .select('reassignment_in_progress')
      .eq('competition_id', params.competitionId)
      .maybeSingle();
    if (lockRow?.reassignment_in_progress) {
      throw new Error(
        'Lock Conflict: Code Letter reassignment is currently in progress for this competition. Please retry.'
      );
    }

    await Promise.all([
      admin.from('competition_marking_locks').upsert({
        competition_id: params.competitionId,
        locked: true,
        marking_started: true,
        finalized: true,
        locked_by: assignment.judgeName || params.assignmentId,
        locked_at: submittedAt,
        updated_at: submittedAt,
      }),
      admin.from('mark_entries').upsert({
        id: markEntryId,
        assignment_id: params.assignmentId,
        competition_id: params.competitionId,
        competition_code: assignment.competitionCode,
        competition_name: assignment.competitionName,
        category_name: assignment.categoryName || '',
        type: assignment.type || 'SOLO',
        judge_name: assignment.judgeName,
        judge_phone: assignment.judgePhone,
        status: 'SUBMITTED',
        is_final: true,
        scores: normalizedScores as NonNullable<Json>,
        anonymous_roster: anonymousRoster as unknown as NonNullable<Json>,
        code_registration_snapshot: codeRegistrationSnapshot as unknown as NonNullable<Json>,
        roster_version: rosterVersion,
        submitted_at: submittedAt,
        verification_hash: verificationHash,
        updated_at: submittedAt,
      }),
      admin
        .from('judge_assignments')
        .update({
          status: 'SUBMITTED',
          submitted_at: submittedAt,
          verification_hash: verificationHash,
          updated_at: submittedAt,
        })
        .eq('id', params.assignmentId),
    ]);

    await this.updateResultForCompetition(admin, params.competitionId);

    return {
      success: true,
      marksRecorded: Object.keys(normalizedScores).length,
      verificationHash,
      submittedAt,
      markEntryId,
    };
  }

  static async getAdminScorecard(
    assignmentId: string,
    adminIdToken: string,
    _scopeOverride?: unknown
  ) {
    if (!adminIdToken || typeof adminIdToken !== 'string') {
      throw new Error('Unauthorized: Admin ID token is required to view judge marks.');
    }
    await AuthService.assertAdmin(adminIdToken);

    if (typeof assignmentId !== 'string' || !assignmentId.trim()) {
      throw new Error('Validation Error: A valid judge assignment ID is required.');
    }

    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Unavailable: Cannot load judge marks.');

    const { data: assignRow } = await admin
      .from('judge_assignments')
      .select('*')
      .eq('id', assignmentId)
      .maybeSingle();
    if (!assignRow) throw new Error('Not Found: Judge assignment does not exist.');

    const competitionId = String(assignRow.competition_id || '').trim();
    if (!competitionId) {
      throw new Error('Scorecard Data Error: Judge assignment has no competition reference.');
    }

    const [{ data: compRow }, { data: markRow }] = await Promise.all([
      admin.from('competitions').select('*').eq('id', competitionId).maybeSingle(),
      admin.from('mark_entries').select('*').eq('id', `me-${assignmentId}`).maybeSingle(),
    ]);
    if (!compRow) throw new Error('Not Found: The assigned competition no longer exists.');

    const markData: Record<string, unknown> | null = markRow
      ? {
          id: markRow.id,
          assignmentId: markRow.assignment_id,
          competitionId: markRow.competition_id,
          status: markRow.status,
          isFinal: markRow.is_final,
          scores: markRow.scores,
          rosterVersion: markRow.roster_version,
          anonymousRoster: markRow.anonymous_roster,
          codeRegistrationSnapshot: markRow.code_registration_snapshot,
          submittedAt: markRow.submitted_at,
          verificationHash: markRow.verification_hash,
          remarks: markRow.remarks,
          updatedAt: markRow.updated_at,
        }
      : null;

    const markStatus = String(markData?.status || '').trim().toUpperCase();
    const grRows =
      markStatus === 'DRAFT'
        ? (await admin.from('green_room_assignments').select('*').eq('competition_id', competitionId)).data
        : null;

    return buildAdminJudgeScorecard({
      assignment: {
        ...rowToAssignmentRecord(assignRow),
        submittedAt: assignRow.submitted_at,
        verificationHash: assignRow.verification_hash,
      },
      markData,
      competition: rowToCompetitionRecord(compRow),
      greenRoomDocuments: (grRows || []).map((row) => ({ id: row.id, data: grRowToRecord(row) })),
    });
  }

  static async revokeAssignment(
    assignmentId: string,
    adminIdToken: string,
    _scopeOverride?: unknown
  ): Promise<{
    assignmentId: string;
    competitionId: string;
    remainingActiveJudges: number;
    resultRefreshWarning?: string;
  }> {
    if (!adminIdToken || typeof adminIdToken !== 'string') {
      throw new Error('Unauthorized: Admin ID token is required to revoke judge assignments.');
    }
    if (typeof assignmentId !== 'string' || !assignmentId.trim()) {
      throw new Error('Validation Error: A valid judge assignment ID is required.');
    }

    const adminUser = await AuthService.assertAdmin(adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Unavailable: Cannot revoke judge assignments.');

    const { data: assignRow } = await admin
      .from('judge_assignments')
      .select('*')
      .eq('id', assignmentId)
      .maybeSingle();

    if (!assignRow) throw new Error('Not Found: Judge assignment does not exist.');
    const competitionId = String(assignRow.competition_id || '').trim();
    if (!competitionId) {
      throw new Error('Validation Error: Judge assignment is missing its competition reference.');
    }
    if (assignRow.revoked === true || assignRow.status === 'REVOKED') {
      throw new Error('Conflict Error: This judge assignment has already been removed.');
    }

    const [{ data: compRow }, { data: resRow }, { data: markRow }, { data: compAssignments }] =
      await Promise.all([
        admin.from('competitions').select('id').eq('id', competitionId).maybeSingle(),
        admin.from('results').select('result_status').eq('id', `res-${competitionId}`).maybeSingle(),
        admin.from('mark_entries').select('*').eq('id', `me-${assignmentId}`).maybeSingle(),
        admin.from('judge_assignments').select('*').eq('competition_id', competitionId),
      ]);

    if (!compRow) throw new Error('Not Found: The assigned competition no longer exists.');

    const resultStatus = String(resRow?.result_status || '').toUpperCase();
    if (resultStatus === 'PUBLISHED' || resultStatus === 'READY_TO_PUBLISH') {
      throw new Error(
        'Conflict Error: This competition has entered result publication. Judge assignments can no longer be changed.'
      );
    }

    if (
      String(assignRow.status || '').toUpperCase() === 'SUBMITTED' ||
      this.isMarkRecordSubmitted(markRow)
    ) {
      throw new Error(
        'Conflict Error: This judge has already submitted a final scorecard. Submitted marks are immutable and this assignment cannot be removed.'
      );
    }

    const nowMs = Date.now();
    const revokedAt = new Date(nowMs).toISOString();
    const remainingAssignments = (compAssignments || []).filter(
      (row) => row.id !== assignmentId && isJudgeAssignmentActive(this.toAssignmentStatusShape(row), nowMs)
    );
    if (remainingAssignments.length === 0) {
      throw new Error('Conflict Error: At least one active judge must remain assigned to this competition.');
    }

    const assignedJudgeNames = this.collectAssignedJudgeNames(
      compAssignments || [],
      new Set([assignmentId])
    );

    await Promise.all([
      admin
        .from('judge_assignments')
        .update({
          revoked: true,
          status: 'REVOKED',
          revoked_at: revokedAt,
          revoked_by: adminUser.uid,
          updated_at: revokedAt,
        })
        .eq('id', assignmentId),
      admin
        .from('competitions')
        .update({
          assigned_judges: assignedJudgeNames as NonNullable<Json>,
          updated_at: revokedAt,
        })
        .eq('id', competitionId),
    ]);

    let resultRefreshWarning: string | undefined;
    try {
      await this.updateResultForCompetition(admin, competitionId);
    } catch (error: unknown) {
      resultRefreshWarning =
        error instanceof Error
          ? error.message
          : 'The assignment was revoked, but result readiness could not be refreshed.';
    }

    return {
      assignmentId,
      competitionId,
      remainingActiveJudges: remainingAssignments.length,
      ...(resultRefreshWarning ? { resultRefreshWarning } : {}),
    };
  }

  static async revokeAllExpiredAssignments(
    adminIdToken: string,
    _scopeOverride?: unknown,
    options?: { competitionId?: string }
  ): Promise<{
    revokedCount: number;
    revokedIds: string[];
    affectedCompetitions: string[];
    skippedCount: number;
    skippedCompetitions: Array<{
      competitionId: string;
      competitionName: string;
      reason: string;
      expiredCount: number;
    }>;
    resultRefreshWarnings: Array<{ competitionId: string; warning: string }>;
  }> {
    if (!adminIdToken || typeof adminIdToken !== 'string') {
      throw new Error('Unauthorized: Admin ID token is required to revoke expired judge assignments.');
    }

    const adminUser = await AuthService.assertAdmin(adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Unavailable: Cannot revoke expired judge assignments.');

    const targetCompetitionId = options?.competitionId?.trim() || '';
    const { data: assignmentRows } = targetCompetitionId
      ? await admin.from('judge_assignments').select('*').eq('competition_id', targetCompetitionId)
      : await admin.from('judge_assignments').select('*');

    const nowMs = Date.now();
    const revokedAt = new Date(nowMs).toISOString();
    const candidatesByCompetition = new Map<string, { competitionName: string; rows: JudgeAssignRow[] }>();

    for (const row of assignmentRows || []) {
      if (!isJudgeAssignmentExpired(this.toAssignmentStatusShape(row), nowMs)) continue;
      const compId = String(row.competition_id || '').trim();
      if (!compId) continue;
      const existing = candidatesByCompetition.get(compId) || {
        competitionName: String(row.competition_name || compId),
        rows: [],
      };
      existing.rows.push(row);
      candidatesByCompetition.set(compId, existing);
    }

    const revokedIds: string[] = [];
    const affectedCompetitions: string[] = [];
    const skippedCompetitions: Array<{
      competitionId: string;
      competitionName: string;
      reason: string;
      expiredCount: number;
    }> = [];
    const resultRefreshWarnings: Array<{ competitionId: string; warning: string }> = [];

    for (const [compId, group] of candidatesByCompetition.entries()) {
      const [{ data: compRow }, { data: resRow }, { data: compAssignRows }] = await Promise.all([
        admin.from('competitions').select('id').eq('id', compId).maybeSingle(),
        admin.from('results').select('result_status').eq('id', `res-${compId}`).maybeSingle(),
        admin.from('judge_assignments').select('*').eq('competition_id', compId),
      ]);

      const candidateRows = (compAssignRows || []).filter(
        (r) =>
          String(r.status || '').toUpperCase() !== 'SUBMITTED' &&
          isJudgeAssignmentExpired(this.toAssignmentStatusShape(r), nowMs)
      );
      if (candidateRows.length === 0) continue;

      if (!compRow) {
        skippedCompetitions.push({
          competitionId: compId,
          competitionName: group.competitionName,
          reason: 'Competition no longer exists (use Inspect Orphan Records to clean up).',
          expiredCount: candidateRows.length,
        });
        continue;
      }

      const resultStatus = String(resRow?.result_status || '').toUpperCase();
      if (resultStatus === 'PUBLISHED' || resultStatus === 'READY_TO_PUBLISH') {
        skippedCompetitions.push({
          competitionId: compId,
          competitionName: group.competitionName,
          reason: 'Result publication has already started for this competition.',
          expiredCount: candidateRows.length,
        });
        continue;
      }

      const { data: markRows } = await admin
        .from('mark_entries')
        .select('*')
        .in('id', candidateRows.map((r) => `me-${r.id}`));
      const markById = new Map((markRows || []).map((m) => [m.id, m]));

      const revocableRows = candidateRows.filter(
        (r) => !this.isMarkRecordSubmitted(markById.get(`me-${r.id}`))
      );
      if (revocableRows.length === 0) continue;

      const revocableIds = new Set(revocableRows.map((r) => r.id));
      const remainingValid = (compAssignRows || []).filter(
        (r) => !revocableIds.has(r.id) && isJudgeAssignmentActive(this.toAssignmentStatusShape(r), nowMs)
      );

      if (remainingValid.length === 0) {
        skippedCompetitions.push({
          competitionId: compId,
          competitionName: group.competitionName,
          reason: 'No active or submitted judge would remain; assign a replacement judge first.',
          expiredCount: revocableRows.length,
        });
        continue;
      }

      const compRevokedIds = revocableRows.map((r) => r.id);
      const assignedJudgeNames = this.collectAssignedJudgeNames(compAssignRows || [], revocableIds);

      await Promise.all([
        admin
          .from('judge_assignments')
          .update({
            revoked: true,
            status: 'REVOKED',
            revoked_at: revokedAt,
            revoked_by: adminUser.uid,
            revoke_reason: 'BULK_EXPIRED_CLEANUP',
            updated_at: revokedAt,
          })
          .in('id', compRevokedIds),
        admin
          .from('competitions')
          .update({ assigned_judges: assignedJudgeNames as NonNullable<Json>, updated_at: revokedAt })
          .eq('id', compId),
      ]);

      revokedIds.push(...compRevokedIds);
      affectedCompetitions.push(compId);

      try {
        await this.updateResultForCompetition(admin, compId);
      } catch (error: unknown) {
        resultRefreshWarnings.push({
          competitionId: compId,
          warning:
            error instanceof Error
              ? error.message
              : 'Expired links were revoked, but result readiness could not be refreshed.',
        });
      }
    }

    return {
      revokedCount: revokedIds.length,
      revokedIds,
      affectedCompetitions,
      skippedCount: skippedCompetitions.reduce((sum, item) => sum + item.expiredCount, 0),
      skippedCompetitions,
      resultRefreshWarnings,
    };
  }
}
