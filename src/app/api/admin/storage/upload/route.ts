import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getFestivalStoragePath } from '@/lib/festival/scope';
import { isAllowedSameOrigin, resolveRequestOrigin } from '@/lib/requestOrigin';
import { AuthService } from '@/services/authService';
import { ObjectStorageService } from '@/services/objectStorageService';

export const runtime = 'nodejs';

const MAX_BRANDING_BYTES = 5 * 1024 * 1024;

const BINARY_IMAGE_TYPES = {
  'image/png': {
    extension: 'png',
    signature: (b: Buffer) =>
      b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  'image/jpeg': {
    extension: 'jpg',
    signature: (b: Buffer) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  'image/webp': {
    extension: 'webp',
    signature: (b: Buffer) =>
      b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
  },
} as const;

export async function POST(req: NextRequest) {
  try {
    if (!isAllowedSameOrigin(req)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const authorization = req.headers.get('authorization') || '';
    const idToken = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized: Administrator token required.' }, { status: 401 });
    }

    await AuthService.assertAdmin(idToken);

    if (!ObjectStorageService.isAvailable()) {
      return NextResponse.json({ error: 'Object storage is currently unavailable.' }, { status: 503 });
    }

    const form = await req.formData();
    const upload = form.get('file');
    const kind = String(form.get('kind') || 'branding').trim().toLowerCase();
    const prefix = String(form.get('prefix') || kind || 'branding')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 32) || 'branding';

    if (!(upload instanceof File)) {
      return NextResponse.json({ error: 'Choose an image file to upload.' }, { status: 400 });
    }
    if (upload.size < 1 || upload.size >= MAX_BRANDING_BYTES) {
      return NextResponse.json({ error: 'Image must be nonempty and smaller than 5 MB.' }, { status: 400 });
    }

    const mime = upload.type.toLowerCase();
    const bytes = Buffer.from(await upload.arrayBuffer());
    if (bytes.length !== upload.size) {
      return NextResponse.json({ error: 'Uploaded file size mismatch.' }, { status: 400 });
    }

    let extension = '';
    if (mime in BINARY_IMAGE_TYPES) {
      const def = BINARY_IMAGE_TYPES[mime as keyof typeof BINARY_IMAGE_TYPES];
      if (!def.signature(bytes)) {
        return NextResponse.json({ error: 'Selected file content does not match its image type.' }, { status: 400 });
      }
      extension = def.extension;
    } else if (mime === 'image/svg+xml' && kind === 'builder') {
      const text = bytes.toString('utf8').trim();
      if (!/(?:^<\?xml|^<svg)/i.test(text) || /<script\b/i.test(text)) {
        return NextResponse.json({ error: 'Invalid or unsafe SVG image.' }, { status: 400 });
      }
      extension = 'svg';
    } else {
      return NextResponse.json(
        {
          error:
            kind === 'builder'
              ? 'Upload a PNG, JPG, WebP, or SVG image smaller than 5 MB.'
              : 'Upload a nonempty PNG, JPG or WebP image smaller than 5 MB.',
        },
        { status: 400 }
      );
    }

    const storagePath = getFestivalStoragePath(
      `branding/${prefix}-${randomUUID()}.${extension}`
    );

    const uploaded = await ObjectStorageService.uploadObject({
      storagePath,
      bytes,
      contentType: mime,
      cacheControl: 'public, max-age=31536000, immutable',
      requestOrigin: resolveRequestOrigin(req),
    });

    return NextResponse.json(
      {
        success: true,
        url: uploaded.url,
        storagePath: uploaded.storagePath,
        provider: uploaded.provider,
      },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Asset upload failed.';
    const lower = message.toLowerCase();
    const status =
      lower.includes('unauthorized') || lower.includes('security violation') || lower.includes('cross-festival')
        ? 403
        : lower.includes('unavailable') || lower.includes('not configured')
          ? 503
          : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
