import { beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const tables = new Map<string, Row[]>();
  let updateCallCount = 0;

  const getRows = (table: string): Row[] => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table)!;
  };

  const makeBuilder = (table: string) => {
    const filters: Array<{ op: 'eq' | 'in'; col: string; val: unknown }> = [];
    let pendingOp: 'select' | 'update' | 'upsert' = 'select';
    let payload: Row | Row[] | null = null;
    let conflictCol = table === 'settings' ? 'key' : 'id';

    const matches = (row: Row) =>
      filters.every((f) => {
        if (f.op === 'eq') return row[f.col] === f.val;
        if (f.op === 'in') return Array.isArray(f.val) && f.val.includes(row[f.col]);
        return true;
      });

    const execute = () => {
      const rows = getRows(table);
      if (pendingOp === 'update' && payload && !Array.isArray(payload)) {
        updateCallCount += 1;
        for (const r of rows) {
          if (matches(r)) Object.assign(r, structuredClone(payload));
        }
        return { data: null, error: null };
      }
      if (pendingOp === 'upsert' && payload) {
        const list = Array.isArray(payload) ? payload : [payload];
        for (const item of list) {
          const idx = rows.findIndex((r) => r[conflictCol] === item[conflictCol]);
          if (idx >= 0) rows[idx] = { ...rows[idx], ...structuredClone(item) };
          else rows.push(structuredClone(item));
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
      update: (p: Row) => {
        pendingOp = 'update';
        payload = p;
        return builder;
      },
      upsert: (p: Row | Row[], opts?: { onConflict?: string }) => {
        pendingOp = 'upsert';
        payload = p;
        if (opts?.onConflict) conflictCol = opts.onConflict;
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
  const assertAdmin = vi.fn(async () => ({
    uid: 'admin-1',
    role: 'ADMIN',
    festivalId: 'primary',
    festivalSlug: 'primary',
  }));

  return {
    tables,
    getRows,
    admin,
    assertAdmin,
    resetUpdateCount: () => {
      updateCallCount = 0;
    },
    getUpdateCount: () => updateCallCount,
  };
});

vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: () => harness.admin }));
vi.mock('@/services/authService', () => ({ AuthService: { assertAdmin: harness.assertAdmin } }));

import { CompetitionLimitService } from '@/services/competitionLimitService';

describe('CompetitionLimitService.applyBulkPerTeamLimit', () => {
  beforeEach(() => {
    harness.tables.clear();
    harness.resetUpdateCount();
    harness.assertAdmin.mockClear();

    harness.getRows('competitions').push(
      { id: 'cmp-1', type: 'SOLO', max_entries_per_team: 1 },
      { id: 'cmp-2', type: 'SOLO', max_entries_per_team: 4 },
      { id: 'cmp-3', type: 'GROUP', max_entries_per_team: 1 }
    );
    harness.getRows('settings').push({
      key: 'publicTheme',
      is_public: true,
      value: { festivalName: 'Fest Primary' },
    });
  });

  it('applies per-team limit to all competitions and saves default', async () => {
    const result = await CompetitionLimitService.applyBulkPerTeamLimit('tok', {
      maxEntriesPerTeam: 3,
      targetType: 'ALL',
    });

    expect(result).toEqual({
      success: true,
      updatedCount: 3,
      maxEntriesPerTeam: 3,
      targetType: 'ALL',
      defaultUpdated: true,
    });
    expect(harness.getRows('competitions').find((c) => c.id === 'cmp-1')?.max_entries_per_team).toBe(3);
    expect(harness.getRows('competitions').find((c) => c.id === 'cmp-2')?.max_entries_per_team).toBe(3);
    expect(harness.getRows('competitions').find((c) => c.id === 'cmp-3')?.max_entries_per_team).toBe(3);
    const themeVal = harness.getRows('settings').find((s) => s.key === 'publicTheme')?.value as Record<string, unknown>;
    expect(themeVal?.defaultMaxEntriesPerTeam).toBe(3);
  });

  it('supports SOLO-only or GROUP-only updates without touching other formats or festival default', async () => {
    const result = await CompetitionLimitService.applyBulkPerTeamLimit('tok', {
      maxEntriesPerTeam: 2,
      targetType: 'SOLO',
    });

    expect(result).toEqual({
      success: true,
      updatedCount: 2,
      maxEntriesPerTeam: 2,
      targetType: 'SOLO',
      defaultUpdated: false,
    });
    expect(harness.getRows('competitions').find((c) => c.id === 'cmp-1')?.max_entries_per_team).toBe(2);
    expect(harness.getRows('competitions').find((c) => c.id === 'cmp-2')?.max_entries_per_team).toBe(2);
    expect(harness.getRows('competitions').find((c) => c.id === 'cmp-3')?.max_entries_per_team).toBe(1);
    const themeVal = harness.getRows('settings').find((s) => s.key === 'publicTheme')?.value as Record<string, unknown>;
    expect(themeVal?.defaultMaxEntriesPerTeam).toBeUndefined();
  });

  it('updates large competition lists cleanly', async () => {
    for (let i = 4; i <= 460; i += 1) {
      harness.getRows('competitions').push({
        id: `cmp-${i}`,
        type: 'SOLO',
        max_entries_per_team: 1,
      });
    }

    const result = await CompetitionLimitService.applyBulkPerTeamLimit('tok', {
      maxEntriesPerTeam: 2,
      targetType: 'ALL',
    });

    expect(result.updatedCount).toBe(460);
    expect(harness.getUpdateCount()).toBe(1);
    expect(harness.getRows('competitions').find((c) => c.id === 'cmp-460')?.max_entries_per_team).toBe(2);
  });

  it('rejects invalid limit numbers or unknown target scopes', async () => {
    await expect(
      CompetitionLimitService.applyBulkPerTeamLimit('tok', { maxEntriesPerTeam: 0 })
    ).rejects.toThrow(/Validation Error/i);

    await expect(
      CompetitionLimitService.applyBulkPerTeamLimit('tok', { maxEntriesPerTeam: 2, targetType: 'TEAM' })
    ).rejects.toThrow(/Validation Error/i);
  });
});
