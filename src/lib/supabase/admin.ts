import { setDefaultResultOrder } from 'node:dns';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/supabase';
import { getSupabaseConfig, getSupabaseServiceRoleKey } from './config';

try {
  setDefaultResultOrder('ipv4first');
} catch {
  // Ignore in edge/non-Node runtimes
}

let adminClient: SupabaseClient<Database> | null = null;

function isTransientNetworkError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  const causeCode =
    err && typeof err === 'object' && 'cause' in err && err.cause && typeof err.cause === 'object' && 'code' in err.cause
      ? String((err.cause as { code?: unknown }).code || '')
      : '';
  return (
    msg.includes('fetch failed') ||
    msg.includes('timeout') ||
    msg.includes('socket') ||
    ['UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET', 'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN'].includes(causeCode)
  );
}

async function resilientSupabaseFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const canRetry = method === 'GET' || method === 'HEAD';
  const maxAttempts = canRetry ? 3 : 2;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fetch(input, init);
    } catch (err) {
      lastError = err;
      const isConnectTimeout =
        err &&
        typeof err === 'object' &&
        'cause' in err &&
        err.cause &&
        typeof err.cause === 'object' &&
        'code' in err.cause &&
        String((err.cause as { code?: unknown }).code || '') === 'UND_ERR_CONNECT_TIMEOUT';

      if (attempt >= maxAttempts || (!canRetry && !isConnectTimeout) || !isTransientNetworkError(err)) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 200));
    }
  }
  throw lastError;
}

/**
 * Trusted server-only Supabase Admin client using SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY.
 * Never import or expose this module in browser code.
 */
export function getSupabaseAdmin(): SupabaseClient<Database> | null {
  if (typeof window !== 'undefined') {
    throw new Error('Security Violation: Supabase Admin client cannot be initialized in browser context.');
  }

  if (adminClient) {
    return adminClient;
  }

  const { url } = getSupabaseConfig();
  const serviceKey = getSupabaseServiceRoleKey();
  if (!url || !serviceKey) {
    return null;
  }

  adminClient = createClient<Database>(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      fetch: resilientSupabaseFetch,
    },
  });

  return adminClient;
}

export function resetSupabaseAdmin(): void {
  adminClient = null;
}
