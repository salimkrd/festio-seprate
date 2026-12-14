import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { FestivalService } from '@/services/festivalService';
import { ScopedBackupService } from '@/services/scopedBackupService';

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing Super Admin token.' }, { status: 401 });
    }

    const superAdmin = await AuthService.assertSuperAdmin(idToken);
    const festivalId = req.nextUrl.searchParams.get('festivalId')?.trim();

    if (festivalId) {
      const festival = await FestivalService.getFestivalById(festivalId);
      if (!festival) {
        return NextResponse.json({ error: `Festival "${festivalId}" not found.` }, { status: 404 });
      }
      const pkg = await ScopedBackupService.exportFestivalBackup(superAdmin.uid);
      return NextResponse.json(pkg, { status: 200 });
    }

    const registry = await ScopedBackupService.exportPlatformRegistry(superAdmin.uid);
    return NextResponse.json(registry, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to export backup.';
    const status = message.toLowerCase().includes('unauthorized') ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
