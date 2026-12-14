import { NextRequest, NextResponse } from 'next/server';
import { ParticipantService } from '@/services/participantService';
import { AuthService } from '@/services/authService';
import { handleApiError } from '@/lib/apiErrorHelper';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authorization = req.headers.get('authorization') || '';
    const idToken = authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : '';
    if (!idToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Sign in before updating a participant.' },
        { status: 401 }
      );
    }

    await AuthService.verifySession(idToken);
    const { id } = await params;
    const body = await req.json();
    const participant = await ParticipantService.updateParticipant(idToken, id, body);
    return NextResponse.json({ success: true, participant }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return PATCH(req, { params });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authorization = req.headers.get('authorization') || '';
    const idToken = authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : '';
    if (!idToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Sign in before deleting a participant.' },
        { status: 401 }
      );
    }

    await AuthService.verifySession(idToken);
    const { id } = await params;
    const { getSupabaseAdmin } = await import('@/lib/supabase/admin');
    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const { data: partRow } = await admin
      .from('participants')
      .select('id, team_id')
      .eq('id', id)
      .maybeSingle();
    if (!partRow) {
      return NextResponse.json({ error: 'Participant not found.' }, { status: 404 });
    }

    await AuthService.assertTeamManager(idToken, String(partRow.team_id || ''));

    const { error } = await admin.from('participants').delete().eq('id', id);
    if (error) throw new Error(error.message);

    return NextResponse.json({ success: true, deletedParticipantId: id }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
