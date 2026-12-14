import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

/**
 * Reconciles Supabase Auth `app_metadata` with the authoritative `public.users` row.
 */
export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (!accessToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing authentication token.' }, { status: 401 });
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Authentication service unavailable.' }, { status: 503 });
    }

    const { data: authData, error: authErr } = await admin.auth.getUser(accessToken);
    if (authErr || !authData.user) {
      return NextResponse.json({ error: 'Unauthorized: Invalid authentication token.' }, { status: 401 });
    }

    const authUser = authData.user;
    const uid = authUser.id;

    const { data: userData, error: userErr } = await admin
      .from('users')
      .select('*')
      .eq('id', uid)
      .maybeSingle();

    if (userErr || !userData) {
      return NextResponse.json({ error: 'Authoritative user profile does not exist.' }, { status: 404 });
    }

    if (userData.disabled === true || userData.status !== 'ACTIVE') {
      return NextResponse.json({ error: 'Account is inactive or disabled by fest administration.' }, { status: 403 });
    }

    const targetRole = userData.role;
    const targetTeamId = userData.team_id || undefined;

    if (!['SUPER_ADMIN', 'ADMIN', 'TEAM_MANAGER', 'GREEN_ROOM_STAFF', 'JUDGE', 'PUBLIC'].includes(targetRole)) {
      return NextResponse.json({ error: 'Invalid authoritative role specification.' }, { status: 400 });
    }

    const appMeta = (authUser.app_metadata || {}) as Record<string, unknown>;
    const currentRole = typeof appMeta.role === 'string' ? appMeta.role : undefined;
    const currentTeamId = typeof appMeta.teamId === 'string' ? appMeta.teamId : undefined;

    if (
      currentRole === targetRole &&
      (targetRole !== 'TEAM_MANAGER' || currentTeamId === targetTeamId)
    ) {
      return NextResponse.json({
        synchronized: false,
        message: 'Custom claims already match authoritative profile.',
        role: targetRole,
        teamId: targetTeamId,
      }, { status: 200 });
    }

    const updatedMeta: Record<string, unknown> = {
      role: targetRole,
      isChiefAdmin: userData.is_chief_admin === true || targetRole === 'SUPER_ADMIN',
      teamId: targetRole === 'TEAM_MANAGER' && targetTeamId ? targetTeamId : null,
    };

    const { error: updateErr } = await admin.auth.admin.updateUserById(uid, {
      app_metadata: updatedMeta,
    });
    if (updateErr) {
      throw new Error(updateErr.message);
    }

    return NextResponse.json({
      synchronized: true,
      message: `Successfully synchronized claims with authoritative role "${targetRole}".`,
      role: targetRole,
      teamId: targetTeamId,
    }, { status: 200 });
  } catch (err: unknown) {
    console.error('[API sync-claims] Error reconciling claims:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Claims reconciliation failed.' },
      { status: 500 }
    );
  }
}
