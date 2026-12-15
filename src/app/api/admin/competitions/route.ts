import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { rowToCompetitionRecord } from '@/lib/supabase/mappers';
import { AuthService } from '@/services/authService';
import { handleApiError } from '@/lib/apiErrorHelper';
import { findDuplicateCompetitionCode, normalizeCompetitionCode } from '@/domain/competitionCode';
import type { Json } from '@/types/supabase';

function extractToken(req: NextRequest): string {
  const authorization = req.headers.get('authorization') || '';
  return authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
}

export async function POST(req: NextRequest) {
  try {
    const token = extractToken(req);
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized: Missing authentication token.' }, { status: 401 });
    }
    await AuthService.assertAdmin(token);

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const normalizedCode = normalizeCompetitionCode(String(body.code || ''));
    if (!normalizedCode) {
      return NextResponse.json({ error: 'Validation Error: Competition code is required.' }, { status: 400 });
    }
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const categoryId = typeof body.categoryId === 'string' ? body.categoryId.trim() : '';
    if (!name || !categoryId) {
      return NextResponse.json(
        { error: 'Validation Error: Competition name and categoryId are required.' },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const { data: existingRows } = await admin.from('competitions').select('id, code, name');
    const duplicate = findDuplicateCompetitionCode(existingRows || [], normalizedCode);
    if (duplicate) {
      return NextResponse.json(
        {
          error: `Duplicate Competition Code: "${normalizedCode}" is already assigned to "${duplicate.name}".`,
        },
        { status: 409 }
      );
    }

    const id =
      typeof body.id === 'string' && body.id.trim()
        ? body.id.trim()
        : 'cmp-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
    const now = new Date().toISOString();

    const { data: inserted, error } = await admin
      .from('competitions')
      .insert({
        id,
        code: normalizedCode,
        name,
        category_id: categoryId,
        category_name: String(body.categoryName || ''),
        type: body.type === 'GROUP' ? 'GROUP' : 'SOLO',
        performance_mode: body.performanceMode === 'OFF_STAGE' ? 'OFF_STAGE' : 'STAGE',
        group_size:
          body.type === 'GROUP' && Number.isFinite(Number(body.groupSize))
            ? Number(body.groupSize)
            : null,
        stage_id: typeof body.stageId === 'string' && body.stageId.trim() ? body.stageId.trim() : null,
        stage_name: String(body.stageName || ''),
        assigned_judges: (Array.isArray(body.assignedJudges) ? body.assignedJudges : []) as NonNullable<Json>,
        status: (typeof body.status === 'string' ? body.status : 'SCHEDULED') as
          | 'SCHEDULED'
          | 'IN_PROGRESS'
          | 'MARKS_ENTERED'
          | 'PUBLISHED',
        schedule_status: (typeof body.scheduleStatus === 'string' ? body.scheduleStatus : 'SCHEDULED') as
          | 'SCHEDULED'
          | 'LIVE'
          | 'COMPLETED',
        date: String(body.date || ''),
        time_slot: String(body.timeSlot || ''),
        configured_duration_minutes:
          body.configuredDurationMinutes !== undefined &&
          body.configuredDurationMinutes !== null &&
          String(body.configuredDurationMinutes).trim() !== '' &&
          Number.isFinite(Number(body.configuredDurationMinutes)) &&
          Number(body.configuredDurationMinutes) >= 5
            ? Math.round(Number(body.configuredDurationMinutes))
            : null,
        duration_minutes: Math.max(
          5,
          Number(body.configuredDurationMinutes) || Number(body.durationMinutes) || 60
        ),
        max_entries_per_team: Math.max(1, Number(body.maxEntriesPerTeam) || 1),
        criteria: (Array.isArray(body.criteria) ? body.criteria : []) as NonNullable<Json>,
        created_at: now,
        updated_at: now,
      })
      .select('*')
      .single();

    if (error || !inserted) {
      throw new Error(`Database Error creating competition: ${error?.message || 'unknown error'}`);
    }

    return NextResponse.json(
      { success: true, competition: { ...rowToCompetitionRecord(inserted), entriesCount: 0 } },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
