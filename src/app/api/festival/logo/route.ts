import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { loadParticipantPhotoForExport } from '@/services/participantPhotoExportService';

/** Public same-origin copy of the authoritative festival logo or favicon for clean canvas exports & tab icons. */
export async function GET(request: Request) {
  try {
    const slot = new URL(request.url).searchParams.get('slot');
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database unavailable');
    const { data } = await admin
      .from('settings')
      .select('value')
      .eq('key', 'publicTheme')
      .maybeSingle();

    const themeObj =
      data?.value && typeof data.value === 'object' ? (data.value as Record<string, unknown>) : null;
    const rawFavicon = typeof themeObj?.faviconUrl === 'string' ? themeObj.faviconUrl.trim() : '';
    const rawLogo = typeof themeObj?.logoUrl === 'string' ? themeObj.logoUrl.trim() : '';
    const logoUrl = slot === 'icon' ? rawFavicon || rawLogo : rawLogo;
    if (!logoUrl) {
      return NextResponse.json({ error: 'Festival logo not configured.' }, { status: 404 });
    }
    const logo = await loadParticipantPhotoForExport(logoUrl);
    return new NextResponse(new Uint8Array(logo.bytes), {
      headers: {
        'Content-Type': logo.contentType,
        'Content-Disposition': 'inline',
        'Cache-Control': 'public, max-age=30',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Festival logo is unavailable for export.' }, { status: 503 });
  }
}
