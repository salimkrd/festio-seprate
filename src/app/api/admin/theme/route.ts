import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { AuthService } from '@/services/authService';
import { FestivalService } from '@/services/festivalService';
import { ThemeService } from '@/services/themeService';
import { validatePublicThemePatch } from '@/domain/platformConfig';
import type { PublicThemeSettings } from '@/types/fest';

function extractBearerToken(req: NextRequest): string {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return '';
  }
  return authHeader.slice(7).trim();
}

export async function GET(req: NextRequest) {
  try {
    const idToken = extractBearerToken(req);
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing or malformed Bearer token.' }, { status: 401 });
    }

    const adminUser = await AuthService.assertAdmin(idToken);

    const [festival, theme, scopeEnabled, stages] = await Promise.all([
      FestivalService.getPrimaryRootFestival(),
      ThemeService.getPublishedTheme(),
      FestivalService.isThemeBuilderEnabledForScope(),
      ThemeService.listStages(),
    ]);

    const themeBuilderEnabled = adminUser.role === 'SUPER_ADMIN' || scopeEnabled;

    return NextResponse.json(
      {
        festival: { ...festival, themeBuilderEnabled: scopeEnabled },
        theme,
        themeBuilderEnabled,
        stages,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load theme settings.';
    const status = message.startsWith('Unauthorized')
      ? 403
      : message.includes('token')
        ? 401
        : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(req: NextRequest) {
  try {
    const idToken = extractBearerToken(req);
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing or malformed Bearer token.' }, { status: 401 });
    }

    const adminUser = await AuthService.assertAdmin(idToken);

    const body = (await req.json().catch(() => null)) as Partial<PublicThemeSettings> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const canUseThemeBuilder =
      adminUser.role === 'SUPER_ADMIN' ||
      (await FestivalService.isThemeBuilderEnabledForScope());

    const { logoUrl: rawLogoUrl, ...restBody } = body;
    const sanitizedBody: Partial<PublicThemeSettings> = canUseThemeBuilder
      ? restBody
      : { ...restBody, builderSections: undefined };

    const validatedPatch = validatePublicThemePatch(sanitizedBody);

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
    return NextResponse.json({ success: true, patch: validatedPatch });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to save theme settings.';
    const status = message.startsWith('Unauthorized')
      ? 403
      : message.includes('token')
        ? 401
        : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
