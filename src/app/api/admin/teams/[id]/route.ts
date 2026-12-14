import { NextRequest, NextResponse } from 'next/server';
import { TeamService } from '@/services/teamService';
import { AuthService } from '@/services/authService';
import { handleApiError } from '@/lib/apiErrorHelper';

function extractToken(req: NextRequest, body?: unknown): string {
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (body && typeof body === 'object' && 'adminIdToken' in body) {
    const adminIdToken = (body as { adminIdToken?: unknown }).adminIdToken;
    if (typeof adminIdToken === 'string') {
      return adminIdToken.trim();
    }
  }
  return '';
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const adminIdToken = extractToken(req);

    if (!adminIdToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing administrator authentication token.' },
        { status: 401 }
      );
    }

    await AuthService.assertAdmin(adminIdToken);
    const team = await TeamService.getTeam(id, adminIdToken);
    if (!team) {
      return NextResponse.json({ error: 'Team not found' }, { status: 404 });
    }
    return NextResponse.json({ team }, { status: 200 });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();
    const adminIdToken = extractToken(req, body);

    if (!adminIdToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing administrator authentication token.' },
        { status: 401 }
      );
    }

    await AuthService.assertAdmin(adminIdToken);

    if (body.action === 'SET_STATUS') {
      const updated = await TeamService.setTeamStatus(adminIdToken, id, Boolean(body.enabled));
      return NextResponse.json({ success: true, team: updated }, { status: 200 });
    }

    const updated = await TeamService.updateTeamInfo(adminIdToken, id, body);
    return NextResponse.json({ success: true, team: updated }, { status: 200 });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const adminIdToken = extractToken(req);
    if (!adminIdToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing administrator authentication token.' },
        { status: 401 }
      );
    }

    await AuthService.assertAdmin(adminIdToken);
    const { getSupabaseAdmin } = await import('@/lib/supabase/admin');
    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const { error } = await admin.from('teams').delete().eq('id', id);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, deletedTeamId: id }, { status: 200 });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
