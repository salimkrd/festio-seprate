'use client';

import { getSupabaseBrowserClient } from './client';

export async function getSupabaseAccessToken(forceRefresh = false): Promise<string | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return null;

  if (!forceRefresh) {
    const { data } = await supabase.auth.getSession();
    const session = data.session;
    const expiresAtMs = session?.expires_at ? session.expires_at * 1000 : 0;
    if (session?.access_token && (!expiresAtMs || expiresAtMs > Date.now() + 60_000)) {
      return session.access_token;
    }
  }

  const { data: refreshed, error } = await supabase.auth.refreshSession();
  if (!error && refreshed.session?.access_token) {
    return refreshed.session.access_token;
  }

  if (!forceRefresh) {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }
  return null;
}

export async function getCurrentSupabaseUser() {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  return data.user ?? null;
}

export async function signOutSupabase(): Promise<void> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return;
  await supabase.auth.signOut().catch(() => {});
}
