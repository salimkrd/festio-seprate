import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { getSupabaseConfig, isSupabaseConfigured } from '@/lib/supabase/config';
import { TtlCache } from '@/lib/cache/ttlCache';
import type { Database } from '@/types/supabase';

const MAINTENANCE_LOCK_CACHE_TTL_MS = 20_000;
const maintenanceLockCache = new TtlCache<boolean>(4);

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const { pathname } = request.nextUrl;

  // Refresh Supabase SSR session cookies on non-static requests when configured
  if (!pathname.startsWith('/api/') && isSupabaseConfigured()) {
    try {
      const { url, publishableKey } = getSupabaseConfig();
      const supabase = createServerClient<Database>(url, publishableKey, {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
            response = NextResponse.next({
              request: {
                headers: request.headers,
              },
            });
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options)
            );
          },
        },
      });
      await supabase.auth.getUser();
    } catch {
      // Ignore SSR cookie refresh errors on public navigation
    }
    return response;
  }

  if (!pathname.startsWith('/api/')) {
    return response;
  }

  if (process.env.FEST_MAINTENANCE_GUARD_ENABLED !== 'true') {
    return response;
  }

  try {
    const { getSupabaseAdmin } = await import('@/lib/supabase/admin');
    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json(
        { error: 'Maintenance status could not be verified.' },
        {
          status: 503,
          headers: {
            'Cache-Control': 'no-store, max-age=0',
            'Retry-After': '60',
            'X-Fest-Maintenance': 'unavailable',
          },
        }
      );
    }

    const maintenanceEnabled = await maintenanceLockCache.getOrLoad(
      'primary',
      async () => {
        const { data } = await admin
          .from('settings')
          .select('value')
          .eq('key', 'bootstrapLock')
          .maybeSingle();
        const val = (data?.value || {}) as Record<string, unknown>;
        return val.maintenanceMode === true;
      },
      MAINTENANCE_LOCK_CACHE_TTL_MS
    );

    if (maintenanceEnabled) {
      return NextResponse.json(
        { error: 'Festival platform is temporarily unavailable for scheduled maintenance.' },
        {
          status: 503,
          headers: {
            'Cache-Control': 'no-store, max-age=0',
            'Retry-After': '300',
            'X-Fest-Maintenance': 'enabled',
          },
        }
      );
    }

    return response;
  } catch (error) {
    console.error('[Maintenance guard] Could not read bootstrap lock:', error);
    return NextResponse.json(
      { error: 'Maintenance status could not be verified.' },
      {
        status: 503,
        headers: {
          'Cache-Control': 'no-store, max-age=0',
          'Retry-After': '60',
          'X-Fest-Maintenance': 'unavailable',
        },
      }
    );
  }
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image).*)',
  ],
};
