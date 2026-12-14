import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { AuthService } from '@/services/authService';
import { handleApiError } from '@/lib/apiErrorHelper';

export async function POST(req: NextRequest) {
  try {
    const authorization = req.headers.get('authorization') || '';
    const adminIdToken = authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : '';

    if (!adminIdToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing administrator authentication token.' },
        { status: 401 }
      );
    }

    await AuthService.assertAdmin(adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const body = await req.json().catch(() => ({}));
    const url = new URL(req.url);
    const isDryRun = body.dryRun === true || url.searchParams.get('dryRun') === 'true';
    const isConfirmed = body.confirm === true || url.searchParams.get('confirm') === 'true';

    const [{ data: compRows }, { data: assignRows }, { data: markRows }] = await Promise.all([
      admin.from('competitions').select('id'),
      admin.from('judge_assignments').select('id, competition_id, judge_name'),
      admin.from('mark_entries').select('id, competition_id'),
    ]);

    const existingCompetitionIds = new Set((compRows || []).map((c) => c.id));

    const orphanedJudgeDetails = (assignRows || [])
      .filter((a) => !a.competition_id || !existingCompetitionIds.has(a.competition_id))
      .map((a) => ({
        id: a.id,
        competitionId: a.competition_id || 'UNKNOWN',
        judgeName: a.judge_name || 'Unassigned',
      }));

    const orphanedMarkDetails = (markRows || [])
      .filter((m) => !m.competition_id || !existingCompetitionIds.has(m.competition_id))
      .map((m) => ({
        id: m.id,
        competitionId: m.competition_id || 'UNKNOWN',
      }));

    const totalOrphaned = orphanedJudgeDetails.length + orphanedMarkDetails.length;

    if (isDryRun || !isConfirmed) {
      return NextResponse.json({
        success: true,
        dryRun: true,
        requiresConfirmation: true,
        existingCompetitionsCount: existingCompetitionIds.size,
        orphanedJudgeAssignmentsCount: orphanedJudgeDetails.length,
        orphanedMarkEntriesCount: orphanedMarkDetails.length,
        totalOrphaned,
        orphanedJudgeDetails,
        orphanedMarkDetails,
        message:
          totalOrphaned > 0
            ? `Dry-run preview: ${totalOrphaned} orphaned records detected (${orphanedJudgeDetails.length} judge assignments, ${orphanedMarkDetails.length} mark entries). Provide confirm=true to execute permanent cleanup.`
            : 'Dry-run preview: No orphaned judge assignments or mark entries detected. Database is clean.',
      });
    }

    if (orphanedMarkDetails.length > 0) {
      await admin
        .from('mark_entries')
        .delete()
        .in(
          'id',
          orphanedMarkDetails.map((m) => m.id)
        );
    }
    if (orphanedJudgeDetails.length > 0) {
      await admin
        .from('judge_assignments')
        .delete()
        .in(
          'id',
          orphanedJudgeDetails.map((a) => a.id)
        );
    }

    return NextResponse.json({
      success: true,
      dryRun: false,
      confirmed: true,
      existingCompetitionsCount: existingCompetitionIds.size,
      removedJudgeAssignments: orphanedJudgeDetails.length,
      removedMarkEntries: orphanedMarkDetails.length,
      message: `Permanently cleaned up ${orphanedJudgeDetails.length} orphaned judge assignments and ${orphanedMarkDetails.length} orphaned mark entries.`,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
