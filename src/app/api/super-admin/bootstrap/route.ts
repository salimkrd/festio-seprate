import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { AuthService } from '@/services/authService';

export async function GET() {
  try {
    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database unavailable.' }, { status: 503 });
    }

    const [{ data: existing }, { data: lockRow }] = await Promise.all([
      admin.from('users').select('id').eq('role', 'SUPER_ADMIN').limit(1),
      admin.from('settings').select('value').eq('key', 'superAdminLock').maybeSingle(),
    ]);

    const lockVal = (lockRow?.value || {}) as Record<string, unknown>;
    const initialized =
      Boolean(existing && existing.length > 0) || lockVal.status === 'COMMITTED';

    const isProduction = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
    const requiresSecret =
      isProduction || Boolean(process.env.SUPER_ADMIN_BOOTSTRAP_SECRET?.trim());

    return NextResponse.json({ initialized, requiresSecret });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Could not check Super Admin setup status.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const result = await AuthService.bootstrapSuperAdmin({
      email: String(body?.email || ''),
      password: String(body?.password || ''),
      displayName: String(body?.displayName || 'Platform Super Admin'),
      bootstrapSecret: typeof body?.bootstrapSecret === 'string' ? body.bootstrapSecret : undefined,
    });
    return NextResponse.json({ success: true, ...result }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Super Admin setup failed.';
    const lower = message.toLowerCase();
    const status =
      lower.includes('unauthorized') || lower.includes('security lock')
        ? 403
        : lower.includes('conflict')
          ? 409
          : lower.includes('unavailable') || lower.includes('configuration')
            ? 503
            : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
