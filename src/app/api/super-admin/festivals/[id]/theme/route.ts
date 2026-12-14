import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { AuthService } from '@/services/authService';
import { FestivalService } from '@/services/festivalService';
import { ThemeService } from '@/services/themeService';
import { validatePublicThemePatch } from '@/domain/platformConfig';
import type { PublicThemeSettings } from '@/types/fest';

function extractBearerToken(req: NextRequest): string {
  const authHeader = req.headers.get('authorization') || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const idToken = extractBearerToken(req);
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing authentication token.' }, { status: 401 });
    }
    await AuthService.assertSuperAdmin(idToken);

    const { id } = await params;
    const festival = await FestivalService.getFestivalById(id);
    if (!festival) {
      return NextResponse.json({ error: `Festival "${id}" not found.` }, { status: 404 });
    }

    const [theme, stages] = await Promise.all([
      ThemeService.getPublishedTheme(),
      ThemeService.listStages(),
    ]);
    return NextResponse.json(
      { festival, theme, stages },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load festival theme builder.';
    const lower = message.toLowerCase();
    const status = lower.includes('unauthorized') ? 403 : lower.includes('not found') ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const idToken = extractBearerToken(req);
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing authentication token.' }, { status: 401 });
    }
    await AuthService.assertSuperAdmin(idToken);

    const { id } = await params;
    const festival = await FestivalService.getFestivalById(id);
    if (!festival) {
      return NextResponse.json({ error: `Festival "${id}" not found.` }, { status: 404 });
    }

    const body = (await req.json().catch(() => null)) as Partial<PublicThemeSettings> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const { logoUrl: rawLogoUrl, ...restBody } = body;
    const validatedPatch = validatePublicThemePatch(restBody);

    if (rawLogoUrl !== undefined) {
      const cleanLogo = String(rawLogoUrl || '').trim();
      if (cleanLogo) {
        let parsed: URL;
        try {
          parsed = new URL(cleanLogo);
        } catch {
          return NextResponse.json({ error: 'Invalid logo URL.' }, { status: 400 });
        }
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          return NextResponse.json({ error: 'Logo URL must use HTTP or HTTPS.' }, { status: 400 });
        }
      }
      validatedPatch.logoUrl = cleanLogo;
    }

    await ThemeService.updateTheme(validatedPatch, idToken);
    try {
      revalidatePath('/');
      revalidatePath('/public');
      revalidatePath('/public', 'layout');
      revalidatePath('/gallery', 'layout');
    } catch {
      // Ignore outside Next.js App Router runtime
    }
    return NextResponse.json({ success: true, festivalId: festival.id, patch: validatedPatch }, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to publish festival theme.';
    const lower = message.toLowerCase();
    const status = lower.includes('unauthorized') ? 403 : lower.includes('not found') ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
