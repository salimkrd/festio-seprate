import { NextRequest, NextResponse } from 'next/server';
import {
  ErpIntegrationService,
  type ErpConfigSaveInput,
} from '@/services/erpIntegrationService';
import {
  RouteHttpError,
  mapSuperAdminRouteError,
  requireSuperAdminFestivalContext,
} from '../_helpers';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    await requireSuperAdminFestivalContext(req, id);
    const config = await ErpIntegrationService.getConfig();
    const encryptionConfigured = ErpIntegrationService.isEncryptionConfigured();
    return NextResponse.json({ config, encryptionConfigured }, { status: 200 });
  } catch (err) {
    return mapSuperAdminRouteError(err, 'Failed to load ERP integration config.');
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { superAdmin } = await requireSuperAdminFestivalContext(req, id);
    const body = (await req.json().catch(() => ({}))) as ErpConfigSaveInput;
    if (typeof body?.endpointUrl !== 'string') {
      throw new RouteHttpError(400, 'Validation Error: endpointUrl is required.');
    }
    const config = await ErpIntegrationService.saveConfig(body, {
      uid: superAdmin.uid,
      email: superAdmin.email,
    });
    return NextResponse.json({ success: true, config }, { status: 200 });
  } catch (err) {
    return mapSuperAdminRouteError(err, 'Failed to save ERP integration config.');
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { superAdmin } = await requireSuperAdminFestivalContext(req, id);
    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action.trim().toLowerCase() : '';

    if (action === 'test') {
      const result = await ErpIntegrationService.testConnection(
        body?.config as ErpConfigSaveInput | undefined
      );
      return NextResponse.json(result, { status: 200 });
    }

    if (action === 'preview') {
      const result = await ErpIntegrationService.previewSync();
      return NextResponse.json(result, { status: 200 });
    }

    if (action === 'commit') {
      const result = await ErpIntegrationService.commitSync({
        uid: superAdmin.uid,
        email: superAdmin.email,
      });
      return NextResponse.json(result, { status: 200 });
    }

    throw new RouteHttpError(400, 'Validation Error: action must be "test", "preview", or "commit".');
  } catch (err) {
    return mapSuperAdminRouteError(err, 'ERP integration request failed.');
  }
}
