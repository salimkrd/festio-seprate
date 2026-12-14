import { describe, it, expect, beforeAll, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as judgeLoginHandler } from '@/app/api/judge/login/route';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { hashSecret } from '@/domain/judgeAuth';

vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdmin: vi.fn(),
}));

describe('POST /api/judge/login Endpoint Verification', () => {
  beforeAll(async () => {
    const salt = 'randomsalt123456';
    const secretHash = await hashSecret('jury9999', salt);
    const now = new Date();
    const future = new Date(now.getTime() + 48 * 3600 * 1000).toISOString();
    const past = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();

    const assignments: Array<Record<string, unknown>> = [
      {
        id: 'asgn-test-valid',
        judge_name: 'Prof. Test Juror',
        judge_phone: '+91 98470 11111',
        competition_id: 'cmp-1',
        competition_code: 'CMP-01',
        competition_name: 'Extempore Speech (English)',
        category_name: 'Senior',
        type: 'SOLO',
        stage_name: 'Main Auditorium',
        access_code: 'JRY-TEST1',
        secret_hash: secretHash,
        salt,
        issued_at: now.toISOString(),
        expires_at: future,
        revoked: false,
        status: 'ACTIVE',
      },
      {
        id: 'asgn-test-revoked',
        judge_name: 'Revoked Juror',
        judge_phone: '+91 98470 22222',
        competition_id: 'cmp-1',
        access_code: 'JRY-REVOKED',
        secret_hash: secretHash,
        salt,
        issued_at: now.toISOString(),
        expires_at: future,
        revoked: true,
        status: 'REVOKED',
      },
      {
        id: 'asgn-test-expired',
        judge_name: 'Expired Juror',
        judge_phone: '+91 98470 33333',
        competition_id: 'cmp-1',
        access_code: 'JRY-EXPIRED',
        secret_hash: secretHash,
        salt,
        issued_at: past,
        expires_at: past,
        revoked: false,
        status: 'EXPIRED',
      },
      {
        id: 'asgn-test-ll4x',
        judge_name: 'Prof. Reporter Juror',
        judge_phone: '+91 98470 44444',
        competition_id: 'cmp-1',
        competition_code: 'CMP-01',
        competition_name: 'Extempore Speech (English)',
        category_name: 'Senior',
        type: 'SOLO',
        stage_name: 'Main Auditorium',
        access_code: 'JRY-LL4X',
        secret_hash: secretHash,
        salt,
        issued_at: now.toISOString(),
        expires_at: future,
        revoked: false,
        status: 'ACTIVE',
      },
    ];

    const tables: Record<string, Array<Record<string, unknown>>> = {
      judge_assignments: assignments,
      competitions: [{ id: 'cmp-1', code: 'CMP-01', name: 'Extempore Speech (English)', criteria: [] }],
      green_room_assignments: [],
      registrations: [],
    };

    const makeBuilder = (tableName: string) => {
      let rows = [...(tables[tableName] || [])];
      const builder = {
        select: () => builder,
        eq: (col: string, val: unknown) => {
          rows = rows.filter((r) => r[col] === val);
          return builder;
        },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (resolve: (val: { data: Array<Record<string, unknown>>; error: null }) => void) =>
          Promise.resolve({ data: rows, error: null }).then(resolve),
      };
      return builder;
    };

    vi.mocked(getSupabaseAdmin).mockReturnValue({
      from: (table: string) => makeBuilder(table),
    } as unknown as ReturnType<typeof getSupabaseAdmin>);
  });

  it('1. Returns 400 Bad Request when access code is missing or empty', async () => {
    const req = new NextRequest('http://localhost:3000/api/judge/login', {
      method: 'POST',
      body: JSON.stringify({ accessCode: '' }),
    });
    const res = await judgeLoginHandler(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/provide your assigned juror access code/i);
  });

  it('2. Returns 404 Not Found when access code is non-existent', async () => {
    const req = new NextRequest('http://localhost:3000/api/judge/login', {
      method: 'POST',
      body: JSON.stringify({ accessCode: 'JRY-NONEXISTENT' }),
    });
    const res = await judgeLoginHandler(req);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/invalid access code/i);
  });

  it('3. Rejects with 401 when juror PIN/secret is missing for credentials-configured assignment, and authenticates with valid PIN', async () => {
    const reqWithoutPin = new NextRequest('http://localhost:3000/api/judge/login', {
      method: 'POST',
      body: JSON.stringify({
        accessCode: 'JRY-TEST1',
        competitionId: 'cmp-1',
      }),
    });
    const resWithoutPin = await judgeLoginHandler(reqWithoutPin);
    expect(resWithoutPin.status).toBe(401);
    const bodyWithoutPin = await resWithoutPin.json();
    expect(bodyWithoutPin.error).toMatch(/juror pin or secret is required/i);

    const req = new NextRequest('http://localhost:3000/api/judge/login', {
      method: 'POST',
      body: JSON.stringify({
        accessCode: 'JRY-TEST1',
        competitionId: 'cmp-1',
        secret: 'jury9999',
      }),
    });
    const res = await judgeLoginHandler(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.assignment.id).toBe('asgn-test-valid');
    expect(body.assignment.judgeName).toBe('Prof. Test Juror');
    expect(body.assignment.competitionId).toBe('cmp-1');
    expect(body.assignment.secretHash).toBeUndefined();
    expect(body.assignment.salt).toBeUndefined();
  });

  it('4. Rejects with 403 Forbidden when assignment belongs to a different competition', async () => {
    const req = new NextRequest('http://localhost:3000/api/judge/login', {
      method: 'POST',
      body: JSON.stringify({
        accessCode: 'JRY-TEST1',
        competitionId: 'cmp-99-other',
      }),
    });
    const res = await judgeLoginHandler(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toMatch(/valid for a different stage competition/i);
  });

  it('5. Successfully verifies when correct secret PIN is provided', async () => {
    const req = new NextRequest('http://localhost:3000/api/judge/login', {
      method: 'POST',
      body: JSON.stringify({
        accessCode: 'JRY-TEST1',
        competitionId: 'cmp-1',
        secret: 'jury9999',
      }),
    });
    const res = await judgeLoginHandler(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  it('6. Rejects with 401 Unauthorized when incorrect secret PIN is provided', async () => {
    const req = new NextRequest('http://localhost:3000/api/judge/login', {
      method: 'POST',
      body: JSON.stringify({
        accessCode: 'JRY-TEST1',
        competitionId: 'cmp-1',
        secret: 'wrong-pin-1234',
      }),
    });
    const res = await judgeLoginHandler(req);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toMatch(/invalid juror secret/i);
  });

  it('7. Rejects with 403 Forbidden when assignment has been revoked', async () => {
    const req = new NextRequest('http://localhost:3000/api/judge/login', {
      method: 'POST',
      body: JSON.stringify({
        accessCode: 'JRY-REVOKED',
      }),
    });
    const res = await judgeLoginHandler(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toMatch(/revoked by the administrator/i);
  });

  it('8. Rejects with 403 Forbidden when assignment has expired', async () => {
    const req = new NextRequest('http://localhost:3000/api/judge/login', {
      method: 'POST',
      body: JSON.stringify({
        accessCode: 'JRY-EXPIRED',
      }),
    });
    const res = await judgeLoginHandler(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toMatch(/expired/i);
  });

  it('9. User-reported access code JRY-LL4X successfully authenticates', async () => {
    const req = new NextRequest('http://localhost:3000/api/judge/login', {
      method: 'POST',
      body: JSON.stringify({
        accessCode: 'JRY-LL4X',
        competitionId: 'cmp-1',
        secret: 'jury9999',
      }),
    });
    const res = await judgeLoginHandler(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.assignment.accessCode).toBe('JRY-LL4X');
    expect(body.assignment.competitionId).toBe('cmp-1');
  });
});
