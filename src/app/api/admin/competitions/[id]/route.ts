import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { rowToCompetitionRecord } from '@/lib/supabase/mappers';
import { AuthService } from '@/services/authService';
import { handleApiError } from '@/lib/apiErrorHelper';
import { PointsLedgerService } from '@/services/pointsLedgerService';
import { findDuplicateCompetitionCode, normalizeCompetitionCode } from '@/domain/competitionCode';
import type { Database, Json } from '@/types/supabase';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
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
    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const { data: existing } = await admin.from('competitions').select('*').eq('id', id).maybeSingle();
    if (!existing) {
      return NextResponse.json({ error: `Competition "${id}" not found.` }, { status: 404 });
    }

    const patch: Database['public']['Tables']['competitions']['Update'] = {
      updated_at: new Date().toISOString(),
    };
    if (body.code !== undefined) {
      const normalizedCode = normalizeCompetitionCode(String(body.code || ''));
      if (!normalizedCode) {
        return NextResponse.json({ error: 'Validation Error: Competition code is required.' }, { status: 400 });
      }
      const { data: allComps } = await admin.from('competitions').select('id, code, name');
      const duplicate = findDuplicateCompetitionCode(allComps || [], normalizedCode, id);
      if (duplicate) {
        return NextResponse.json(
          { error: `Duplicate Competition Code: "${normalizedCode}" is already assigned to "${duplicate.name}".` },
          { status: 409 }
        );
      }
      patch.code = normalizedCode;
    }

    if (body.name !== undefined) patch.name = String(body.name).trim();
    if (body.categoryId !== undefined) patch.category_id = String(body.categoryId);
    if (body.categoryName !== undefined) patch.category_name = String(body.categoryName);
    if (body.type !== undefined) patch.type = body.type === 'GROUP' ? 'GROUP' : 'SOLO';
    if (body.performanceMode !== undefined) {
      patch.performance_mode = body.performanceMode === 'OFF_STAGE' ? 'OFF_STAGE' : 'STAGE';
    }
    if (body.groupSize !== undefined) {
      patch.group_size = Number.isFinite(Number(body.groupSize)) ? Number(body.groupSize) : null;
    }
    if (body.stageId !== undefined) {
      patch.stage_id = typeof body.stageId === 'string' && body.stageId.trim() ? body.stageId.trim() : null;
    }
    if (body.stageName !== undefined) patch.stage_name = String(body.stageName || '');
    if (body.assignedJudges !== undefined) patch.assigned_judges = body.assignedJudges as NonNullable<Json>;
    if (body.status !== undefined) patch.status = String(body.status);
    if (body.scheduleStatus !== undefined) patch.schedule_status = String(body.scheduleStatus);
    if (body.date !== undefined) patch.date = String(body.date || '');
    if (body.timeSlot !== undefined) patch.time_slot = String(body.timeSlot || '');
    if (body.configuredDurationMinutes !== undefined) {
      if (
        body.configuredDurationMinutes === null ||
        String(body.configuredDurationMinutes).trim() === ''
      ) {
        patch.configured_duration_minutes = null;
      } else {
        const parsedConfigured = Number(body.configuredDurationMinutes);
        if (!Number.isFinite(parsedConfigured) || parsedConfigured < 5 || parsedConfigured > 720) {
          return NextResponse.json(
            { error: 'Validation Error: Total duration must be between 5 and 720 minutes.' },
            { status: 400 }
          );
        }
        patch.configured_duration_minutes = Math.round(parsedConfigured);
        patch.duration_minutes = Math.round(parsedConfigured);
      }
    }
    if (body.durationMinutes !== undefined) {
      patch.duration_minutes = Math.max(5, Number(body.durationMinutes) || 60);
    }
    if (body.maxEntriesPerTeam !== undefined) {
      patch.max_entries_per_team = Math.max(1, Number(body.maxEntriesPerTeam) || 1);
    }
    if (body.criteria !== undefined) patch.criteria = body.criteria as NonNullable<Json>;

    const { data: updated, error } = await admin
      .from('competitions')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();

    if (error || !updated) {
      throw new Error(`Database Error updating competition: ${error?.message || 'unknown error'}`);
    }

    return NextResponse.json({ success: true, competition: rowToCompetitionRecord(updated) }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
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
    const { id } = await params;
    if (!id || typeof id !== 'string') {
      return NextResponse.json({ error: 'Validation Error: Invalid competition ID.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const { data: compRow } = await admin.from('competitions').select('id').eq('id', id).maybeSingle();
    if (!compRow) {
      return NextResponse.json({ error: `Competition with ID "${id}" was not found.` }, { status: 404 });
    }

    const [
      { count: judgeAssignCount },
      { count: markEntryCount },
      { count: regCount },
      { count: scheduleCount },
      { count: resultCount },
      { count: pointsCount },
      { count: greenRoomCount },
    ] = await Promise.all([
      admin.from('judge_assignments').select('*', { count: 'exact', head: true }).eq('competition_id', id),
      admin.from('mark_entries').select('*', { count: 'exact', head: true }).eq('competition_id', id),
      admin.from('registrations').select('*', { count: 'exact', head: true }).eq('competition_id', id),
      admin.from('schedules').select('*', { count: 'exact', head: true }).eq('competition_id', id),
      admin.from('results').select('*', { count: 'exact', head: true }).eq('competition_id', id),
      admin.from('points_ledger').select('*', { count: 'exact', head: true }).eq('competition_id', id),
      admin.from('green_room_assignments').select('*', { count: 'exact', head: true }).eq('competition_id', id),
    ]);

    // Clean points_ledger explicitly (it doesn't have FK cascade to competitions)
    await admin.from('points_ledger').delete().eq('competition_id', id);

    // Deleting competition cascades to schedules, registrations, judge_assignments,
    // mark_entries, green_room_assignments, green_room_counters, competition_marking_locks, results.
    const { error: delErr } = await admin.from('competitions').delete().eq('id', id);
    if (delErr) throw new Error(delErr.message);

    await PointsLedgerService.syncLeaderboardFromLedger();

    return NextResponse.json({
      success: true,
      deletedCompetitionId: id,
      recalculatedLeaderboard: true,
      cascadeDeleted: {
        judgeAssignments: judgeAssignCount || 0,
        markEntries: markEntryCount || 0,
        registrations: regCount || 0,
        schedules: scheduleCount || 0,
        results: resultCount || 0,
        pointsLedger: pointsCount || 0,
        greenRoomAssignments: greenRoomCount || 0,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
