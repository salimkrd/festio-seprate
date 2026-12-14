import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { getParticipantSession } from '@/services/participantPortalAuth';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getFestivalStoragePath } from '@/lib/festival/scope';
import { isAllowedSameOrigin, resolveRequestOrigin } from '@/lib/requestOrigin';
import { ObjectStorageService } from '@/services/objectStorageService';

export const runtime = 'nodejs';

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const PHOTO_TYPES = {
  'image/jpeg': {
    extension: 'jpg',
    signature: (b: Buffer) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  'image/png': {
    extension: 'png',
    signature: (b: Buffer) =>
      b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  'image/webp': {
    extension: 'webp',
    signature: (b: Buffer) =>
      b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
  },
} as const;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!/^part-[a-zA-Z0-9_-]{1,100}$/.test(id)) {
      return NextResponse.json({ error: 'Invalid participant ID.' }, { status: 400 });
    }

    if (!isAllowedSameOrigin(req)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const admin = getSupabaseAdmin();
    if (!admin || !ObjectStorageService.isAvailable()) {
      return NextResponse.json({ error: 'Photo storage is currently unavailable.' }, { status: 503 });
    }

    const authorization = req.headers.get('authorization') || '';
    const idToken = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';

    if (idToken) {
      await AuthService.verifySession(idToken);
      const { data: partRow } = await admin
        .from('participants')
        .select('id, team_id, photo_url')
        .eq('id', id)
        .maybeSingle();
      if (!partRow) {
        return NextResponse.json({ error: 'Participant not found.' }, { status: 404 });
      }
      await AuthService.assertTeamManager(idToken, String(partRow.team_id || ''));
    } else {
      const session = await getParticipantSession(req);
      if (!session || session.id !== id) {
        return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
      }
    }

    const form = await req.formData();
    const upload = form.get('photo');
    if (!(upload instanceof File)) {
      return NextResponse.json({ error: 'Choose a photo to upload.' }, { status: 400 });
    }
    if (upload.size < 1 || upload.size > MAX_PHOTO_BYTES) {
      return NextResponse.json({ error: 'Photo must be smaller than 4 MB.' }, { status: 400 });
    }

    const mime = upload.type.toLowerCase();
    const definition = PHOTO_TYPES[mime as keyof typeof PHOTO_TYPES];
    if (!definition) {
      return NextResponse.json({ error: 'Use a JPG, PNG, or WebP image.' }, { status: 400 });
    }

    const bytes = Buffer.from(await upload.arrayBuffer());
    if (bytes.length !== upload.size || !definition.signature(bytes)) {
      return NextResponse.json(
        { error: 'The selected file is not a valid image of the declared type.' },
        { status: 400 }
      );
    }

    const filePath = getFestivalStoragePath(`participants/${id}/profile.${definition.extension}`);
    const uploaded = await ObjectStorageService.uploadObject({
      storagePath: filePath,
      bytes,
      contentType: mime,
      cacheControl: 'private, max-age=3600',
      requestOrigin: resolveRequestOrigin(req),
    });
    const photoUrl = uploaded.url;

    const { error: updErr } = await admin
      .from('participants')
      .update({
        photo_url: photoUrl,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);
    if (updErr) throw new Error(updErr.message);

    return NextResponse.json(
      { success: true, photoUrl },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown';
    const lower = message.toLowerCase();
    if (
      lower.includes('unauthorized') ||
      lower.includes('security violation') ||
      lower.includes('cross-team access denied')
    ) {
      return NextResponse.json(
        { error: 'You are not authorized to update this participant photo.' },
        { status: 403 }
      );
    }
    console.error('[ParticipantPhotoUpload] Upload failed:', message);
    return NextResponse.json(
      { error: 'Could not upload the participant photo. Please retry.' },
      { status: 500 }
    );
  }
}
