import { randomUUID } from 'crypto';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import type { VerifiedUserContext } from '@/services/authService';
import {
  getKolkataDateInput,
  resolveCompetitionScheduleStatus,
  shouldScheduleBecomeLive,
} from '@/domain/scheduleStatus';
import type { Json } from '@/types/supabase';

export class CompetitionScheduleService {
  static async activateDueSlots(
    now: Date = new Date(),
    _scope?: unknown
  ): Promise<{
    checkedAt: string;
    activatedSlots: number;
    competitionsMarkedLive: number;
  }> {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Unavailable: Cannot synchronize competition schedules.');

    const nowMs = now.getTime();
    const nowIso = now.toISOString();
    const todayDate = getKolkataDateInput(now);

    const { data: dueSlots } = await admin
      .from('schedules')
      .select('*')
      .eq('date', todayDate);

    const dueCompetitionIds = new Set<string>();
    const liveSlotCompetitionIds = new Set<string>();

    for (const slot of dueSlots || []) {
      const compId = String(slot.competition_id || '').trim();
      if (!compId) continue;
      const slotStatus = String(slot.status || '');
      if (
        shouldScheduleBecomeLive(
          {
            date: String(slot.date || ''),
            startTime: String(slot.start_time || ''),
            status: slotStatus,
          },
          nowMs
        )
      ) {
        dueCompetitionIds.add(compId);
      } else if (slotStatus === 'LIVE') {
        liveSlotCompetitionIds.add(compId);
      }
    }

    const unverifiedLiveIds = Array.from(liveSlotCompetitionIds).filter(
      (id) => !dueCompetitionIds.has(id)
    );
    if (unverifiedLiveIds.length > 0) {
      const { data: compRows } = await admin
        .from('competitions')
        .select('id, schedule_status')
        .in('id', unverifiedLiveIds);
      for (const comp of compRows || []) {
        if (comp.schedule_status !== 'LIVE' && comp.schedule_status !== 'COMPLETED') {
          dueCompetitionIds.add(comp.id);
        }
      }
    }

    let activatedSlots = 0;
    let competitionsMarkedLive = 0;

    for (const competitionId of dueCompetitionIds) {
      const [{ data: comp }, { data: slots }] = await Promise.all([
        admin.from('competitions').select('*').eq('id', competitionId).maybeSingle(),
        admin.from('schedules').select('*').eq('competition_id', competitionId),
      ]);

      if (!comp || comp.schedule_status === 'COMPLETED') continue;

      let activated = 0;
      const projectedStatuses: string[] = [];
      const toActivateIds: string[] = [];

      for (const slot of slots || []) {
        if (
          shouldScheduleBecomeLive(
            {
              date: String(slot.date || ''),
              startTime: String(slot.start_time || ''),
              status: String(slot.status || ''),
            },
            nowMs
          )
        ) {
          toActivateIds.push(slot.id);
          projectedStatuses.push('LIVE');
          activated += 1;
        } else {
          projectedStatuses.push(String(slot.status || 'SCHEDULED'));
        }
      }

      if (toActivateIds.length > 0) {
        await admin
          .from('schedules')
          .update({ status: 'LIVE', updated_at: nowIso })
          .in('id', toActivateIds);
      }

      const nextStatus = resolveCompetitionScheduleStatus(projectedStatuses);
      const markedLive = nextStatus === 'LIVE' && comp.schedule_status !== 'LIVE';
      if (nextStatus !== comp.schedule_status && nextStatus !== 'COMPLETED') {
        await admin
          .from('competitions')
          .update({
            schedule_status: nextStatus,
            ...(nextStatus === 'LIVE' && !comp.schedule_started_at
              ? { schedule_started_at: nowIso }
              : {}),
            updated_at: nowIso,
          })
          .eq('id', competitionId);
      }

      activatedSlots += activated;
      if (markedLive) competitionsMarkedLive += 1;
    }

    return { checkedAt: nowIso, activatedSlots, competitionsMarkedLive };
  }

  static async completeCompetition(
    competitionId: string,
    operator: VerifiedUserContext,
    _scope?: unknown
  ): Promise<{
    competitionId: string;
    scheduleStatus: 'COMPLETED';
    completedAt: string;
    completedSlots: number;
    alreadyCompleted: boolean;
  }> {
    if (!competitionId || typeof competitionId !== 'string') {
      throw new Error('Validation Error: competitionId is required.');
    }

    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Unavailable: Cannot complete the competition.');

    const now = new Date().toISOString();
    const [{ data: comp }, { data: slots }] = await Promise.all([
      admin.from('competitions').select('*').eq('id', competitionId).maybeSingle(),
      admin.from('schedules').select('*').eq('competition_id', competitionId),
    ]);

    if (!comp) {
      throw new Error(`Not Found: Competition "${competitionId}" does not exist.`);
    }
    if (!slots || slots.length === 0) {
      throw new Error('Validation Error: Add a schedule slot before confirming this competition as completed.');
    }

    const allCompleted = slots.every((s) => s.status === 'COMPLETED');
    if (comp.schedule_status === 'COMPLETED' && allCompleted) {
      return {
        competitionId,
        scheduleStatus: 'COMPLETED',
        completedAt: comp.schedule_completed_at || now,
        completedSlots: slots.length,
        alreadyCompleted: true,
      };
    }

    const pendingSlotIds = slots.filter((s) => s.status !== 'COMPLETED').map((s) => s.id);
    if (pendingSlotIds.length > 0) {
      await admin
        .from('schedules')
        .update({ status: 'COMPLETED', updated_at: now })
        .in('id', pendingSlotIds);
    }

    await admin
      .from('competitions')
      .update({
        schedule_status: 'COMPLETED',
        schedule_completed_at: now,
        schedule_completed_by: operator.uid,
        updated_at: now,
      })
      .eq('id', competitionId);

    await admin.from('audit_logs').insert({
      id: randomUUID(),
      action: 'COMPETITION_MARKED_COMPLETED',
      actor_id: operator.uid,
      actor_email: operator.email,
      actor_role: operator.role,
      target_collection: 'competitions',
      target_doc_id: competitionId,
      details: {
        competitionCode: comp.code || '',
        competitionName: comp.name || '',
        previousScheduleStatus: comp.schedule_status || 'SCHEDULED',
        previousSlotStatuses: slots.map((s) => ({
          slotId: s.id,
          status: String(s.status || 'SCHEDULED'),
        })),
        completedSlots: slots.length,
      } as NonNullable<Json>,
      timestamp: now,
    });

    return {
      competitionId,
      scheduleStatus: 'COMPLETED',
      completedAt: now,
      completedSlots: slots.length,
      alreadyCompleted: false,
    };
  }

  static async reopenCompetition(
    competitionId: string,
    operator: VerifiedUserContext,
    _scope?: unknown
  ): Promise<{
    competitionId: string;
    scheduleStatus: 'SCHEDULED' | 'LIVE';
    restoredSlots: number;
    restoredAt: string;
  }> {
    if (!competitionId || typeof competitionId !== 'string') {
      throw new Error('Validation Error: competitionId is required.');
    }

    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Unavailable: Cannot reopen the competition.');

    const now = new Date().toISOString();
    const [{ data: comp }, { data: slots }, { data: audits }] = await Promise.all([
      admin.from('competitions').select('*').eq('id', competitionId).maybeSingle(),
      admin.from('schedules').select('*').eq('competition_id', competitionId),
      admin
        .from('audit_logs')
        .select('*')
        .eq('target_doc_id', competitionId)
        .eq('action', 'COMPETITION_MARKED_COMPLETED')
        .order('timestamp', { ascending: false }),
    ]);

    if (!comp) {
      throw new Error(`Not Found: Competition "${competitionId}" does not exist.`);
    }
    if (comp.schedule_status !== 'COMPLETED') {
      throw new Error('Conflict: This competition is not marked COMPLETED.');
    }
    if (!slots || slots.length === 0) {
      throw new Error('Validation Error: No schedule slots were found for this competition.');
    }

    const completionLog = (audits || []).find((row) => {
      const details = (row.details || {}) as Record<string, unknown>;
      return !details.revertedAt;
    });
    if (!completionLog) {
      throw new Error(
        'Conflict: No active completion audit record was found. Contact the Chief Admin before changing this competition.'
      );
    }

    const auditDetails = (completionLog.details || {}) as Record<string, unknown>;
    const previousSlotStatuses = Array.isArray(auditDetails.previousSlotStatuses)
      ? (auditDetails.previousSlotStatuses as Array<{ slotId: string; status: string }>)
      : [];
    const statusBySlotId = new Map(previousSlotStatuses.map((item) => [item.slotId, item.status]));
    const fallbackStatus = auditDetails.previousScheduleStatus === 'LIVE' ? 'LIVE' : 'SCHEDULED';

    for (const slot of slots) {
      const restoredStatus = statusBySlotId.get(slot.id) || fallbackStatus;
      if (restoredStatus !== 'LIVE' && restoredStatus !== 'SCHEDULED') {
        throw new Error(`Conflict: Invalid previous status recorded for schedule slot "${slot.id}".`);
      }
      await admin
        .from('schedules')
        .update({ status: restoredStatus, updated_at: now })
        .eq('id', slot.id);
    }

    const restoredStatuses = slots.map((s) => statusBySlotId.get(s.id) || fallbackStatus);
    const restoredCompetitionStatus: 'LIVE' | 'SCHEDULED' = restoredStatuses.some((s) => s === 'LIVE')
      ? 'LIVE'
      : 'SCHEDULED';

    await Promise.all([
      admin
        .from('competitions')
        .update({
          schedule_status: restoredCompetitionStatus,
          schedule_completed_at: null,
          schedule_completed_by: null,
          updated_at: now,
        })
        .eq('id', competitionId),
      admin
        .from('audit_logs')
        .update({
          details: {
            ...auditDetails,
            revertedAt: now,
            revertedBy: operator.uid,
            revertedByRole: operator.role,
          } as NonNullable<Json>,
        })
        .eq('id', completionLog.id),
      admin.from('audit_logs').insert({
        id: randomUUID(),
        action: 'COMPETITION_COMPLETION_REVERTED',
        actor_id: operator.uid,
        actor_email: operator.email,
        actor_role: operator.role,
        target_collection: 'competitions',
        target_doc_id: competitionId,
        details: {
          competitionCode: comp.code || '',
          competitionName: comp.name || '',
          restoredScheduleStatus: restoredCompetitionStatus,
          restoredSlots: slots.length,
          sourceCompletionAuditId: completionLog.id,
        } as NonNullable<Json>,
        timestamp: now,
      }),
    ]);

    return {
      competitionId,
      scheduleStatus: restoredCompetitionStatus,
      restoredSlots: slots.length,
      restoredAt: now,
    };
  }
}
