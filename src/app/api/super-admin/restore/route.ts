import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { writeAuditLog } from '@/lib/supabase/audit';
import { PRIMARY_FESTIVAL_ID } from '@/lib/festival/scope';
import { AuthService } from '@/services/authService';
import { FestivalService } from '@/services/festivalService';
import { ScopedBackupService, type ScopedFestivalBackupPackage } from '@/services/scopedBackupService';

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing Super Admin token.' }, { status: 401 });
    }

    const superAdmin = await AuthService.assertSuperAdmin(idToken);
    const body = await req.json().catch(() => ({}));
    const festivalId = typeof body?.festivalId === 'string' ? body.festivalId.trim() : PRIMARY_FESTIVAL_ID;
    const confirmFestivalId = typeof body?.confirmFestivalId === 'string' ? body.confirmFestivalId.trim() : '';
    const backup = body?.backup as ScopedFestivalBackupPackage | undefined;

    const festival = await FestivalService.getFestivalById(festivalId);
    if (!festival) {
      return NextResponse.json({ error: `Festival "${festivalId}" not found.` }, { status: 404 });
    }

    const result = await ScopedBackupService.restoreFestivalBackup({
      backup: backup as ScopedFestivalBackupPackage,
      confirmFestivalId,
      restoredBy: superAdmin.uid,
    });

    const admin = getSupabaseAdmin();
    if (admin) {
      await writeAuditLog(admin, {
        action: 'RESTORE_FESTIVAL_BACKUP',
        actorId: superAdmin.uid,
        actorEmail: superAdmin.email,
        actorRole: superAdmin.role,
        targetCollection: 'festival_config',
        targetDocId: PRIMARY_FESTIVAL_ID,
        details: {
          festivalSlug: festival.slug,
          restoredCounts: result.restoredCounts,
        },
      });
    }

    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to restore festival backup.';
    const lower = message.toLowerCase();
    const status = lower.includes('unauthorized') || lower.includes('security') ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
