import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { rowToCompetitionRecord, rowToScheduleRecord } from '@/lib/supabase/mappers';
import { parseScheduleTimeMinutes } from '@/domain/scheduleStatus';
import { AuthService } from '@/services/authService';
import { handleApiError } from '@/lib/apiErrorHelper';
import type { Database } from '@/types/supabase';

export const runtime = 'nodejs';

interface IncomingAutoSlot {
  competitionId: string;
  stageId: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes?: number;
  persistConfiguredDuration?: number | null;
}

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized: Missing authentication token.' }, { status: 401 });
    }
    await AuthService.assertAdmin(token);

    const body = (await req.json().catch(() => ({}))) as {
      date?: unknown;
      replaceExistingScheduledForSelected?: unknown;
      slots?: unknown;
      durationUpdates?: unknown;
    };

    const date = typeof body.date === 'string' ? body.date.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ error: 'Validation Error: Valid YYYY-MM-DD date is required.' }, { status: 400 });
    }

    const rawSlots = Array.isArray(body.slots) ? (body.slots as IncomingAutoSlot[]) : [];
    const durationUpdates =
      body.durationUpdates && typeof body.durationUpdates === 'object' && !Array.isArray(body.durationUpdates)
        ? (body.durationUpdates as Record<string, number | null>)
        : {};
    if (rawSlots.length === 0 && Object.keys(durationUpdates).length === 0) {
      return NextResponse.json({ error: 'Validation Error: No schedule slots provided to save.' }, { status: 400 });
    }

    const replaceExisting = body.replaceExistingScheduledForSelected !== false;

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const [{ data: compRows }, { data: stageRows }, { data: existingScheduleRows }] = await Promise.all([
      admin.from('competitions').select('*'),
      admin.from('stages').select('*'),
      admin.from('schedules').select('*').eq('date', date),
    ]);

    const compsById = new Map((compRows || []).map(c => [c.id, c]));
    const stagesById = new Map((stageRows || []).map(s => [s.id, s]));

    // Validate every slot cleanly before writing anything
    const validatedSlots: Array<{
      competitionId: string;
      stageId: string;
      date: string;
      startTime: string;
      endTime: string;
      startMin: number;
      endMin: number;
      durationMinutes: number;
      persistConfiguredDuration?: number | null;
    }> = [];

    const batchCompIds = new Set<string>();

    for (const raw of rawSlots) {
      const compId = String(raw.competitionId || '').trim();
      const stageId = String(raw.stageId || '').trim();
      const slotDate = String(raw.date || date).trim();
      const startTime = String(raw.startTime || '').trim();
      const endTime = String(raw.endTime || '').trim();
      const comp = compsById.get(compId);
      const stage = stagesById.get(stageId);

      if (!comp || !stage) {
        return NextResponse.json(
          { error: `Validation Error: Invalid competition or stage reference (${compId || 'unknown'}).` },
          { status: 400 }
        );
      }
      if (slotDate !== date) {
        return NextResponse.json(
          { error: 'Validation Error: All auto-scheduled slots in one batch must share the selected date.' },
          { status: 400 }
        );
      }
      const startMin = parseScheduleTimeMinutes(startTime);
      const endMin = parseScheduleTimeMinutes(endTime);
      if (startMin === null || endMin === null || endMin <= startMin) {
        return NextResponse.json(
          { error: `Validation Error: Invalid time range (${startTime} - ${endTime}) for "${comp.name}".` },
          { status: 400 }
        );
      }
      if (batchCompIds.has(compId)) {
        return NextResponse.json(
          { error: `Validation Error: Duplicate competition "${comp.name}" in batch payload.` },
          { status: 400 }
        );
      }
      batchCompIds.add(compId);

      validatedSlots.push({
        competitionId: compId,
        stageId,
        date: slotDate,
        startTime,
        endTime,
        startMin,
        endMin,
        durationMinutes: Math.max(5, Math.round(Number(raw.durationMinutes) || endMin - startMin)),
        persistConfiguredDuration: raw.persistConfiguredDuration,
      });
    }

    // Check against existing protected slots and non-replaced slots on the same date
    const activeExistingSlots = (existingScheduleRows || []).filter(existing => {
      const isProtected = existing.status === 'LIVE' || existing.status === 'COMPLETED';
      if (batchCompIds.has(existing.competition_id) && isProtected) {
        return true;
      }
      if (batchCompIds.has(existing.competition_id) && !isProtected && replaceExisting) {
        return false;
      }
      return true;
    });

    for (const slot of validatedSlots) {
      const protectedForComp = (existingScheduleRows || []).find(
        e => e.competition_id === slot.competitionId && (e.status === 'LIVE' || e.status === 'COMPLETED')
      );
      if (protectedForComp) {
        return NextResponse.json(
          {
            error: `Conflict: "${compsById.get(slot.competitionId)?.name}" already has a ${protectedForComp.status} slot on ${date}.`,
          },
          { status: 409 }
        );
      }

      // Check existing stage overlap
      for (const existing of activeExistingSlots) {
        if (existing.stage_id !== slot.stageId) continue;
        const exStart = parseScheduleTimeMinutes(existing.start_time);
        const exEnd = parseScheduleTimeMinutes(existing.end_time);
        if (exStart !== null && exEnd !== null && slot.startMin < exEnd && slot.endMin > exStart) {
          return NextResponse.json(
            {
              error: `Stage Conflict: "${stagesById.get(slot.stageId)?.name}" already has "${existing.competition_name}" (${existing.start_time} - ${existing.end_time}).`,
            },
            { status: 409 }
          );
        }
      }

      // Check intra-batch stage overlap
      for (const other of validatedSlots) {
        if (other.competitionId === slot.competitionId || other.stageId !== slot.stageId) continue;
        if (slot.startMin < other.endMin && slot.endMin > other.startMin) {
          return NextResponse.json(
            {
              error: `Stage Conflict: Overlapping times on "${stagesById.get(slot.stageId)?.name}" between "${compsById.get(slot.competitionId)?.name}" and "${compsById.get(other.competitionId)?.name}".`,
            },
            { status: 409 }
          );
        }
      }
    }

    const now = new Date().toISOString();

    // Remove existing replaceable SCHEDULED/DELAYED slots for the rescheduled competitions on this date
    const idsToDelete: string[] = [];
    if (replaceExisting && batchCompIds.size > 0) {
      for (const existing of existingScheduleRows || []) {
        if (
          batchCompIds.has(existing.competition_id) &&
          existing.status !== 'LIVE' &&
          existing.status !== 'COMPLETED'
        ) {
          idsToDelete.push(existing.id);
        }
      }
      if (idsToDelete.length > 0) {
        const { error: delErr } = await admin.from('schedules').delete().in('id', idsToDelete);
        if (delErr) throw new Error(delErr.message);
      }
    }

    // Insert new schedules
    let insertedRows: Array<Record<string, unknown>> = [];
    if (validatedSlots.length > 0) {
      const rowsToInsert = validatedSlots.map((slot, index) => {
        const comp = compsById.get(slot.competitionId)!;
        const stage = stagesById.get(slot.stageId)!;
        return {
          id: `sch-${Date.now().toString(36)}-${index.toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
          competition_id: comp.id,
          competition_name: comp.name,
          category_name: comp.category_name,
          type: (comp.type === 'GROUP' ? 'GROUP' : 'SOLO') as 'SOLO' | 'GROUP',
          stage_id: stage.id,
          stage_name: stage.name,
          date: slot.date,
          start_time: slot.startTime,
          end_time: slot.endTime,
          status: 'SCHEDULED' as const,
          created_at: now,
          updated_at: now,
        };
      });

      const { data: inserted, error: insErr } = await admin
        .from('schedules')
        .insert(rowsToInsert)
        .select('*');
      if (insErr) throw new Error(insErr.message);
      insertedRows = (inserted || []).map(rowToScheduleRecord);
    }

    // Sync competition stage/date/time_slot and any inline configured duration updates
    const updatedCompetitions: Array<Record<string, unknown>> = [];
    const compIdsToUpdate = new Set<string>([
      ...validatedSlots.map(s => s.competitionId),
      ...Object.keys(durationUpdates),
    ]);

    for (const compId of compIdsToUpdate) {
      const comp = compsById.get(compId);
      if (!comp) continue;
      const slot = validatedSlots.find(s => s.competitionId === compId);
      const explicitDuration =
        durationUpdates[compId] !== undefined
          ? durationUpdates[compId]
          : slot?.persistConfiguredDuration;

      const patch: Database['public']['Tables']['competitions']['Update'] = {
        updated_at: now,
      };

      if (slot) {
        const stage = stagesById.get(slot.stageId)!;
        patch.stage_id = stage.id;
        patch.stage_name = stage.name;
        patch.date = slot.date;
        patch.time_slot = `${slot.startTime} - ${slot.endTime}`;
      }

      if (explicitDuration !== undefined) {
        if (explicitDuration === null) {
          patch.configured_duration_minutes = null;
        } else if (Number.isFinite(Number(explicitDuration)) && Number(explicitDuration) >= 5) {
          const rounded = Math.round(Number(explicitDuration));
          patch.configured_duration_minutes = rounded;
          patch.duration_minutes = rounded;
        }
      }

      const { data: updatedComp, error: updErr } = await admin
        .from('competitions')
        .update(patch)
        .eq('id', compId)
        .select('*')
        .single();
      if (!updErr && updatedComp) {
        updatedCompetitions.push(rowToCompetitionRecord(updatedComp));
      }
    }

    return NextResponse.json(
      {
        success: true,
        deletedScheduleIds: idsToDelete,
        schedules: insertedRows,
        updatedCompetitions,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
