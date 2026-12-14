import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { loadParticipantPhotoForExport } from '@/services/participantPhotoExportService';

/** Public same-origin copy of the authoritative festival logo for clean canvas exports. */
export async function GET() {
  try {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database unavailable');
    const { data } = await admin
      .from('settings')
      .select('value')
      .eq('key', 'publicTheme')
      .maybeSingle();

    const themeObj =
      data?.value && typeof data.value === 'object' ? (data.value as Record<string, unknown>) : null;
    const logoUrl = themeObj?.logoUrl;
    if (!logoUrl || typeof logoUrl !== 'string') {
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
