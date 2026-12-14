import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import nextConfig from '../../next.config';
import {
  UNIFIED_LOGIN_ROUTE,
  buildUnifiedLoginUrl,
  buildFestivalLoginUrl,
  resolveFestivalLoginUrl,
} from '@/lib/authRoutes';
import { UnifiedAuthService } from '@/services/unifiedAuthService';
import { POST as staffLoginApi } from '@/app/api/auth/staff-login/route';
import { AuthService } from '@/services/authService';

const source = (relPath: string) => readFileSync(resolve(process.cwd(), relPath), 'utf8');

type Row = Record<string, unknown>;
const tables = new Map<string, Row[]>();
const mockAppMeta = new Map<string, Record<string, unknown>>();
let throwOnPrivateDoc = false;
let throwOnPublicTeamDoc = false;

function getRows(table: string): Row[] {
  if (!tables.has(table)) tables.set(table, []);
  return tables.get(table)!;
}

const mockAdmin = {
  auth: {
    getUser: vi.fn(async (token: string) => {
      if (!token || token === 'invalid-token' || token === 'expired-token') {
        return { data: { user: null }, error: { message: 'Invalid or expired session' } };
      }
      try {
        const decoded = JSON.parse(token) as { uid: string; email?: string; role?: string; teamId?: string };
        const existingMeta = mockAppMeta.get(decoded.uid) || {};
        return {
          data: {
            user: {
              id: decoded.uid,
              email: decoded.email || 'user@fest.org',
              app_metadata: {
                ...(decoded.role ? { role: decoded.role } : {}),
                ...(decoded.teamId ? { teamId: decoded.teamId } : {}),
                ...existingMeta,
              },
            },
          },
          error: null,
        };
      } catch {
        return { data: { user: null }, error: { message: 'Malformed JWT' } };
      }
    }),
    admin: {
      updateUserById: vi.fn(async (uid: string, opts: { app_metadata?: Record<string, unknown> }) => {
        mockAppMeta.set(uid, opts.app_metadata || {});
        return { data: { user: { id: uid } }, error: null };
      }),
    },
  },
  from: (table: string) => {
    const filters: Array<{ col: string; val: unknown }> = [];
    const builder = {
      select: () => builder,
      eq: (col: string, val: unknown) => {
        filters.push({ col, val });
        return builder;
      },
      maybeSingle: async () => {
        if (throwOnPrivateDoc && table === 'team_private') {
          return { data: null, error: { message: 'Simulated Postgres private manager lookup failure' } };
        }
        if (throwOnPublicTeamDoc && table === 'teams') {
          return { data: null, error: { message: 'Simulated Postgres public team lookup failure' } };
        }
        const matched = getRows(table).find((r) => filters.every((f) => r[f.col] === f.val));
        return { data: matched ?? null, error: null };
      },
    };
    return builder;
  },
};

vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdmin: () => mockAdmin,
}));

describe('Unified Staff Login System', () => {
  beforeEach(() => {
    tables.clear();
    mockAppMeta.clear();
    throwOnPrivateDoc = false;
    throwOnPublicTeamDoc = false;
    vi.clearAllMocks();
    getRows('festival_config').push({ id: 'primary', status: 'ACTIVE' });
  });

  describe('1. Successful Role-Based Authentication & Redirection', () => {
    it('authenticates SUPER_ADMIN and routes to /super-admin', async () => {
      const uid = 'super-1';
      getRows('users').push({ id: uid, email: 'chief@fest.org', role: 'SUPER_ADMIN', status: 'ACTIVE', disabled: false });
      mockAppMeta.set(uid, { role: 'SUPER_ADMIN' });

      const res = await UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid, role: 'SUPER_ADMIN' }));
      expect(res).toMatchObject({ status: 'SUCCESS', role: 'SUPER_ADMIN', redirectUrl: '/super-admin' });
    });

    it('authenticates ADMIN and routes to /admin', async () => {
      const uid = 'admin-1';
      getRows('users').push({ id: uid, email: 'admin@fest.org', role: 'ADMIN', status: 'ACTIVE', disabled: false });
      mockAppMeta.set(uid, { role: 'ADMIN' });

      const res = await UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid, role: 'ADMIN' }));
      expect(res).toMatchObject({ status: 'SUCCESS', role: 'ADMIN', redirectUrl: '/admin' });
    });

    it('authenticates GREEN_ROOM_STAFF and routes to /admin/green-room', async () => {
      const uid = 'gr-1';
      getRows('users').push({ id: uid, email: 'gr@fest.org', role: 'GREEN_ROOM_STAFF', status: 'ACTIVE', disabled: false });
      mockAppMeta.set(uid, { role: 'GREEN_ROOM_STAFF' });

      const res = await UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid, role: 'GREEN_ROOM_STAFF' }));
      expect(res).toMatchObject({ status: 'SUCCESS', role: 'GREEN_ROOM_STAFF', redirectUrl: '/admin/green-room' });
    });

    it('authenticates TEAM_MANAGER verifying BOTH public team and private team_private rows', async () => {
      const uid = 'mgr-1';
      getRows('users').push({
        id: uid,
        email: 'mgr@team1.org',
        role: 'TEAM_MANAGER',
        team_id: 'team-1',
        status: 'ACTIVE',
        disabled: false,
      });
      getRows('teams').push({ id: 'team-1', name: 'Red House', code: 'RED', status: 'ACTIVE' });
      getRows('team_private').push({
        team_id: 'team-1',
        manager_uid: uid,
        portal_access: true,
        manager_name: 'Alice',
        manager_email: 'mgr@team1.org',
      });
      mockAppMeta.set(uid, { role: 'TEAM_MANAGER', teamId: 'team-1' });

      const res = await UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid }));
      expect(res).toMatchObject({ status: 'SUCCESS', role: 'TEAM_MANAGER', redirectUrl: '/team' });
    });

    it('synchronizes app_metadata when JWT lacks authoritative role and requests refresh', async () => {
      const uid = 'admin-sync';
      getRows('users').push({ id: uid, email: 'admin@fest.org', role: 'ADMIN', status: 'ACTIVE', disabled: false });

      const res = await UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid }));
      expect(res.status).toBe('NEEDS_REFRESH');
      expect(mockAppMeta.get(uid)).toMatchObject({ role: 'ADMIN' });
    });
  });

  describe('2. Unauthorized Access & Security Boundary Checks', () => {
    it('strictly forbids JUDGE accounts from authenticating through staff login', async () => {
      const uid = 'judge-1';
      getRows('users').push({ id: uid, role: 'JUDGE', status: 'ACTIVE', disabled: false });
      await expect(UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid }))).rejects.toThrow(
        /Judges must sign in using their Juror/i
      );
    });

    it('strictly rejects PUBLIC and PARTICIPANT roles', async () => {
      getRows('users').push({ id: 'pub-1', role: 'PUBLIC', status: 'ACTIVE', disabled: false });
      await expect(UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid: 'pub-1' }))).rejects.toThrow(
        /does not possess staff/i
      );
    });

    it('rejects disabled accounts', async () => {
      getRows('users').push({ id: 'dis-1', role: 'ADMIN', status: 'ACTIVE', disabled: true });
      await expect(UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid: 'dis-1' }))).rejects.toThrow(/disabled/i);
    });

    it('rejects inactive or pending accounts', async () => {
      getRows('users').push({ id: 'pend-1', role: 'TEAM_MANAGER', status: 'PENDING', disabled: false });
      await expect(UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid: 'pend-1' }))).rejects.toThrow(
        /pending activation/i
      );
    });

    it('rejects accounts with missing authoritative user profile', async () => {
      await expect(UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid: 'missing-1' }))).rejects.toThrow(
        /Authoritative user profile not found/i
      );
    });

    it('rejects TEAM_MANAGER accounts with missing team assignment', async () => {
      const uid = 'mgr-noteam';
      getRows('users').push({ id: uid, role: 'TEAM_MANAGER', status: 'ACTIVE', disabled: false });
      mockAppMeta.set(uid, { role: 'TEAM_MANAGER' });
      await expect(UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid }))).rejects.toThrow(
        /missing mandatory team assignment/i
      );
    });

    it('fails closed when token verification fails or token is empty', async () => {
      await expect(UnifiedAuthService.verifyStaffLogin('expired-token')).rejects.toThrow(/Invalid or expired/i);
      await expect(UnifiedAuthService.verifyStaffLogin('')).rejects.toThrow(/Missing/i);
    });
  });

  describe('3. Team Manager Dual-Table Security Gating', () => {
    const uid = 'mgr-gate';
    const setupMgr = () => {
      getRows('users').push({
        id: uid,
        role: 'TEAM_MANAGER',
        team_id: 'team-gate',
        status: 'ACTIVE',
        disabled: false,
      });
      mockAppMeta.set(uid, { role: 'TEAM_MANAGER', teamId: 'team-gate' });
    };

    it('fails closed when public team record does not exist', async () => {
      setupMgr();
      await expect(UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid }))).rejects.toThrow(
        /Assigned team contingent record not found/i
      );
    });

    it('fails closed when public team status is DISABLED or inactive', async () => {
      setupMgr();
      getRows('teams').push({ id: 'team-gate', status: 'DISABLED' });
      await expect(UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid }))).rejects.toThrow(
        /Team contingent is not currently active/i
      );
    });

    it('fails closed when private team_private row is missing or mismatched', async () => {
      setupMgr();
      getRows('teams').push({ id: 'team-gate', status: 'ACTIVE' });
      await expect(UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid }))).rejects.toThrow(
        /Authoritative team manager onboarding record not found/i
      );

      getRows('team_private').push({ team_id: 'team-gate', manager_uid: 'other-uid', portal_access: true });
      await expect(UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid }))).rejects.toThrow(
        /You are not the officially assigned manager/i
      );
    });

    it('fails closed when portal_access is false or DB lookup fails', async () => {
      setupMgr();
      getRows('teams').push({ id: 'team-gate', status: 'ACTIVE' });
      getRows('team_private').push({ team_id: 'team-gate', manager_uid: uid, portal_access: false });
      await expect(UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid }))).rejects.toThrow(
        /portal access has been disabled/i
      );

      throwOnPrivateDoc = true;
      await expect(UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid }))).rejects.toThrow(
        /Unable to verify private manager authorization/i
      );

      throwOnPrivateDoc = false;
      throwOnPublicTeamDoc = true;
      await expect(UnifiedAuthService.verifyStaffLogin(JSON.stringify({ uid }))).rejects.toThrow(
        /Unable to verify team status/i
      );
    });
  });

  describe('4. Staff Login API Endpoint (/api/auth/staff-login)', () => {
    it('returns 401 when Authorization header is missing', async () => {
      const req = new NextRequest('http://localhost:3000/api/auth/staff-login', { method: 'POST' });
      const res = await staffLoginApi(req);
      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toMatch(/Missing authentication token/i);
    });

    it('returns 200 with role and redirectUrl upon valid admin verification', async () => {
      const uid = 'api-admin-uid';
      getRows('users').push({ id: uid, email: 'admin@fest.org', role: 'ADMIN', status: 'ACTIVE', disabled: false });
      mockAppMeta.set(uid, { role: 'ADMIN' });

      const token = JSON.stringify({ uid, role: 'ADMIN' });
      const req = new NextRequest('http://localhost:3000/api/auth/staff-login', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const res = await staffLoginApi(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.role).toBe('ADMIN');
      expect(data.redirectUrl).toBe('/admin');
    });

    it('returns 403 when a non-staff user attempts to access staff login API', async () => {
      const uid = 'api-judge-uid';
      getRows('users').push({ id: uid, role: 'JUDGE', status: 'ACTIVE', disabled: false });
      mockAppMeta.set(uid, { role: 'JUDGE' });

      const token = JSON.stringify({ uid, role: 'JUDGE' });
      const req = new NextRequest('http://localhost:3000/api/auth/staff-login', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const res = await staffLoginApi(req);
      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toMatch(/Judges must sign in using their Juror Access Code/i);
    });
  });

  describe('5. Legacy Route Retirement & Single-Fest Login Redirections', () => {
    it('removes the retired /x/k9m2v7q4p8b1a5d6 route completely', () => {
      expect(existsSync(resolve(process.cwd(), 'src/app/x/k9m2v7q4p8b1a5d6/page.tsx'))).toBe(false);
      expect(existsSync(resolve(process.cwd(), 'src/app/x/k9m2v7q4p8b1a5d6/layout.tsx'))).toBe(false);
    });

    it('configures next.config.ts to redirect legacy staff login routes to /login', async () => {
      const redirects = await nextConfig.redirects?.();
      expect(redirects).toContainEqual({ source: '/admin/login', destination: UNIFIED_LOGIN_ROUTE, permanent: false });
      expect(redirects).toContainEqual({ source: '/team/login', destination: UNIFIED_LOGIN_ROUTE, permanent: false });
      expect(redirects).toContainEqual({ source: '/management', destination: UNIFIED_LOGIN_ROUTE, permanent: false });
    });

    it('login URL helpers preserve query parameters cleanly in Single-Fest mode', () => {
      expect(buildUnifiedLoginUrl({ email: 'manager@fest.org', onboarding: 'complete' })).toBe(
        `${UNIFIED_LOGIN_ROUTE}?email=manager%40fest.org&onboarding=complete`
      );
      expect(buildUnifiedLoginUrl({ error: 'disabled' })).toBe(`${UNIFIED_LOGIN_ROUTE}?error=disabled`);
      expect(buildUnifiedLoginUrl()).toBe(UNIFIED_LOGIN_ROUTE);
      expect(buildFestivalLoginUrl('primary', { onboarding: 'complete' })).toBe(
        `${UNIFIED_LOGIN_ROUTE}?onboarding=complete`
      );
      expect(resolveFestivalLoginUrl(undefined, { email: 'a@b.com' })).toBe(`${UNIFIED_LOGIN_ROUTE}?email=a%40b.com`);
    });

    it('verifies that retired page components invoke server redirect', () => {
      expect(source('src/app/admin/login/page.tsx')).toContain('redirect(');
      expect(source('src/app/team/login/page.tsx')).toContain('redirect(');
      expect(source('src/app/management/page.tsx')).toContain('redirect(');
    });

    it('confirms /login has noindex metadata and appears in robots.ts', () => {
      expect(source('src/app/login/page.tsx')).toContain('NOINDEX_ROBOTS');
      expect(source('src/app/robots.ts')).toContain("'/login'");
    });
  });

  describe('6. Design System & UI Architecture Compliance', () => {
    it('renders Email, Password with Show/Hide toggle, submit button, and no role buttons in FestivalThemedLoginPage', () => {
      const pageSource = source('src/components/auth/FestivalThemedLoginPage.tsx');
      expect(pageSource).toContain('id="fest-login-email"');
      expect(pageSource).toContain('id="fest-login-password"');
      expect(pageSource).toContain('showPassword');
      expect(pageSource).toContain('setShowPassword');
      expect(pageSource).toContain('Verifying...');
      expect(pageSource).toContain('role="alert"');
      expect(pageSource).not.toContain('Admin Login');
      expect(pageSource).not.toContain('Team Manager Login');
    });
  });

  describe('7. Regression & Cross-System Protection', () => {
    it('preserves dedicated Judge and Participant login architectures', () => {
      const judgePageSource = source('src/app/judge/login/page.tsx');
      expect(judgePageSource).toContain('Juror Access Code');
      expect(judgePageSource).toContain('/api/judge/login');
      const participantPageSource = source('src/app/participant/login/page.tsx');
      expect(participantPageSource).toContain('bib');
      expect(participantPageSource).toContain('/api/participant/login');
    });

    it('enforces AdminLayout & TeamLayout redirects via resolveFestivalLoginUrl', () => {
      expect(source('src/components/layout/AdminLayout.tsx')).toContain('resolveFestivalLoginUrl');
      expect(source('src/components/layout/TeamLayout.tsx')).toContain('resolveFestivalLoginUrl');
    });

    it('enforces team isolation via AuthService.assertTeamManager', async () => {
      const uid = 'manager-iso-1';
      getRows('users').push({ id: uid, role: 'TEAM_MANAGER', team_id: 'team-a', status: 'ACTIVE', disabled: false });
      mockAppMeta.set(uid, { role: 'TEAM_MANAGER', teamId: 'team-a' });
      const token = JSON.stringify({ uid, role: 'TEAM_MANAGER', teamId: 'team-a' });

      const verified = await AuthService.assertTeamManager(token, 'team-a');
      expect(verified.teamId).toBe('team-a');
      await expect(AuthService.assertTeamManager(token, 'team-b')).rejects.toThrow(/Cross-team access denied/i);
    });

    it('enforces privilege escalation prevention via AuthService.assertAdmin', async () => {
      const uid = 'manager-iso-2';
      getRows('users').push({ id: uid, role: 'TEAM_MANAGER', team_id: 'team-a', status: 'ACTIVE', disabled: false });
      mockAppMeta.set(uid, { role: 'TEAM_MANAGER', teamId: 'team-a' });
      const token = JSON.stringify({ uid, role: 'TEAM_MANAGER', teamId: 'team-a' });

      await expect(AuthService.assertAdmin(token)).rejects.toThrow(/Operation requires ADMIN role/i);
    });
  });
});
