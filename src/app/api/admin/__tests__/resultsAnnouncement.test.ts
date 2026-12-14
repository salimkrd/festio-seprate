import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as resultActionHandler } from '../results/[id]/route';
import { POST as bulkPublishHandler } from '../results/publish/route';
import { AuthService } from '@/services/authService';
import { PointsLedgerService } from '@/services/pointsLedgerService';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

vi.mock('@/services/authService', () => ({
  AuthService: {
    assertAdmin: vi.fn(),
  },
}));

vi.mock('@/services/pointsLedgerService', () => ({
  PointsLedgerService: {
    publishResultPoints: vi.fn(),
    publishResultsPoints: vi.fn(),
    reverseResultPoints: vi.fn(),
  },
}));

vi.mock('@/services/judgeService', () => ({
  JudgeService: {
    refreshResultForCompetition: vi.fn(),
  },
}));

vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdmin: vi.fn(),
}));

function buildMockSupabase(resultRow: Record<string, unknown> | null) {
  const update = vi.fn().mockImplementation((payload: Record<string, unknown>) => ({
    eq: vi.fn().mockResolvedValue({ data: payload, error: null }),
  }));

  const maybeSingle = vi.fn().mockResolvedValue({ data: resultRow, error: null });
  const selectIn = vi.fn().mockResolvedValue({ data: resultRow ? [resultRow] : [], error: null });
  const selectEq = vi.fn().mockReturnValue({ maybeSingle });
  const select = vi.fn().mockReturnValue({ eq: selectEq, in: selectIn });

  const admin = {
    from: vi.fn().mockReturnValue({
      select,
      update,
    }),
  };

  return { admin, update };
}

describe('Admin Results Announcement Tracking API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(AuthService.assertAdmin).mockResolvedValue({
      uid: 'admin-1',
      email: 'admin@test.com',
      role: 'ADMIN',
      festivalId: 'primary',
      festivalSlug: 'primary',
    });
  });

  it('rejects unauthenticated ANNOUNCE requests with 401', async () => {
    const req = new NextRequest('http://localhost/api/admin/results/res-1', {
      method: 'POST',
      body: JSON.stringify({ action: 'ANNOUNCE' }),
    });
    const res = await resultActionHandler(req, { params: Promise.resolve({ id: 'res-1' }) });
    expect(res.status).toBe(401);
  });

  it('rejects ANNOUNCE when result is still READY_FOR_REVIEW', async () => {
    const { admin, update } = buildMockSupabase({
      id: 'res-1',
      result_status: 'READY_FOR_REVIEW',
      competition_id: 'cmp-1',
      type: 'SOLO',
      ranks: [],
    });
    vi.mocked(getSupabaseAdmin).mockReturnValue(admin as unknown as ReturnType<typeof getSupabaseAdmin>);

    const req = new NextRequest('http://localhost/api/admin/results/res-1', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'ANNOUNCE' }),
    });
    const res = await resultActionHandler(req, { params: Promise.resolve({ id: 'res-1' }) });
    expect(res.status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });

  it('marks READY_TO_PUBLISH and PUBLISHED results as announced with timestamp and actor', async () => {
    for (const status of ['READY_TO_PUBLISH', 'PUBLISHED'] as const) {
      const { admin, update } = buildMockSupabase({
        id: 'res-1',
        result_status: status,
        competition_id: 'cmp-1',
        type: 'SOLO',
        ranks: [],
      });
      vi.mocked(getSupabaseAdmin).mockReturnValue(admin as unknown as ReturnType<typeof getSupabaseAdmin>);

      const req = new NextRequest('http://localhost/api/admin/results/res-1', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ANNOUNCE' }),
      });
      const res = await resultActionHandler(req, { params: Promise.resolve({ id: 'res-1' }) });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.announced).toBe(true);
      expect(body.announcedBy).toBe('admin-1');
      expect(typeof body.announcedAt).toBe('string');
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({
          announced: true,
          announced_by: 'admin-1',
          announced_at: body.announcedAt,
        })
      );
    }
  });

  it('clears announcement fields on UNANNOUNCE', async () => {
    const { admin, update } = buildMockSupabase({
      id: 'res-1',
      result_status: 'PUBLISHED',
      announced: true,
      competition_id: 'cmp-1',
      type: 'SOLO',
      ranks: [],
    });
    vi.mocked(getSupabaseAdmin).mockReturnValue(admin as unknown as ReturnType<typeof getSupabaseAdmin>);

    const req = new NextRequest('http://localhost/api/admin/results/res-1', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'UNANNOUNCE' }),
    });
    const res = await resultActionHandler(req, { params: Promise.resolve({ id: 'res-1' }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ success: true, announced: false, announcedAt: null, announcedBy: null });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        announced: false,
        announced_at: null,
        announced_by: null,
      })
    );
  });

  it('forwards markAnnounced flag during single PUBLISH and bulk publish', async () => {
    const { admin } = buildMockSupabase({
      id: 'res-1',
      result_status: 'READY_TO_PUBLISH',
      competition_id: 'cmp-1',
      competition_code: 'C1',
      competition_name: 'Speech',
      type: 'SOLO',
      ranks: [{ registrationId: 'r1', rank: 1, grade: 'A', score: 90 }],
    });
    vi.mocked(getSupabaseAdmin).mockReturnValue(admin as unknown as ReturnType<typeof getSupabaseAdmin>);
    vi.mocked(PointsLedgerService.publishResultPoints).mockResolvedValue({ success: true, entriesCommitted: 1 });
    vi.mocked(PointsLedgerService.publishResultsPoints).mockResolvedValue({
      success: true,
      resultsPublished: 1,
      entriesCommitted: 1,
    });

    const singleReq = new NextRequest('http://localhost/api/admin/results/res-1', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'PUBLISH', markAnnounced: true }),
    });
    const singleRes = await resultActionHandler(singleReq, { params: Promise.resolve({ id: 'res-1' }) });
    expect(singleRes.status).toBe(200);
    expect(PointsLedgerService.publishResultPoints).toHaveBeenCalledWith(
      expect.objectContaining({ resultId: 'res-1', markAnnounced: true })
    );

    const bulkReq = new NextRequest('http://localhost/api/admin/results/publish', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ resultIds: ['res-1'], markAnnounced: true }),
    });
    const bulkRes = await bulkPublishHandler(bulkReq);
    expect(bulkRes.status).toBe(200);
    expect(PointsLedgerService.publishResultsPoints).toHaveBeenCalledWith(
      expect.objectContaining({ markAnnounced: true })
    );
  });
});
