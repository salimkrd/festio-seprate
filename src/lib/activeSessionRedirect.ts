import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getSupabaseAccessToken, signOutSupabase } from '@/lib/supabase/clientAuth';

const TEAM_STORAGE_KEY = 'fest_current_team_user_v2';
const JUDGE_SESSION_KEY = 'judge_session';

function clearTeamStorage() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(TEAM_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function clearJudgeSession() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(JUDGE_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Checks whether a Supabase staff/admin/team/super-admin user currently holds a
 * valid, non-expired, non-revoked session and returns their portal destination URL.
 */
export async function resolveActiveStaffDestination(options?: {
  expectedFestivalSlug?: string;
  signOutOnInvalid?: boolean;
}): Promise<string | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return null;

  const accessToken = await getSupabaseAccessToken();
  if (!accessToken) return null;

  try {
    const verifyWithToken = async (token: string) =>
      fetch('/api/auth/staff-login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        cache: 'no-store',
        body: JSON.stringify({}),
      });

    let res = await verifyWithToken(accessToken);
    let data = await res.json().catch(() => ({}));

    if (res.ok && data.needsTokenRefresh) {
      const refreshedToken = await getSupabaseAccessToken(true);
      if (refreshedToken) {
        res = await verifyWithToken(refreshedToken);
        data = await res.json().catch(() => ({}));
      }
    }

    if (!res.ok || !data.success || typeof data.redirectUrl !== 'string') {
      if (options?.signOutOnInvalid !== false) {
        await signOutSupabase();
        clearTeamStorage();
      }
      return null;
    }

    if (typeof window !== 'undefined') {
      try {
        if (data.role === 'TEAM_MANAGER' && data.team) {
          localStorage.setItem(TEAM_STORAGE_KEY, JSON.stringify(data.team));
        } else {
          localStorage.removeItem(TEAM_STORAGE_KEY);
        }
      } catch {
        // ignore storage errors
      }
    }

    return data.redirectUrl;
  } catch {
    return null;
  }
}

/**
 * Verifies whether a Participant HttpOnly session cookie is still active and valid.
 */
export async function resolveActiveParticipantDestination(
  headers?: Record<string, string>
): Promise<boolean> {
  try {
    const res = await fetch('/api/participant/me', {
      method: 'GET',
      headers: headers ? { Accept: 'application/json', ...headers } : { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Verifies whether a stored judge session in sessionStorage is still active and valid.
 */
export async function resolveActiveJudgeDestination(
  headers?: Record<string, string>
): Promise<{ assignmentId: string; competitionId: string } | null> {
  if (typeof window === 'undefined') return null;

  let stored: {
    assignment?: { id?: string; competitionId?: string };
    secret?: string;
  } | null = null;

  try {
    const raw = window.sessionStorage.getItem(JUDGE_SESSION_KEY);
    if (!raw) return null;
    stored = JSON.parse(raw);
  } catch {
    clearJudgeSession();
    return null;
  }

  const assignmentId = typeof stored?.assignment?.id === 'string' ? stored.assignment.id.trim() : '';
  const competitionId =
    typeof stored?.assignment?.competitionId === 'string'
      ? stored.assignment.competitionId.trim()
      : '';
  const secret = typeof stored?.secret === 'string' ? stored.secret.trim() : '';

  if (!assignmentId || !competitionId || !secret) {
    clearJudgeSession();
    return null;
  }

  try {
    const res = await fetch('/api/judge/session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(headers || {}),
      },
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({ assignmentId, competitionId, secret }),
    });

    if (res.ok) {
      return { assignmentId, competitionId };
    }

    if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404 || res.status === 410) {
      clearJudgeSession();
    }
    return null;
  } catch {
    return null;
  }
}
