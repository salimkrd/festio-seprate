import { NextRequest, NextResponse } from 'next/server';
import { FestivalBulkImportService } from '@/services/festivalBulkImportService';
import { FestivalSetupExportService } from '@/services/festivalSetupExportService';
import {
  RouteHttpError,
  mapSuperAdminRouteError,
  requireSuperAdminFestivalContext,
} from '../_helpers';

export const runtime = 'nodejs';

const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MB

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    await requireSuperAdminFestivalContext(req, id);

    const workbook = FestivalSetupExportService.buildSampleTemplateWorkbook();
    const buffer = await FestivalSetupExportService.workbookToBuffer(workbook);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="festio-setup-import-template.xlsx"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return mapSuperAdminRouteError(err, 'Failed to generate import template.');
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { superAdmin } = await requireSuperAdminFestivalContext(req, id);

    const formData = await req.formData().catch(() => {
      throw new RouteHttpError(400, 'Validation Error: Upload a multipart/form-data request with an .xlsx file.');
    });

    const file = formData.get('file');
    if (!(file instanceof File)) {
      throw new RouteHttpError(400, 'Validation Error: Choose an .xlsx workbook file to import.');
    }
    if (file.size < 1 || file.size > MAX_IMPORT_BYTES) {
      throw new RouteHttpError(400, 'Validation Error: Workbook file must be between 1 byte and 10 MB.');
    }

    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.xlsx')) {
      throw new RouteHttpError(400, 'Validation Error: Only .xlsx Excel workbooks are supported.');
    }

    const rawMode = String(formData.get('mode') || 'preview').trim().toLowerCase();
    const mode = rawMode === 'commit' ? 'commit' : 'preview';
    const buffer = Buffer.from(await file.arrayBuffer());

    if (mode === 'commit') {
      const result = await FestivalBulkImportService.commitWorkbookImport({
        buffer,
        actor: { uid: superAdmin.uid, email: superAdmin.email },
      });
      return NextResponse.json(result, { status: 200 });
    }

    const preview = await FestivalBulkImportService.previewWorkbookImport(buffer);
    return NextResponse.json(preview, { status: 200 });
  } catch (err) {
    return mapSuperAdminRouteError(err, 'Failed to process setup workbook import.');
  }
}
