import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/supabase';
import { getSupabaseConfig, getSupabaseServiceRoleKey } from './config';

let adminClient: SupabaseClient<Database> | null = null;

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
  });

  return adminClient;
}

export function resetSupabaseAdmin(): void {
  adminClient = null;
}
