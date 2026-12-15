import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/admin/participants/bulk-qr/route';
import { AuthService } from '@/services/authService';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

vi.mock('@/services/authService', () => ({
  AuthService: {
    assertAdmin: vi.fn(),
  },
}));

vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdmin: vi.fn(),
}));

describe('POST /api/admin/participants/bulk-qr', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.QR_SIGNING_SECRET = '0123456789abcdef0123456789abcdef';
  });

  it('rejects unauthenticated requests with 401', async () => {
    const req = new NextRequest('http://localhost/api/admin/participants/bulk-qr', {
      method: 'POST',
      body: JSON.stringify({ participantIds: ['p1'] }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it('signs QR credentials for valid participants and skips missing chest numbers safely', async () => {
    vi.mocked(AuthService.assertAdmin).mockResolvedValue({ uid: 'admin-1' } as never);

    vi.mocked(getSupabaseAdmin).mockReturnValue({
      from: (table: string) => {
        if (table === 'participants') {
          return {
            select: () => ({
              in: async () => ({
                data: [
                  { id: 'p1', name: 'Amina', bib: '#1001' },
                  { id: 'p2', name: 'Nabeel', bib: '' },
                ],
                error: null,
              }),
            }),
          };
        }
        return {
          select: async () => ({
            data: [
              { id: 'reg-1', participant_id: 'p1', competition_id: 'c1', type: 'SOLO', status: 'APPROVED' },
            ],
            error: null,
          }),
        };
      },
    } as never);

    const req = new NextRequest('http://localhost/api/admin/participants/bulk-qr', {
      method: 'POST',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ participantIds: ['p1', 'p2'] }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.credentials.p1.compactPayload).toBeTruthy();
    expect(body.credentials.p1.registeredCompetitionsCount).toBe(1);
    expect(body.credentials.p2).toBeUndefined();
    expect(body.skippedMissingBib).toEqual([{ id: 'p2', name: 'Nabeel' }]);
  });
});
