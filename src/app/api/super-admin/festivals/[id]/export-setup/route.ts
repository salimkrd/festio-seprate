import { NextRequest, NextResponse } from 'next/server';
import { FestivalSetupExportService } from '@/services/festivalSetupExportService';
import { mapSuperAdminRouteError, requireSuperAdminFestivalContext } from '../_helpers';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { festival } = await requireSuperAdminFestivalContext(req, id);

    const { workbook } = await FestivalSetupExportService.exportFestivalSetupWorkbook();
    const buffer = await FestivalSetupExportService.workbookToBuffer(workbook);

    const safeSlug = (festival.slug || festival.id).replace(/[^a-zA-Z0-9_-]+/g, '-');
    const dateSuffix = new Date().toISOString().slice(0, 10);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="festio-setup-${safeSlug}-${dateSuffix}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return mapSuperAdminRouteError(err, 'Failed to export festival setup workbook.');
  }
}
