import { beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const tables = new Map<string, Row[]>();
  const counters = new Map<string, number>();

  const getRows = (table: string): Row[] => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table)!;
  };

  const makeBuilder = (table: string) => {
    const filters: Array<{ op: 'eq' | 'in'; col: string; val: unknown }> = [];
    let pendingOp: 'select' | 'insert' | 'upsert' | 'update' = 'select';
    let payload: Row | Row[] | null = null;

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
        rows.push(...items.map((i) => structuredClone(i)));
        return { data: null, error: null };
      }
      if (pendingOp === 'upsert' && payload) {
        const items = Array.isArray(payload) ? payload : [payload];
        for (const item of items) {
          const idx = rows.findIndex((r) => r.id === item.id);
          if (idx >= 0) rows[idx] = { ...rows[idx], ...structuredClone(item) };
          else rows.push(structuredClone(item));
        }
        return { data: null, error: null };
      }
      if (pendingOp === 'update' && payload && !Array.isArray(payload)) {
        for (const r of rows) {
          if (matches(r)) Object.assign(r, structuredClone(payload));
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
      limit: () => builder,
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

  const admin = {
    from: (t: string) => makeBuilder(t),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'allocate_system_counter') {
        const key = String(args.p_counter_id || 'registrationCode');
        const next = (counters.get(key) || 8820) + Number(args.p_increment || 1);
        counters.set(key, next);
        return { data: next, error: null };
      }
      return { data: null, error: { message: 'Unknown RPC' } };
    },
  };

  const assertAdmin = vi.fn(async () => ({ uid: 'admin-1', role: 'ADMIN' }));
  const assertTeamManager = vi.fn(async (_idToken: string, teamId: string) => ({
    uid: `manager-${teamId}`,
    role: 'TEAM_MANAGER',
    teamId,
  }));

  return { tables, counters, getRows, admin, assertAdmin, assertTeamManager };
});

vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: () => harness.admin }));
vi.mock('@/services/authService', () => ({
  AuthService: {
    assertAdmin: harness.assertAdmin,
    assertTeamManager: harness.assertTeamManager,
  },
}));

import { RegistrationService } from '@/services/registrationService';

function seedSixTeamsScenario() {
  harness.tables.clear();
  harness.counters.clear();
  harness.counters.set('registrationCode', 8820);

  harness.getRows('settings').push({
    key: 'publicTheme',
    is_public: true,
    value: { registrationLocked: false },
  });
  harness.getRows('categories').push({
    id: 'cat-senior',
    name: 'Senior',
    status: 'ACTIVE',
  });
  harness.getRows('competitions').push(
    {
      id: 'cmp-solo',
      code: 'CMP-01',
      name: 'Extempore Speech',
      category_id: 'cat-senior',
      category_name: 'Senior',
      type: 'SOLO',
      max_entries_per_team: 2,
      status: 'SCHEDULED',
    },
    {
      id: 'cmp-group',
      code: 'CMP-02',
      name: 'Group Song',
      category_id: 'cat-senior',
      category_name: 'Senior',
      type: 'GROUP',
      group_size: 2,
      max_entries_per_team: 2,
      status: 'SCHEDULED',
    }
  );

  for (let teamIndex = 1; teamIndex <= 6; teamIndex += 1) {
    const teamId = `team-${teamIndex}`;
    harness.getRows('teams').push({
      id: teamId,
      code: `T${teamIndex}`,
      name: `Team ${teamIndex}`,
      status: 'ACTIVE',
    });

    for (let pIndex = 1; pIndex <= 6; pIndex += 1) {
      const pid = `${teamId}-p${pIndex}`;
      harness.getRows('participants').push({
        id: pid,
        name: `Team ${teamIndex} Student ${pIndex}`,
        team_id: teamId,
        team_code: `T${teamIndex}`,
        team_name: `Team ${teamIndex}`,
        category_id: 'cat-senior',
        category_name: 'Senior',
        bib: `${teamIndex}0${pIndex}`,
        registered_event_ids: [],
      });
    }
  }
}

describe('RegistrationService per-team maxEntriesPerTeam enforcement', () => {
  beforeEach(() => {
    seedSixTeamsScenario();
    harness.assertAdmin.mockClear();
    harness.assertTeamManager.mockClear();
  });

  it('allows all 6 teams to register 2 SOLO participants each (12 total) and rejects the 3rd from any team', async () => {
    for (let teamIndex = 1; teamIndex <= 6; teamIndex += 1) {
      const teamId = `team-${teamIndex}`;
      const created = await RegistrationService.createManyForTeam('tok', teamId, {
        competitionId: 'cmp-solo',
        participantIds: [`${teamId}-p1`, `${teamId}-p2`],
      });
      expect(created).toHaveLength(2);
    }

    const soloRegs = harness.getRows('registrations').filter((r) => r.competition_id === 'cmp-solo');
    expect(soloRegs).toHaveLength(12);

    await expect(
      RegistrationService.createManyForTeam('tok', 'team-1', {
        competitionId: 'cmp-solo',
        participantIds: ['team-1-p3'],
      })
    ).rejects.toThrow(/register up to 2 entries/i);

    await expect(
      RegistrationService.createManyForTeam('tok', 'team-6', {
        competitionId: 'cmp-solo',
        participantIds: ['team-6-p3'],
      })
    ).rejects.toThrow(/register up to 2 entries/i);
  });

  it('allows all 6 teams to register 2 GROUP entries each (12 total) and rejects the 3rd group from any team', async () => {
    for (let teamIndex = 1; teamIndex <= 6; teamIndex += 1) {
      const teamId = `team-${teamIndex}`;
      const group1 = await RegistrationService.createManyForTeam('tok', teamId, {
        competitionId: 'cmp-group',
        groupLeaderIds: [`${teamId}-p1`],
        groupMemberIds: [`${teamId}-p2`],
      });
      const group2 = await RegistrationService.createManyForTeam('tok', teamId, {
        competitionId: 'cmp-group',
        groupLeaderIds: [`${teamId}-p3`],
        groupMemberIds: [`${teamId}-p4`],
      });
      expect(group1).toHaveLength(1);
      expect(group2).toHaveLength(1);
    }

    const groupRegs = harness.getRows('registrations').filter((r) => r.competition_id === 'cmp-group');
    expect(groupRegs).toHaveLength(12);

    await expect(
      RegistrationService.createManyForTeam('tok', 'team-3', {
        competitionId: 'cmp-group',
        groupLeaderIds: ['team-3-p5'],
        groupMemberIds: ['team-3-p6'],
      })
    ).rejects.toThrow(/register up to 2 entries/i);
  });

  it('frees a team slot when rejected and blocks re-approving once that team hits its per-team limit again', async () => {
    const firstBatch = await RegistrationService.createManyForTeam('tok', 'team-1', {
      competitionId: 'cmp-solo',
      participantIds: ['team-1-p1', 'team-1-p2'],
    });
    const rejectedId = firstBatch[0].id;

    await RegistrationService.updateRegistrationStatus('admin-tok', rejectedId, 'REJECTED');

    const replacement = await RegistrationService.createManyForTeam('tok', 'team-1', {
      competitionId: 'cmp-solo',
      participantIds: ['team-1-p3'],
    });
    expect(replacement).toHaveLength(1);

    const team2Batch = await RegistrationService.createManyForTeam('tok', 'team-2', {
      competitionId: 'cmp-solo',
      participantIds: ['team-2-p1', 'team-2-p2'],
    });
    expect(team2Batch).toHaveLength(2);

    await expect(
      RegistrationService.updateRegistrationStatus('admin-tok', rejectedId, 'APPROVED')
    ).rejects.toThrow(/register up to 2 entries/i);
  });
});
