import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { getParticipantSession } from '@/services/participantPortalAuth';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { loadParticipantPhotoForExport } from '@/services/participantPhotoExportService';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!/^part-[a-zA-Z0-9_-]{1,100}$/.test(id)) {
      return NextResponse.json({ error: 'Invalid participant ID.' }, { status: 400 });
    }
    const bearer = req.headers.get('authorization') || '';
    const idToken = bearer.startsWith('Bearer ') ? bearer.slice(7).trim() : '';
    let photoUrl: string | undefined;

    if (idToken) {
      await AuthService.verifySession(idToken);
      const admin = getSupabaseAdmin();
      if (!admin) throw new Error('Participant database unavailable.');
      const { data: partRow } = await admin
        .from('participants')
        .select('team_id, photo_url')
        .eq('id', id)
        .maybeSingle();
      if (!partRow) return NextResponse.json({ error: 'Participant not found.' }, { status: 404 });
      await AuthService.assertTeamManager(idToken, partRow.team_id || '');
      photoUrl = partRow.photo_url;
    } else {
      const session = await getParticipantSession(req);
      if (!session || session.id !== id) {
        return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
      }
      photoUrl = typeof session.data.photoUrl === 'string' ? session.data.photoUrl : undefined;
    }

    if (!photoUrl || typeof photoUrl !== 'string' || photoUrl.includes('1534528741775-53994a69daeb')) {
      return NextResponse.json({ error: 'Participant has no uploaded photo.' }, { status: 404 });
    }

    const image = await loadParticipantPhotoForExport(photoUrl);
    return new NextResponse(new Uint8Array(image.bytes), {
      status: 200,
      headers: {
        'Content-Type': image.contentType,
        'Content-Disposition': 'inline',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.warn(
      '[ParticipantPhotoExport] Could not retrieve photo:',
      err instanceof Error ? err.message : 'unknown'
    );
    return NextResponse.json(
      { error: 'Unable to securely retrieve participant photo for PNG export.' },
      { status: 502 }
    );
  }
}
