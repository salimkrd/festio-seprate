import { NextResponse } from 'next/server';
import { buildStaffManifest } from '@/lib/pwaManifest';
import { ThemeService } from '@/services/themeService';

export const dynamic = 'force-dynamic';

export async function GET() {
  const theme = await ThemeService.getPublishedTheme().catch(() => null);
  const payload = buildStaffManifest(theme);
  return NextResponse.json(payload, {
    headers: {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'no-cache, must-revalidate',
    },
  });
}
