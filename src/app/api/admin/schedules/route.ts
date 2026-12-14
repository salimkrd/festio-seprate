import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { rowToScheduleRecord } from '@/lib/supabase/mappers';
import { AuthService } from '@/services/authService';
import { handleApiError } from '@/lib/apiErrorHelper';

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized: Missing authentication token.' }, { status: 401 });
    }
    await AuthService.assertAdmin(token);

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const competitionId = typeof body.competitionId === 'string' ? body.competitionId.trim() : '';
    if (!competitionId) {
      return NextResponse.json({ error: 'Validation Error: competitionId is required.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });

    const id =
      typeof body.id === 'string' && body.id.trim()
        ? body.id.trim()
        : 'sch-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
    const now = new Date().toISOString();

    const { data: inserted, error } = await admin
      .from('schedules')
      .insert({
        id,
        competition_id: competitionId,
        competition_name: String(body.competitionName || ''),
        category_name: String(body.categoryName || ''),
        type: body.type === 'GROUP' ? 'GROUP' : 'SOLO',
        stage_id: typeof body.stageId === 'string' && body.stageId.trim() ? body.stageId.trim() : null,
        stage_name: String(body.stageName || ''),
        date: String(body.date || ''),
        start_time: String(body.startTime || ''),
        end_time: String(body.endTime || ''),
        status: (['SCHEDULED', 'LIVE', 'COMPLETED', 'DELAYED'].includes(String(body.status))
          ? String(body.status)
          : 'SCHEDULED') as 'SCHEDULED' | 'LIVE' | 'COMPLETED' | 'DELAYED',
        created_at: now,
        updated_at: now,
      })
      .select('*')
      .single();

    if (error || !inserted) throw new Error(error?.message || 'Failed to create schedule slot.');
    return NextResponse.json({ success: true, schedule: rowToScheduleRecord(inserted) }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
