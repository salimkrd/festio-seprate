import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPosterPreset } from '@/domain/poster';

const harness = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const tables = new Map<string, Row[]>();
  const writes: string[] = [];

  const getRows = (table: string): Row[] => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table)!;
  };

  const pkMap: Record<string, string> = {
    results: 'id',
    result_posters: 'result_id',
    result_poster_drafts: 'result_id',
    poster_templates: 'id',
    points_ledger: 'id',
  };

  const makeBuilder = (table: string) => {
    const filters: Array<{ col: string; val: unknown }> = [];
    let pendingOp: 'select' | 'upsert' | 'delete' = 'select';
    let payload: Row | Row[] | null = null;
    const pk = pkMap[table] || 'id';

    const matches = (row: Row) => filters.every((f) => row[f.col] === f.val);

    const execute = () => {
      const rows = getRows(table);
      if (pendingOp === 'upsert' && payload) {
        const list = Array.isArray(payload) ? payload : [payload];
        for (const item of list) {
          const idx = rows.findIndex((r) => r[pk] === item[pk]);
          if (idx >= 0) rows[idx] = { ...rows[idx], ...structuredClone(item) };
          else rows.push(structuredClone(item));
          writes.push(`${table}/${String(item[pk])}`);
        }
        return { data: null, error: null };
      }
      if (pendingOp === 'delete') {
        const kept = rows.filter((r) => !matches(r));
        if (kept.length !== rows.length) {
          writes.push(`${table}:delete`);
        }
        tables.set(table, kept);
        return { data: null, error: null };
      }
      return { data: rows.filter(matches).map((r) => structuredClone(r)), error: null };
    };

    const builder = {
      select: () => builder,
      order: () => builder,
      eq: (col: string, val: unknown) => {
        filters.push({ col, val });
        return builder;
      },
      upsert: (p: Row | Row[]) => {
        pendingOp = 'upsert';
        payload = p;
        return builder;
      },
      delete: () => {
        pendingOp = 'delete';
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
  return {
    tables,
    getRows,
    writes,
    admin,
    available: true,
    assertAdmin: vi.fn(),
  };
});

vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: () => (harness.available ? harness.admin : null) }));
vi.mock('@/services/authService', () => ({ AuthService: { assertAdmin: harness.assertAdmin } }));

import { PosterService } from '@/services/posterService';

describe('Poster persistence and publication boundaries', () => {
  const released = createPosterPreset('laureate');
  const draft = createPosterPreset('editorial');
  const officialResult = {
    id: 'result-1',
    result_status: 'PUBLISHED',
    competition_id: 'event-1',
    poster_released: false,
    ranks: [{ candidateName: 'Winner', rank: 1, officialPoints: 11, score: 95 }],
  };

  beforeEach(() => {
    harness.available = true;
    harness.tables.clear();
    harness.writes.length = 0;
    harness.assertAdmin.mockReset().mockImplementation(async (token: string) => {
      if (token !== 'admin-token') throw new Error('Unauthorized: Operation requires ADMIN role.');
      return { uid: 'verified-admin', role: 'ADMIN' };
    });
    harness.getRows('results').push(structuredClone(officialResult));
    harness.getRows('points_ledger').push({ id: 'result-1_winner', points: 11, status: 'COMMITTED' });
  });

  it('requires verified admin authorization for all drafts and template operations', async () => {
    await expect(PosterService.saveResult('manager-token', 'result-1', { config: draft })).rejects.toThrow('ADMIN');
    await expect(PosterService.listAdmin('')).rejects.toThrow('ADMIN');
    await expect(PosterService.listTemplates('')).rejects.toThrow('ADMIN');
    await expect(PosterService.saveTemplate('manager-token', { id: 'template-1', name: 'Mine', config: draft })).rejects.toThrow('ADMIN');
    await expect(PosterService.deleteTemplate('manager-token', 'template-1')).rejects.toThrow('ADMIN');
    expect(harness.writes).toEqual([]);
  });

  it('saves a private draft without making it publicly readable', async () => {
    const saved = await PosterService.saveResult('admin-token', 'result-1', { config: draft });
    expect(saved.posterDraftConfig?.colorPreset).toBe('monochrome');
    expect(saved.posterReleased).toBe(false);
    expect(await PosterService.listReleased()).toEqual([]);
    expect((await PosterService.listAdmin('admin-token'))[0].posterDraftConfig?.colorPreset).toBe('monochrome');
  });

  it('keeps the released snapshot unchanged while another draft is edited', async () => {
    await PosterService.saveResult('admin-token', 'result-1', { config: released, release: true });
    await PosterService.saveResult('admin-token', 'result-1', { config: draft });
    const publicPosters = await PosterService.listReleased();
    expect(publicPosters).toHaveLength(1);
    expect(publicPosters[0].config.colorPreset).toBe('royal');
    expect(publicPosters[0]).not.toHaveProperty('posterDraftConfig');
    const adminPosters = await PosterService.listAdmin('admin-token');
    expect(adminPosters[0].posterDraftConfig?.colorPreset).toBe('monochrome');
    expect(adminPosters[0].posterPublishedConfig?.colorPreset).toBe('royal');
    expect(harness.getRows('results').find((r) => r.id === 'result-1')).toEqual(officialResult);
    expect(harness.writes.every((w) => w.startsWith('result_poster'))).toBe(true);
  });

  it('rejects releasing unpublished or missing official results without writing anything', async () => {
    harness.getRows('results')[0].result_status = 'READY_TO_PUBLISH';
    await expect(PosterService.saveResult('admin-token', 'result-1', { config: released, release: true })).rejects.toThrow('officially published');
    await expect(PosterService.saveResult('admin-token', 'not-saved', { config: released, release: true })).rejects.toThrow('not found');
    expect(harness.writes).toEqual([]);
  });

  it('removes a withdrawn poster from the public endpoint and retains its draft', async () => {
    await PosterService.saveResult('admin-token', 'result-1', { config: released, release: true });
    await PosterService.saveResult('admin-token', 'result-1', { config: draft, release: false });
    expect(await PosterService.listReleased()).toEqual([]);
    expect((await PosterService.listAdmin('admin-token'))[0].posterDraftConfig?.colorPreset).toBe('monochrome');
    expect(harness.getRows('result_posters').find((p) => p.result_id === 'result-1')?.released).toBe(false);
  });

  it('hides a released poster when its authoritative result is later revised', async () => {
    await PosterService.saveResult('admin-token', 'result-1', { config: released, release: true });
    harness.getRows('results')[0].result_status = 'REVISION_REQUIRED';
    expect(await PosterService.listReleased()).toEqual([]);
    expect((await PosterService.listAdmin('admin-token'))[0].posterReleased).toBe(false);
  });

  it('preserves legacy releases on draft save, and a withdrawal cannot restore the legacy poster', async () => {
    harness.getRows('results')[0] = {
      ...officialResult,
      poster_released: true,
      poster_config: released,
    };
    expect((await PosterService.listReleased())[0].config.colorPreset).toBe('royal');
    await PosterService.saveResult('admin-token', 'result-1', { config: draft });
    expect((await PosterService.listReleased())[0].config.colorPreset).toBe('royal');
    await PosterService.saveResult('admin-token', 'result-1', { config: draft, release: false });
    expect(await PosterService.listReleased()).toEqual([]);
  });

  it('persists, reloads and deletes reusable templates without publishing them', async () => {
    const templates = await PosterService.saveTemplate('admin-token', {
      id: 'template-1',
      name: '  Festival winners  ',
      config: draft,
    });
    expect(templates[0]).toMatchObject({ id: 'template-1', name: 'Festival winners', config: { colorPreset: 'monochrome' } });
    expect(await PosterService.listTemplates('admin-token')).toEqual(templates);
    expect(await PosterService.listReleased()).toEqual([]);
    expect(await PosterService.deleteTemplate('admin-token', 'template-1')).toEqual([]);
  });

  it('releases one reusable template for all published results and keeps its public snapshot until updates are released', async () => {
    await PosterService.saveTemplate('admin-token', {
      id: 'global-template',
      name: 'Festival poster',
      config: draft,
    });
    expect(await PosterService.listReleasedTemplates()).toEqual([]);

    await PosterService.saveTemplate('admin-token', {
      id: 'global-template',
      name: 'Festival poster',
      config: released,
      released: true,
    });
    const firstRelease = await PosterService.listReleasedTemplates();
    expect(firstRelease).toHaveLength(1);
    expect(firstRelease[0]).toMatchObject({
      id: 'global-template',
      name: 'Festival poster',
      released: true,
      config: { colorPreset: 'royal' },
    });

    await PosterService.saveTemplate('admin-token', {
      id: 'global-template',
      name: 'Festival poster',
      config: draft,
    });
    expect((await PosterService.listReleasedTemplates())[0].config.colorPreset).toBe('royal');
    expect((await PosterService.listTemplates('admin-token'))[0].config.colorPreset).toBe('monochrome');

    await PosterService.saveTemplate('admin-token', {
      id: 'global-template',
      name: 'Festival poster',
      config: draft,
      released: true,
    });
    expect((await PosterService.listReleasedTemplates())[0].config.colorPreset).toBe('monochrome');

    await PosterService.saveTemplate('admin-token', {
      id: 'global-template',
      name: 'Festival poster',
      config: draft,
      released: false,
    });
    expect(await PosterService.listReleasedTemplates()).toEqual([]);
  });

  it('rejects invalid config and identifiers and fails closed if storage is unavailable', async () => {
    await expect(PosterService.saveResult('admin-token', '../result-1', { config: draft })).rejects.toThrow('identifier');
    await expect(
      PosterService.saveResult('admin-token', 'result-1', {
        config: { ...draft, backgroundImage: 'https://untrusted.test/image.png' },
      })
    ).rejects.toThrow('Invalid background');
    await expect(PosterService.saveResult('admin-token', 'result-1', { config: draft, release: 'true' })).rejects.toThrow('true or false');
    await expect(PosterService.saveTemplate('admin-token', { id: 'template-1', name: ' ', config: draft })).rejects.toThrow('name');
    expect(harness.writes).toEqual([]);
    harness.available = false;
    await expect(PosterService.saveResult('admin-token', 'result-1', { config: draft })).rejects.toThrow('unavailable');
    await expect(PosterService.listReleased()).rejects.toThrow('unavailable');
  });
});
