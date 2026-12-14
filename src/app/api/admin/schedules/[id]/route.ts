import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { rowToScheduleRecord } from '@/lib/supabase/mappers';
import { AuthService } from '@/services/authService';
import { handleApiError } from '@/lib/apiErrorHelper';
import type { Database } from '@/types/supabase';

function extractToken(req: NextRequest): string {
  const authHeader = req.headers.get('authorization') || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const token = extractToken(req);
    if (!token) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    await AuthService.assertAdmin(token);

    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const admin = getSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });

    const patch: Database['public']['Tables']['schedules']['Update'] = {
      updated_at: new Date().toISOString(),
    };
    if (body.competitionId !== undefined) patch.competition_id = String(body.competitionId);
    if (body.competitionName !== undefined) patch.competition_name = String(body.competitionName);
    if (body.categoryName !== undefined) patch.category_name = String(body.categoryName);
    if (body.type !== undefined) patch.type = body.type === 'GROUP' ? 'GROUP' : 'SOLO';
    if (body.stageId !== undefined) {
      patch.stage_id = typeof body.stageId === 'string' && body.stageId.trim() ? body.stageId.trim() : null;
    }
    if (body.stageName !== undefined) patch.stage_name = String(body.stageName);
    if (body.date !== undefined) patch.date = String(body.date);
    if (body.startTime !== undefined) patch.start_time = String(body.startTime);
    if (body.endTime !== undefined) patch.end_time = String(body.endTime);
    if (body.status !== undefined) patch.status = String(body.status);

    const { data: updated, error } = await admin
      .from('schedules')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();
    if (error || !updated) throw new Error(error?.message || 'Schedule slot not found.');
    return NextResponse.json({ success: true, schedule: rowToScheduleRecord(updated) }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const token = extractToken(req);
    if (!token) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    await AuthService.assertAdmin(token);

    const { id } = await params;
    const admin = getSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });

    const { error } = await admin.from('schedules').delete().eq('id', id);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, deletedScheduleId: id }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
