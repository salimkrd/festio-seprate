'use client';

import { getSupabaseBrowserClient } from './client';

export async function getSupabaseAccessToken(forceRefresh = false): Promise<string | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return null;

  if (forceRefresh) {
    const { data, error } = await supabase.auth.refreshSession();
    if (!error && data.session?.access_token) {
      return data.session.access_token;
    }
    return null;
  }

  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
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
