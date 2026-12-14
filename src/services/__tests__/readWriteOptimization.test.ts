import { beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => {
  type RowData = Record<string, unknown>;
  const tables = new Map<string, RowData[]>();
  let updateCount = 0;
  let fullParticipantsScanCount = 0;

  const getRows = (table: string): RowData[] => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table)!;
  };

  const makeBuilder = (table: string) => {
    const filters: Array<{ op: 'eq' | 'in'; col: string; val: unknown }> = [];
    let selectedCols = '*';
    let maxLimit: number | undefined;
    let pendingOp: 'select' | 'update' | 'insert' | 'upsert' = 'select';
    let mutationPayload: RowData | RowData[] | null = null;
    let upsertConflictCol = 'id';

    const matches = (row: RowData) =>
      filters.every((f) => {
        if (f.op === 'eq') return row[f.col] === f.val;
        if (f.op === 'in') return Array.isArray(f.val) && f.val.includes(row[f.col]);
        return true;
      });

    const execute = () => {
      const tableRows = getRows(table);
      if (pendingOp === 'insert' && mutationPayload && !Array.isArray(mutationPayload)) {
        tableRows.push(structuredClone(mutationPayload));
        return { data: null, error: null };
      }
      if (pendingOp === 'upsert' && mutationPayload) {
        const items = Array.isArray(mutationPayload) ? mutationPayload : [mutationPayload];
        for (const item of items) {
          const idx = tableRows.findIndex((r) => r[upsertConflictCol] === item[upsertConflictCol]);
          if (idx >= 0) tableRows[idx] = { ...tableRows[idx], ...structuredClone(item) };
          else tableRows.push(structuredClone(item));
        }
        return { data: null, error: null };
      }
      if (pendingOp === 'update' && mutationPayload && !Array.isArray(mutationPayload)) {
        updateCount += 1;
        for (const row of tableRows) {
          if (matches(row)) Object.assign(row, structuredClone(mutationPayload));
        }
        return { data: null, error: null };
      }

      if (table === 'participants' && filters.length === 0 && selectedCols === 'category_id, bib') {
        fullParticipantsScanCount += 1;
      }

      let matched = tableRows.filter(matches).map((r) => structuredClone(r));
      if (typeof maxLimit === 'number') {
        matched = matched.slice(0, maxLimit);
      }
      return { data: matched, error: null };
    };

    const builder = {
      select: (cols = '*') => {
        selectedCols = cols;
        return builder;
      },
      eq: (col: string, val: unknown) => {
        filters.push({ op: 'eq', col, val });
        return builder;
      },
      in: (col: string, val: unknown[]) => {
        filters.push({ op: 'in', col, val });
        return builder;
      },
      limit: (n: number) => {
        maxLimit = n;
        return builder;
      },
      order: () => builder,
      insert: (payload: RowData) => {
        pendingOp = 'insert';
        mutationPayload = payload;
        return builder;
      },
      upsert: (payload: RowData | RowData[], opts?: { onConflict?: string }) => {
        pendingOp = 'upsert';
        mutationPayload = payload;
        upsertConflictCol = opts?.onConflict || 'id';
        return builder;
      },
      update: (payload: RowData) => {
        pendingOp = 'update';
        mutationPayload = payload;
        return builder;
      },
      maybeSingle: async () => {
        const res = execute();
        return { data: Array.isArray(res.data) ? res.data[0] ?? null : null, error: null };
      },
      then: (resolve: (val: ReturnType<typeof execute>) => void) =>
        Promise.resolve(execute()).then(resolve),
    };
    return builder;
  };

  const admin = {
    from: (table: string) => makeBuilder(table),
  };

  return {
    tables,
    admin,
    getRows,
    resetCounters: () => {
      updateCount = 0;
      fullParticipantsScanCount = 0;
    },
    getUpdateCount: () => updateCount,
    getFullParticipantsScanCount: () => fullParticipantsScanCount,
  };
});

vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdmin: () => harness.admin,
}));

vi.mock('@/services/authService', () => ({
  AuthService: {
    assertTeamManager: vi.fn(async () => ({
      uid: 'mgr-1',
      role: 'TEAM_MANAGER',
      teamId: 'team-1',
      festivalId: 'primary',
      festivalSlug: 'primary',
    })),
    assertAdmin: vi.fn(async () => ({
      uid: 'admin-1',
      role: 'ADMIN',
      festivalId: 'primary',
      festivalSlug: 'primary',
    })),
  },
}));

import { CompetitionScheduleService } from '@/services/competitionScheduleService';
import { ParticipantService } from '@/services/participantService';
import { PublicSnapshotService } from '@/services/publicSnapshotService';
import { ThemeService } from '@/services/themeService';
import { GET as getPublicSnapshotRoute } from '@/app/api/public/snapshot/route';
import { getKolkataDateInput } from '@/domain/scheduleStatus';

describe('Supabase Read & Write Cost Optimizations', () => {
  beforeEach(() => {
    harness.tables.clear();
    harness.resetCounters();
    ThemeService.invalidatePublishedThemeCache();
  });

  it('skips updates in activateDueSlots when today LIVE slots already match LIVE competition schedule_status', async () => {
    const now = new Date();
    const today = getKolkataDateInput(now);

    harness.getRows('competitions').push({
      id: 'comp-live',
      code: 'CMP-01',
      name: 'Elocution',
      schedule_status: 'LIVE',
    });
    harness.getRows('schedules').push({
      id: 'sched-live',
      competition_id: 'comp-live',
      date: today,
      start_time: '08:00',
      status: 'LIVE',
    });

    const res = await CompetitionScheduleService.activateDueSlots(now);
    expect(res.activatedSlots).toBe(0);
    expect(res.competitionsMarkedLive).toBe(0);
    expect(harness.getUpdateCount()).toBe(0);
  });

  it('still reconciles LIVE slot if parent competition schedule_status drifted back to SCHEDULED', async () => {
    const now = new Date();
    const today = getKolkataDateInput(now);

    harness.getRows('competitions').push({
      id: 'comp-drift',
      code: 'CMP-02',
      name: 'Essay',
      schedule_status: 'SCHEDULED',
    });
    harness.getRows('schedules').push({
      id: 'sched-drift',
      competition_id: 'comp-drift',
      date: today,
      start_time: '08:00',
      status: 'LIVE',
    });

    const res = await CompetitionScheduleService.activateDueSlots(now);
    expect(res.competitionsMarkedLive).toBe(1);
    expect(harness.getUpdateCount()).toBeGreaterThan(0);
    expect(harness.getRows('competitions').find((c) => c.id === 'comp-drift')?.schedule_status).toBe('LIVE');
  });

  it('avoids full participants scan when chest counter exists and checks bib collision cleanly', async () => {
    harness.getRows('teams').push({
      id: 'team-1',
      name: 'Aurora',
      code: 'AUR',
      status: 'ACTIVE',
      contestants_count: 5,
    });
    harness.getRows('categories').push({
      id: 'cat-sr',
      name: 'Senior',
      code: 'SR',
      status: 'ACTIVE',
      chest_number_start: 4001,
    });
    harness.getRows('system_counters').push({
      id: 'participantChest_cat-sr',
      value: 4005,
      category_id: 'cat-sr',
    });

    const created = await ParticipantService.createForTeam('token-1', 'team-1', {
      name: 'Amina',
      place: 'Kozhikode',
      email: '',
      phone: '',
      categoryId: 'cat-sr',
      categoryName: 'Senior',
      classGrade: '10',
      division: 'A',
      dob: '2008-05-10',
      photoUrl: '',
      registeredEventIds: [],
    });

    expect(created.bib).toBe('#4006');
    expect(harness.getFullParticipantsScanCount()).toBe(0);
    expect(harness.getRows('system_counters').find((c) => c.id === 'participantChest_cat-sr')?.value).toBe(4006);
  });

  it('builds sanitized public snapshot with CDN Cache-Control headers and zero manager PII', async () => {
    harness.getRows('settings').push({
      key: 'publicTheme',
      is_public: true,
      value: {
        festivalName: 'Fest One',
        primaryColor: '#112233',
      },
    });
    harness.getRows('teams').push({
      id: 'team-1',
      name: 'Aurora',
      code: 'AUR',
      manager_email: 'secret-manager@example.com',
      manager_phone: '+919999999999',
      status: 'ACTIVE',
    });
    harness.getRows('results').push({
      id: 'res-cmp-1',
      competition_id: 'cmp-1',
      competition_name: 'Solo Song',
      result_status: 'PUBLISHED',
      ranks: [],
    });

    const snapshot = await PublicSnapshotService.getSnapshot();
    expect(snapshot.teams).toHaveLength(1);
    expect(snapshot.teams[0].managerEmail).toBe('');
    expect(snapshot.teams[0].managerPhone).toBe('');
    expect(snapshot.results).toHaveLength(1);

    const res = await getPublicSnapshotRoute();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('s-maxage=30');
  });
});
