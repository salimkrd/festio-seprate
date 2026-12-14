import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { Database } from '@/types/supabase';

/**
 * Finds a Supabase Auth user by email, checking `public.users` first before
 * scanning Auth admin user pages.
 */
export async function findAuthUserByEmail(
  admin: SupabaseClient<Database>,
  email: string
): Promise<User | null> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return null;

  const { data: userRow } = await admin
    .from('users')
    .select('id')
    .ilike('email', normalizedEmail)
    .maybeSingle();

  if (userRow?.id) {
    const { data: authData, error } = await admin.auth.admin.getUserById(userRow.id);
    if (!error && authData.user) {
      return authData.user;
    }
  }

  let page = 1;
  const perPage = 200;
  for (let i = 0; i < 20; i += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error || !data?.users?.length) break;
    const match = data.users.find((u) => (u.email || '').trim().toLowerCase() === normalizedEmail);
    if (match) return match;
    if (data.users.length < perPage) break;
    page += 1;
  }

  return null;
}
