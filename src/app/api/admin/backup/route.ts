import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { ScopedBackupService, type ScopedFestivalBackupPackage } from '@/services/scopedBackupService';

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing administrator token.' }, { status: 401 });
    }

    const adminUser = await AuthService.assertAdmin(idToken);
    const pkg = await ScopedBackupService.exportFestivalBackup(adminUser.uid);
    return NextResponse.json(pkg, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to export festival backup.';
    const status = message.toLowerCase().includes('unauthorized') ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing administrator token.' }, { status: 401 });
    }

    const adminUser = await AuthService.assertAdmin(idToken);

    const body = (await req.json().catch(() => null)) as
      | {
          action?: string;
          confirmFestivalId?: string;
          backup?: ScopedFestivalBackupPackage;
        }
      | null;

    if (!body || body.action !== 'RESTORE' || !body.backup) {
      return NextResponse.json({ error: 'Validation Error: action RESTORE and backup payload required.' }, { status: 400 });
    }

    const result = await ScopedBackupService.restoreFestivalBackup({
      backup: body.backup,
      confirmFestivalId: String(body.confirmFestivalId || ''),
      restoredBy: adminUser.uid,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to restore festival backup.';
    const status = message.toLowerCase().includes('unauthorized') ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
