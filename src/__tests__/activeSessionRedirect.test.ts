import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getSupabaseAccessToken, signOutSupabase } from '@/lib/supabase/clientAuth';
import {
  clearJudgeSession,
  resolveActiveJudgeDestination,
  resolveActiveParticipantDestination,
  resolveActiveStaffDestination,
} from '@/lib/activeSessionRedirect';

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseBrowserClient: vi.fn(() => ({})),
}));

vi.mock('@/lib/supabase/clientAuth', () => ({
  getSupabaseAccessToken: vi.fn().mockResolvedValue(null),
  signOutSupabase: vi.fn().mockResolvedValue(undefined),
}));

describe('Active Session Redirect Helpers', () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSupabaseBrowserClient).mockReturnValue({} as ReturnType<typeof getSupabaseBrowserClient>);
    vi.mocked(getSupabaseAccessToken).mockResolvedValue(null);

    const sessionStore = new Map<string, string>();
    const localStore = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        sessionStorage: {
          getItem: (k: string) => sessionStore.get(k) ?? null,
          setItem: (k: string, v: string) => sessionStore.set(k, v),
          removeItem: (k: string) => sessionStore.delete(k),
        },
        localStorage: {
          getItem: (k: string) => localStore.get(k) ?? null,
          setItem: (k: string, v: string) => localStore.set(k, v),
          removeItem: (k: string) => localStore.delete(k),
        },
      },
    });
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: (globalThis.window as unknown as Window).localStorage,
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: originalWindow,
    });
  });

  it('returns null without fetching when no staff user is signed in', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const dest = await resolveActiveStaffDestination();
    expect(dest).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns portal redirectUrl for an active staff/admin/team session and syncs team storage', async () => {
    vi.mocked(getSupabaseAccessToken).mockResolvedValue('tok-1');

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        role: 'TEAM_MANAGER',
        redirectUrl: '/team',
        team: { id: 'team-1', name: 'Red House' },
      }),
    }) as unknown as typeof fetch;

    const dest = await resolveActiveStaffDestination();
    expect(dest).toBe('/team');
    expect(localStorage.getItem('fest_current_team_user_v2')).toContain('Red House');
  });

  it('signs out stale staff user and returns null when session timed out or expired (401)', async () => {
    vi.mocked(getSupabaseAccessToken).mockResolvedValue('expired-tok');
    localStorage.setItem('fest_current_team_user_v2', '{"id":"team-1"}');

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: 'Invalid or expired authentication session.' }),
    }) as unknown as typeof fetch;

    const dest = await resolveActiveStaffDestination();
    expect(dest).toBeNull();
    expect(signOutSupabase).toHaveBeenCalled();
    expect(localStorage.getItem('fest_current_team_user_v2')).toBeNull();
  });

  it('returns true for active participant session and false when expired/logged out', async () => {
    globalThis.fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200 })
      .mockResolvedValueOnce({ ok: false, status: 401 }) as unknown as typeof fetch;

    expect(await resolveActiveParticipantDestination()).toBe(true);
    expect(await resolveActiveParticipantDestination()).toBe(false);
  });

  it('validates active judge session and clears expired/revoked judge_session', async () => {
    window.sessionStorage.setItem(
      'judge_session',
      JSON.stringify({
        assignment: { id: 'asg-1', competitionId: 'cmp-1' },
        secret: 'sec-1',
      })
    );

    globalThis.fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200 })
      .mockResolvedValueOnce({ ok: false, status: 410 }) as unknown as typeof fetch;

    const valid = await resolveActiveJudgeDestination();
    expect(valid).toEqual({ assignmentId: 'asg-1', competitionId: 'cmp-1' });
    expect(window.sessionStorage.getItem('judge_session')).not.toBeNull();

    const expired = await resolveActiveJudgeDestination();
    expect(expired).toBeNull();
    expect(window.sessionStorage.getItem('judge_session')).toBeNull();

    clearJudgeSession();
    expect(await resolveActiveJudgeDestination()).toBeNull();
  });
});
