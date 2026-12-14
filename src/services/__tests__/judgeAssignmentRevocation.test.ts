import { beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const tables = new Map<string, Row[]>();
  const writes: string[] = [];

  const getRows = (table: string): Row[] => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table)!;
  };

  const makeBuilder = (table: string) => {
    const filters: Array<{ op: 'eq' | 'in'; col: string; val: unknown }> = [];
    let pendingOp: 'select' | 'insert' | 'upsert' | 'update' = 'select';
    let payload: Row | Row[] | null = null;
    const pk = 'id';

    const matches = (row: Row) =>
      filters.every((f) => {
        if (f.op === 'eq') return row[f.col] === f.val;
        if (f.op === 'in') return Array.isArray(f.val) && f.val.includes(row[f.col]);
        return true;
      });

    const execute = () => {
      const rows = getRows(table);
      if (pendingOp === 'insert' && payload) {
        const items = Array.isArray(payload) ? payload : [payload];
        for (const item of items) {
          rows.push(structuredClone(item));
          writes.push(`${table}:${String(item[pk] || '')}`);
        }
        return { data: null, error: null };
      }
      if (pendingOp === 'upsert' && payload) {
        const items = Array.isArray(payload) ? payload : [payload];
        for (const item of items) {
          const idx = rows.findIndex((r) => r[pk] === item[pk]);
          if (idx >= 0) rows[idx] = { ...rows[idx], ...structuredClone(item) };
          else rows.push(structuredClone(item));
          writes.push(`${table}:${String(item[pk] || '')}`);
        }
        return { data: null, error: null };
      }
      if (pendingOp === 'update' && payload && !Array.isArray(payload)) {
        for (const r of rows) {
          if (matches(r)) {
            Object.assign(r, structuredClone(payload));
            writes.push(`${table}:${String(r[pk] || '')}`);
          }
        }
        return { data: null, error: null };
      }
      return { data: rows.filter(matches).map((r) => structuredClone(r)), error: null };
    };

    const builder = {
      select: () => builder,
      eq: (col: string, val: unknown) => {
        filters.push({ op: 'eq', col, val });
        return builder;
      },
      in: (col: string, val: unknown[]) => {
        filters.push({ op: 'in', col, val });
        return builder;
      },
      insert: (p: Row | Row[]) => {
        pendingOp = 'insert';
        payload = p;
        return builder;
      },
      upsert: (p: Row | Row[]) => {
        pendingOp = 'upsert';
        payload = p;
        return builder;
      },
      update: (p: Row) => {
        pendingOp = 'update';
        payload = p;
        return builder;
      },
      maybeSingle: async () => {
        const res = execute();
        return { data: res.data?.[0] ?? null, error: null };
      },
      then: (resolve: (v: ReturnType<typeof execute>) => void) =>
        Promise.resolve(execute()).then(resolve),
    };
    return builder;
  };

  const admin = { from: (t: string) => makeBuilder(t) };
  return { tables, getRows, writes, admin, assertAdmin: vi.fn() };
});

vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: () => harness.admin }));
vi.mock('@/services/authService', () => ({ AuthService: { assertAdmin: harness.assertAdmin } }));

import { JudgeService } from '@/services/judgeService';

const competitionId = 'cmp-revoke-test';
const wrongAssignmentId = 'asgn-wrong';
const validAssignmentId = 'asgn-valid';

function seedScenario(options?: {
  wrongStatus?: string;
  resultStatus?: string;
  includeValidAssignment?: boolean;
  validScore?: number;
}) {
  harness.tables.clear();
  harness.writes.length = 0;

  harness.getRows('competitions').push({
    id: competitionId,
    code: 'CMP-REV',
    name: 'English Speech',
    category_name: 'Senior',
    type: 'SOLO',
    criteria: [{ id: 'overall', name: 'Overall', maxMarks: 100 }],
    assigned_judges: options?.includeValidAssignment === false ? ['Wrong Judge'] : ['Wrong Judge', 'Valid Judge'],
  });

  harness.getRows('results').push({
    id: 'res-' + competitionId,
    competition_id: competitionId,
    competition_code: 'CMP-REV',
    competition_name: 'English Speech',
    category_name: 'Senior',
    type: 'SOLO',
    marks_status: 'PARTIAL',
    result_status: options?.resultStatus || 'AWAITING_MARKS',
    ranks: [],
  });

  harness.getRows('judge_assignments').push({
    id: wrongAssignmentId,
    competition_id: competitionId,
    competition_code: 'CMP-REV',
    competition_name: 'English Speech',
    judge_name: 'Wrong Judge',
    judge_phone: '+91 90000 00001',
    revoked: false,
    status: options?.wrongStatus || 'IN_PROGRESS',
  });

  if (options?.includeValidAssignment !== false) {
    harness.getRows('judge_assignments').push({
      id: validAssignmentId,
      competition_id: competitionId,
      competition_code: 'CMP-REV',
      competition_name: 'English Speech',
      judge_name: 'Valid Judge',
      judge_phone: '+91 90000 00002',
      revoked: false,
      status: 'SUBMITTED',
    });
    harness.getRows('mark_entries').push({
      id: 'me-' + validAssignmentId,
      assignment_id: validAssignmentId,
      competition_id: competitionId,
      status: 'SUBMITTED',
      is_final: true,
      scores: { 'reg-1': options?.validScore ?? 91 },
    });
  }

  harness.getRows('mark_entries').push({
    id: 'me-' + wrongAssignmentId,
    assignment_id: wrongAssignmentId,
    competition_id: competitionId,
    status: 'DRAFT',
    is_final: false,
    scores: { 'reg-1': 5 },
  });

  harness.getRows('registrations').push({
    id: 'reg-1',
    competition_id: competitionId,
    status: 'APPROVED',
    participant_id: 'part-1',
    participant_name: 'Student One',
    team_id: 'team-1',
    team_code: 'T1',
    team_name: 'Team One',
    chest_number: '101',
    group_members: [],
    group_member_ids: [],
    group_member_snapshots: [],
    group_leader_id: null,
    group_size: null,
  });

  harness.getRows('green_room_assignments').push({
    id: competitionId + '_reg-1',
    competition_id: competitionId,
    registration_id: 'reg-1',
    code_letter: 'A',
    code_index: 0,
    status: 'CHECKED_IN',
    participant_id: 'part-1',
    participant_name: 'Student One',
    participant_name_snapshot: 'Student One',
    team_id: 'team-1',
    team_code: 'T1',
    team_name: 'Team One',
    chest_number: '101',
    group_members: [],
    group_member_ids: [],
    group_member_snapshots: [],
    group_leader_id: null,
    group_size: null,
  });
}

describe('Judge assignment revocation and result refresh', () => {
  beforeEach(() => {
    harness.assertAdmin.mockReset().mockResolvedValue({
      uid: 'verified-admin-1',
      role: 'ADMIN',
    });
    seedScenario();
  });

  it('revokes a mistaken assignment and recalculates the result using only the remaining submitted judge', async () => {
    const response = await JudgeService.revokeAssignment(wrongAssignmentId, 'admin-token');

    expect(response).toMatchObject({
      assignmentId: wrongAssignmentId,
      competitionId,
      remainingActiveJudges: 1,
    });
    expect(harness.getRows('judge_assignments').find((r) => r.id === wrongAssignmentId)).toMatchObject({
      revoked: true,
      status: 'REVOKED',
      revoked_by: 'verified-admin-1',
    });
    expect(harness.getRows('competitions').find((c) => c.id === competitionId)?.assigned_judges).toEqual(['Valid Judge']);

    expect(harness.getRows('mark_entries').find((m) => m.id === 'me-' + wrongAssignmentId)?.status).toBe('DRAFT');
    const result = harness.getRows('results').find((r) => r.id === 'res-' + competitionId) || {};
    expect(result.result_status).toBe('READY_FOR_REVIEW');
    expect(result.marks_status).toBe('COMPLETE');
    expect((result.ranks as Array<{ score: number }>)[0]?.score).toBe(91);
  });

  it('does not remove the last active judge from a competition', async () => {
    seedScenario({ includeValidAssignment: false });

    await expect(JudgeService.revokeAssignment(wrongAssignmentId, 'admin-token')).rejects.toThrow(
      /At least one active judge must remain/
    );

    expect(harness.getRows('judge_assignments').find((r) => r.id === wrongAssignmentId)).toMatchObject({
      revoked: false,
      status: 'IN_PROGRESS',
    });
    expect(harness.writes).toEqual([]);
  });

  it('protects a judge assignment that has submitted a final scorecard', async () => {
    seedScenario({ wrongStatus: 'SUBMITTED' });
    const wrongMark = harness.getRows('mark_entries').find((m) => m.id === 'me-' + wrongAssignmentId)!;
    wrongMark.status = 'SUBMITTED';
    wrongMark.is_final = true;
    wrongMark.scores = { 'reg-1': 80 };

    await expect(JudgeService.revokeAssignment(wrongAssignmentId, 'admin-token')).rejects.toThrow(
      /Submitted marks are immutable/
    );

    expect(harness.getRows('judge_assignments').find((r) => r.id === wrongAssignmentId)?.status).toBe('SUBMITTED');
    expect(harness.writes).toEqual([]);
  });

  it('blocks assignment changes after the result is ready to publish or published', async () => {
    seedScenario({ resultStatus: 'PUBLISHED' });

    await expect(JudgeService.revokeAssignment(wrongAssignmentId, 'admin-token')).rejects.toThrow(
      /entered result publication/
    );

    expect(harness.getRows('judge_assignments').find((r) => r.id === wrongAssignmentId)?.status).toBe('IN_PROGRESS');
    expect(harness.writes).toEqual([]);
  });

  it('requires a verified administrator identity before revocation', async () => {
    harness.assertAdmin.mockRejectedValueOnce(new Error('Unauthorized: ADMIN access required.'));

    await expect(JudgeService.revokeAssignment(wrongAssignmentId, 'not-admin')).rejects.toThrow(/Unauthorized/);

    expect(harness.getRows('judge_assignments').find((r) => r.id === wrongAssignmentId)?.status).toBe('IN_PROGRESS');
    expect(harness.writes).toEqual([]);
  });

  it('does not treat an expired unsubmitted judge as an active remaining judge during single revocation', async () => {
    const valid = harness.getRows('judge_assignments').find((r) => r.id === validAssignmentId)!;
    valid.status = 'ACTIVE';
    valid.expires_at = new Date(Date.now() - 60_000).toISOString();
    const markIdx = harness.getRows('mark_entries').findIndex((m) => m.id === 'me-' + validAssignmentId);
    if (markIdx >= 0) harness.getRows('mark_entries').splice(markIdx, 1);

    await expect(JudgeService.revokeAssignment(wrongAssignmentId, 'admin-token')).rejects.toThrow(
      /At least one active judge must remain/
    );
  });

  it('auto-revokes expired unsubmitted links when issuing a replacement judge and preserves submitted ones', async () => {
    const expiredId = 'asgn-expired-old';
    const pastIso = new Date(Date.now() - 3600_000).toISOString();
    const wrong = harness.getRows('judge_assignments').find((r) => r.id === wrongAssignmentId)!;
    wrong.status = 'ACTIVE';
    wrong.expires_at = pastIso;

    const valid = harness.getRows('judge_assignments').find((r) => r.id === validAssignmentId)!;
    valid.judge_name = 'Submitted Judge Past Window';
    valid.status = 'SUBMITTED';
    valid.expires_at = pastIso;

    harness.getRows('judge_assignments').push({
      id: expiredId,
      competition_id: 'other-comp',
      judge_name: 'Other Comp Expired',
      judge_phone: '+91 90000 00003',
      revoked: false,
      status: 'ACTIVE',
      expires_at: pastIso,
    });

    const issued = await JudgeService.issueAssignment({
      judgeName: 'Replacement Judge',
      judgePhone: '+91 90000 00009',
      competitionId,
      competitionCode: 'CMP-REV',
      competitionName: 'English Speech',
      stageName: 'Main Stage',
      adminIdToken: 'admin-token',
    });

    expect(issued.autoRevokedExpiredCount).toBe(1);
    expect(issued.autoRevokedExpiredIds).toEqual([wrongAssignmentId]);
    expect(harness.getRows('judge_assignments').find((r) => r.id === wrongAssignmentId)).toMatchObject({
      revoked: true,
      status: 'REVOKED',
      revoke_reason: 'AUTO_EXPIRED_ON_REASSIGN',
    });
    expect(harness.getRows('judge_assignments').find((r) => r.id === validAssignmentId)?.status).toBe('SUBMITTED');
    expect(harness.getRows('judge_assignments').find((r) => r.id === expiredId)?.status).toBe('ACTIVE');
    expect(harness.getRows('competitions').find((c) => c.id === competitionId)?.assigned_judges).toEqual([
      'Submitted Judge Past Window',
      'Replacement Judge',
    ]);
  });

  it('bulk-revokes expired unsubmitted links when another active/submitted judge exists and refreshes results', async () => {
    const pastIso = new Date(Date.now() - 3600_000).toISOString();
    const wrong = harness.getRows('judge_assignments').find((r) => r.id === wrongAssignmentId)!;
    wrong.status = 'ACTIVE';
    wrong.expires_at = pastIso;

    const valid = harness.getRows('judge_assignments').find((r) => r.id === validAssignmentId)!;
    valid.status = 'SUBMITTED';
    valid.expires_at = pastIso;

    const soloExpiredCompId = 'cmp-solo-expired';
    const soloExpiredAsgnId = 'asgn-solo-expired';
    harness.getRows('competitions').push({
      id: soloExpiredCompId,
      code: 'CMP-SOLO',
      name: 'Solo Expired Event',
      assigned_judges: ['Solo Expired Judge'],
    });
    harness.getRows('judge_assignments').push({
      id: soloExpiredAsgnId,
      competition_id: soloExpiredCompId,
      competition_name: 'Solo Expired Event',
      judge_name: 'Solo Expired Judge',
      judge_phone: '+91 90000 00005',
      revoked: false,
      status: 'ACTIVE',
      expires_at: pastIso,
    });

    const summary = await JudgeService.revokeAllExpiredAssignments('admin-token');

    expect(summary.revokedCount).toBe(1);
    expect(summary.revokedIds).toEqual([wrongAssignmentId]);
    expect(summary.affectedCompetitions).toEqual([competitionId]);
    expect(summary.skippedCount).toBe(1);
    expect(summary.skippedCompetitions[0]?.competitionId).toBe(soloExpiredCompId);

    expect(harness.getRows('judge_assignments').find((r) => r.id === wrongAssignmentId)).toMatchObject({
      revoked: true,
      status: 'REVOKED',
      revoke_reason: 'BULK_EXPIRED_CLEANUP',
    });
    expect(harness.getRows('judge_assignments').find((r) => r.id === validAssignmentId)?.status).toBe('SUBMITTED');
    expect(harness.getRows('judge_assignments').find((r) => r.id === soloExpiredAsgnId)?.status).toBe('ACTIVE');

    const result = harness.getRows('results').find((r) => r.id === 'res-' + competitionId) || {};
    expect(result.result_status).toBe('READY_FOR_REVIEW');
    expect(result.marks_status).toBe('COMPLETE');
  });
});
