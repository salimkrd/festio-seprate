import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { rowToStageRecord } from '@/lib/supabase/mappers';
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

    const patch: Database['public']['Tables']['stages']['Update'] = {
      updated_at: new Date().toISOString(),
    };
    if (body.code !== undefined) patch.code = String(body.code).trim().toUpperCase();
    if (body.name !== undefined) patch.name = String(body.name).trim();
    if (body.venue !== undefined) patch.venue = String(body.venue);
    if (body.stageMode !== undefined) {
      patch.stage_mode = (['STAGE', 'OFF_STAGE', 'BOTH'].includes(String(body.stageMode))
        ? String(body.stageMode)
        : 'BOTH') as 'STAGE' | 'OFF_STAGE' | 'BOTH';
    }
    if (body.capacity !== undefined) patch.capacity = Math.max(0, Number(body.capacity) || 0);
    if (body.managerName !== undefined) patch.manager_name = String(body.managerName);
    if (body.managerPhone !== undefined) patch.manager_phone = String(body.managerPhone);
    if (body.audioVisualStatus !== undefined) patch.audio_visual_status = String(body.audioVisualStatus);
    if (body.currentEvent !== undefined) patch.current_event = body.currentEvent ? String(body.currentEvent) : null;
    if (body.nextEvent !== undefined) patch.next_event = body.nextEvent ? String(body.nextEvent) : null;

    const { data: updated, error } = await admin
      .from('stages')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();
    if (error || !updated) throw new Error(error?.message || 'Stage not found.');
    return NextResponse.json({ success: true, stage: rowToStageRecord(updated) }, { status: 200 });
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

    const { error } = await admin.from('stages').delete().eq('id', id);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, deletedStageId: id }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
