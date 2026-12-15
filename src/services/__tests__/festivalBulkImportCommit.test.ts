import { describe, expect, it, vi } from 'vitest';
import { FestivalSetupExportService } from '@/services/festivalSetupExportService';
import { FestivalBulkImportService } from '@/services/festivalBulkImportService';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdmin: vi.fn(),
}));

describe('FestivalBulkImportService commit flow', () => {
  it('commits a sample Excel workbook cleanly into Supabase tables', async () => {
    const upsertedTables: Record<string, unknown[]> = {};
    const insertedAudits: unknown[] = [];

    const mockFrom = vi.fn((table: string) => {
      const chain: Record<string, unknown> = {
        select: vi.fn().mockReturnValue({
          data: [],
          error: null,
          in: vi.fn().mockResolvedValue({ data: [], error: null }),
        }),
        upsert: vi.fn((rows: unknown[]) => {
          upsertedTables[table] = rows;
          return Promise.resolve({ error: null });
        }),
        insert: vi.fn((row: unknown) => {
          if (table === 'audit_logs') insertedAudits.push(row);
          return Promise.resolve({ error: null });
        }),
      };
      return chain;
    });

    vi.mocked(getSupabaseAdmin).mockReturnValue({
      from: mockFrom,
    } as unknown as ReturnType<typeof getSupabaseAdmin>);

    const workbook = FestivalSetupExportService.buildSampleTemplateWorkbook();
    const buffer = await FestivalSetupExportService.workbookToBuffer(workbook);

    const preview = await FestivalBulkImportService.previewWorkbookImport(buffer);
    expect(preview.canCommit).toBe(true);
    expect(preview.summary.categories.toCreate).toBeGreaterThan(0);

    const committed = await FestivalBulkImportService.commitWorkbookImport({
      buffer,
      actor: { uid: 'super-1', email: 'chief@example.com' },
    });

    expect(committed.committed).toBe(true);
    expect(upsertedTables.categories?.length).toBe(preview.summary.categories.toCreate);
    expect(upsertedTables.teams?.length).toBe(preview.summary.teams.toCreate);
    expect(upsertedTables.team_private?.length).toBe(preview.summary.teams.toCreate);
    expect(upsertedTables.competitions?.length).toBe(preview.summary.competitions.toCreate);
    expect(upsertedTables.participants?.length).toBe(preview.summary.participants.toCreate);
    expect(insertedAudits).toHaveLength(1);
  });
});
