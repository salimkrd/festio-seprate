import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { rowToStageRecord } from '@/lib/supabase/mappers';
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
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    if (!name || !code) {
      return NextResponse.json({ error: 'Validation Error: Stage name and code are required.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });

    const id =
      typeof body.id === 'string' && body.id.trim()
        ? body.id.trim()
        : 'stg-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
    const now = new Date().toISOString();

    const { data: inserted, error } = await admin
      .from('stages')
      .insert({
        id,
        code,
        name,
        venue: String(body.venue || ''),
        stage_mode: (['STAGE', 'OFF_STAGE', 'BOTH'].includes(String(body.stageMode))
          ? String(body.stageMode)
          : 'BOTH') as 'STAGE' | 'OFF_STAGE' | 'BOTH',
        capacity: Math.max(0, Number(body.capacity) || 0),
        manager_name: String(body.managerName || ''),
        manager_phone: String(body.managerPhone || ''),
        audio_visual_status: (['OPERATIONAL', 'STANDBY', 'MAINTENANCE'].includes(String(body.audioVisualStatus))
          ? String(body.audioVisualStatus)
          : 'OPERATIONAL') as 'OPERATIONAL' | 'STANDBY' | 'MAINTENANCE',
        current_event: body.currentEvent ? String(body.currentEvent) : null,
        next_event: body.nextEvent ? String(body.nextEvent) : null,
        created_at: now,
        updated_at: now,
      })
      .select('*')
      .single();

    if (error || !inserted) throw new Error(error?.message || 'Failed to create stage.');
    return NextResponse.json({ success: true, stage: rowToStageRecord(inserted) }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
