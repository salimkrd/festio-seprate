import { randomUUID } from 'crypto';
import { AuthService } from '@/services/authService';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { rowToCategoryRecord, rowToParticipantRecord } from '@/lib/supabase/mappers';
import { isParticipantEligibleForCategory } from '@/domain/eligibility';
import { resolveMaxEntriesPerTeam } from '@/domain/competitionQuota';
import { Category, Participant } from '@/types/fest';
import { FirestoreRegistration } from '@/types/firestore';
import type { Json } from '@/types/supabase';

type RegistrationStatus = 'APPROVED' | 'PENDING' | 'REJECTED' | 'CANCELLED';

function extractRegistrationParticipantIds(data: Record<string, unknown>): string[] {
  const leaderOrSolo =
    typeof data.participantId === 'string' && data.participantId.trim()
      ? data.participantId.trim()
      : typeof data.groupLeaderId === 'string' && data.groupLeaderId.trim()
        ? data.groupLeaderId.trim()
        : '';
  const groupMembers = Array.isArray(data.groupMembers) ? data.groupMembers : [];
  const groupMemberIds = Array.isArray(data.groupMemberIds) ? data.groupMemberIds : [];
  return Array.from(
    new Set(
      [leaderOrSolo, ...groupMembers, ...groupMemberIds]
        .map((value) => (typeof value === 'string' ? value.trim() : ''))
        .filter(Boolean)
    )
  );
}

function registrationHasParticipant(data: Record<string, unknown>, participantId: string): boolean {
  return (
    data.participantId === participantId ||
    data.groupLeaderId === participantId ||
    (Array.isArray(data.groupMembers) && data.groupMembers.includes(participantId)) ||
    (Array.isArray(data.groupMemberIds) && data.groupMemberIds.includes(participantId))
  );
}

function assertThemeRegistrationUnlocked(
  themeValue: unknown,
  action: 'add' | 'modify' | 'cancel'
): void {
  const obj =
    themeValue && typeof themeValue === 'object' && !Array.isArray(themeValue)
      ? (themeValue as Record<string, unknown>)
      : null;
  if (obj?.registrationLocked === true) {
    const detail =
      action === 'add'
        ? 'add new entries'
        : action === 'cancel'
          ? 'cancel or revoke entries'
          : 'modify entries';
    throw new Error(
      `Registration Locked: Competition registration is currently locked for this festival. Unlock registration in Admin settings to ${detail}.`
    );
  }
}

interface CreateRegistrationInput {
  competitionId: string;
  participantId?: string;
  participantIds?: string[];
  participantName?: string;
  groupMembers?: string[];
  groupMemberIds?: string[];
  groupLeaderId?: string;
  groupLeaderIds?: string[];
}

export class RegistrationService {
  static async createForTeam(
    idToken: string,
    teamId: string,
    input: CreateRegistrationInput,
    scopeOverride?: unknown
  ): Promise<FirestoreRegistration> {
    const registrations = await this.createManyForTeam(idToken, teamId, input, scopeOverride);
    return registrations[0];
  }

  static async createManyForTeam(
    idToken: string,
    teamId: string,
    input: CreateRegistrationInput,
    _scopeOverride?: unknown
  ): Promise<FirestoreRegistration[]> {
    await AuthService.assertTeamManager(idToken, teamId);

    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Unavailable: Cannot register for a competition.');
    if (!teamId || !input.competitionId) {
      throw new Error('Validation Error: Team and competition are required.');
    }

    const selectedIds = Array.from(
      new Set(
        (input.groupLeaderIds?.length
          ? input.groupLeaderIds
          : input.participantIds?.length
            ? input.participantIds
            : [input.groupLeaderId || input.participantId || '']
        )
          .map((id) => (typeof id === 'string' ? id.trim() : ''))
          .filter(Boolean)
      )
    );

    if (selectedIds.length === 0) {
      throw new Error('Validation Error: Select at least one contestant or group leader.');
    }
    if (selectedIds.length > 100) {
      throw new Error('Validation Error: You can submit up to 100 entries at a time.');
    }

    const [
      { data: teamRow },
      { data: competitionRow },
      { data: existingRegRows },
      { data: themeRow },
      { data: allCatRows },
    ] = await Promise.all([
      admin.from('teams').select('*').eq('id', teamId).maybeSingle(),
      admin.from('competitions').select('*').eq('id', input.competitionId).maybeSingle(),
      admin.from('registrations').select('*').eq('competition_id', input.competitionId),
      admin.from('settings').select('value').eq('key', 'publicTheme').maybeSingle(),
      admin.from('categories').select('*'),
    ]);

    assertThemeRegistrationUnlocked(themeRow?.value, 'add');

    if (!teamRow || teamRow.status === 'DISABLED') {
      throw new Error('Validation Error: The assigned team is unavailable.');
    }
    if (!competitionRow) {
      throw new Error('Validation Error: The selected competition does not exist.');
    }

    const allCategories = (allCatRows || []).map(
      (c) => ({ id: c.id, ...rowToCategoryRecord(c) }) as Category
    );
    const category = allCategories.find((c) => c.id === competitionRow.category_id);
    if (!category || category.status === 'INACTIVE') {
      throw new Error('Validation Error: The competition category is not active.');
    }

    const isGroup = competitionRow.type === 'GROUP';
    if (isGroup && (!Number.isInteger(competitionRow.group_size) || (competitionRow.group_size || 0) < 2)) {
      throw new Error('Validation Error: Set a valid Members Per Group value (minimum 2) in the competition first.');
    }
    if (!isGroup && input.groupLeaderIds?.length) {
      throw new Error('Validation Error: Group leaders can only be selected for group competitions.');
    }

    const memberIds = Array.from(
      new Set(
        (input.groupMemberIds || [])
          .map((id) => (typeof id === 'string' ? id.trim() : ''))
          .filter(Boolean)
      )
    );

    if (isGroup && input.groupMemberIds !== undefined) {
      if (selectedIds.length !== 1) {
        throw new Error('Validation Error: Register one group at a time and choose exactly one group leader.');
      }
      if (memberIds.length !== Number(competitionRow.group_size) - 1) {
        throw new Error(
          `Validation Error: This group requires exactly ${Number(competitionRow.group_size) - 1} additional member(s).`
        );
      }
      if (memberIds.some((id) => selectedIds.includes(id))) {
        throw new Error('Validation Error: The group leader cannot also be selected as an additional member.');
      }
    } else if (!isGroup && memberIds.length > 0) {
      throw new Error('Validation Error: Additional group members can only be selected for group competitions.');
    }

    const allSelectedIds = Array.from(new Set([...selectedIds, ...memberIds]));
    if (allSelectedIds.length !== selectedIds.length + memberIds.length) {
      throw new Error('Validation Error: A participant cannot be selected more than once in the same group.');
    }

    const { data: participantRows } = await admin
      .from('participants')
      .select('*')
      .in('id', allSelectedIds);

    const participantById = new Map((participantRows || []).map((p) => [p.id, p]));
    const allParticipants: Participant[] = allSelectedIds.map((id) => {
      const row = participantById.get(id);
      if (!row) {
        throw new Error('Validation Error: A selected participant does not exist.');
      }
      const participant = rowToParticipantRecord(row) as unknown as Participant;
      if (participant.teamId !== teamId) {
        throw new Error('Unauthorized: Participants must belong to the current team.');
      }
      if (!isParticipantEligibleForCategory(participant, category, allCategories)) {
        throw new Error(`Validation Error: Participant "${participant.name}" is not eligible for ${category.name}.`);
      }
      return participant;
    });

    const participants = allParticipants.filter((p) => selectedIds.includes(p.id));
    const groupMembers = allParticipants.filter((p) => memberIds.includes(p.id));

    const currentTeamEntries = (existingRegRows || []).filter((r) => r.team_id === teamId);
    const activeTeamEntries = currentTeamEntries.filter(
      (r) => r.status !== 'REJECTED' && r.status !== 'CANCELLED'
    );
    const maximumEntries = resolveMaxEntriesPerTeam({
      maxEntriesPerTeam: competitionRow.max_entries_per_team,
    });
    if (activeTeamEntries.length + selectedIds.length > maximumEntries) {
      throw new Error(
        `Validation Error: This team can register up to ${maximumEntries} entr${maximumEntries === 1 ? 'y' : 'ies'} for this competition; ${activeTeamEntries.length} already registered.`
      );
    }

    if (!isGroup) {
      const alreadyRegistered = selectedIds.filter((id) =>
        activeTeamEntries.some((r) => {
          const gMembers = Array.isArray(r.group_members) ? (r.group_members as string[]) : [];
          const gIds = Array.isArray(r.group_member_ids) ? (r.group_member_ids as string[]) : [];
          return (
            r.participant_id === id ||
            r.group_leader_id === id ||
            gMembers.includes(id) ||
            gIds.includes(id)
          );
        })
      );
      if (alreadyRegistered.length) {
        const names = participants
          .filter((p) => alreadyRegistered.includes(p.id))
          .map((p) => p.name)
          .join(', ');
        throw new Error(`Validation Error: Already registered: ${names}.`);
      }
    } else {
      const existingLeaderIds = new Set<string>();
      for (const r of activeTeamEntries) {
        if (r.group_leader_id) existingLeaderIds.add(r.group_leader_id);
        if (r.participant_id) existingLeaderIds.add(r.participant_id);
        if (Array.isArray(r.group_member_ids)) {
          for (const memberId of r.group_member_ids) {
            if (typeof memberId === 'string') existingLeaderIds.add(memberId);
          }
        }
        if (Array.isArray(r.group_members)) {
          for (const memberId of r.group_members) {
            if (typeof memberId === 'string') existingLeaderIds.add(memberId);
          }
        }
      }
      const duplicates = allParticipants.filter((p) => existingLeaderIds.has(p.id));
      if (duplicates.length) {
        throw new Error(
          `Validation Error: Already registered as a group leader or legacy group member: ${duplicates.map((p) => p.name).join(', ')}.`
        );
      }
    }

    // Ensure counter is initialized at least at existing max REG-xxxx
    const { data: counterRow } = await admin
      .from('system_counters')
      .select('value')
      .eq('id', 'registrationCode')
      .maybeSingle();

    if (!counterRow || Number(counterRow.value) < 8820) {
      const { data: allRegCodes } = await admin.from('registrations').select('code');
      const maxCode = (allRegCodes || []).reduce((maximum, row) => {
        const match = /^REG-(\d+)$/.exec(String(row.code || ''));
        return match ? Math.max(maximum, Number(match[1])) : maximum;
      }, 8820);
      await admin.from('system_counters').upsert({
        id: 'registrationCode',
        value: maxCode,
        updated_at: new Date().toISOString(),
      });
    }

    const now = new Date().toISOString();
    const registrations: FirestoreRegistration[] = [];

    for (const participant of participants) {
      const registrationId = `reg-${randomUUID()}`;
      const { data: nextCodeNum, error: rpcErr } = await admin.rpc('allocate_system_counter', {
        p_counter_id: 'registrationCode',
        p_default_start: 8821,
      });
      if (rpcErr || typeof nextCodeNum !== 'number') {
        throw new Error(`Unable to allocate registration code: ${rpcErr?.message || 'RPC error'}`);
      }

      const regObj: FirestoreRegistration = {
        id: registrationId,
        code: `REG-${nextCodeNum}`,
        participantId: isGroup ? undefined : participant.id,
        participantName: isGroup ? `${participant.name} & Team` : participant.name,
        teamId,
        teamCode: teamRow.code || '',
        teamName: teamRow.name || '',
        categoryId: competitionRow.category_id,
        categoryName: competitionRow.category_name || category.name,
        competitionId: input.competitionId,
        competitionName: competitionRow.name || '',
        type: isGroup ? 'GROUP' : 'SOLO',
        chestNumber: isGroup
          ? `GRP-${teamRow.code || teamId}-${registrationId.slice(-6)}`
          : participant.bib,
        status: 'APPROVED',
        groupLeaderId: isGroup ? participant.id : undefined,
        groupSize: isGroup ? competitionRow.group_size ?? undefined : undefined,
        groupMemberIds: isGroup ? groupMembers.map((m) => m.id) : undefined,
        groupMemberSnapshots: isGroup
          ? groupMembers.map((m) => ({ id: m.id, name: m.name, bib: m.bib || '' }))
          : undefined,
        groupMembers: undefined,
        registeredAt: now,
      };
      registrations.push(regObj);
    }

    const insertRows = registrations.map((r) => ({
      id: r.id,
      code: r.code,
      participant_id: r.participantId ?? null,
      participant_name: r.participantName,
      team_id: r.teamId,
      team_code: r.teamCode,
      team_name: r.teamName,
      category_id: r.categoryId,
      category_name: r.categoryName,
      competition_id: r.competitionId,
      competition_name: r.competitionName,
      type: r.type,
      chest_number: r.chestNumber,
      status: r.status,
      group_members: (r.groupMembers ?? []) as NonNullable<Json>,
      group_member_ids: (r.groupMemberIds ?? []) as NonNullable<Json>,
      group_member_snapshots: (r.groupMemberSnapshots ?? []) as NonNullable<Json>,
      group_leader_id: r.groupLeaderId ?? null,
      group_size: r.groupSize ?? null,
      registered_at: r.registeredAt,
    }));

    const { error: insErr } = await admin.from('registrations').insert(insertRows);
    if (insErr) {
      throw new Error(`Unable to save registrations: ${insErr.message}`);
    }

    for (const participant of allParticipants) {
      const currentEvents = Array.isArray(participant.registeredEventIds)
        ? participant.registeredEventIds
        : [];
      await admin
        .from('participants')
        .update({
          registered_event_ids: Array.from(new Set([...currentEvents, input.competitionId])) as NonNullable<Json>,
          updated_at: now,
        })
        .eq('id', participant.id);
    }

    return registrations;
  }

  static async getLockedRegistrationIds(idToken: string, _scopeOverride?: unknown): Promise<string[]> {
    const caller = await AuthService.verifySession(idToken);
    if (!['ADMIN', 'SUPER_ADMIN', 'GREEN_ROOM_STAFF', 'TEAM_MANAGER'].includes(caller.role)) {
      throw new Error('Unauthorized: Insufficient permissions to inspect registration lock state.');
    }
    const admin = getSupabaseAdmin();
    if (!admin) return [];

    let query = admin.from('green_room_assignments').select('registration_id');
    let reportQuery = admin.from('green_room_reports').select('registration_id').eq('report_status', 'REPORTED');
    if (caller.role === 'TEAM_MANAGER') {
      if (!caller.teamId) return [];
      query = query.eq('team_id', caller.teamId);
      reportQuery = reportQuery.eq('team_id', caller.teamId);
    }

    const [{ data }, { data: reportData }] = await Promise.all([query, reportQuery]);
    const ids = new Set<string>();
    (data || []).forEach((row) => {
      if (row.registration_id) ids.add(row.registration_id);
    });
    (reportData || []).forEach((row) => {
      if (row.registration_id) ids.add(row.registration_id);
    });
    return Array.from(ids);
  }

  static async deleteRegistration(
    idToken: string,
    registrationId: string,
    _scopeOverride?: unknown
  ): Promise<{
    deleted: boolean;
    registrationId: string;
    competitionId?: string;
    wasApproved?: boolean;
    affectedParticipantIds?: string[];
  }> {
    const caller = await AuthService.verifySession(idToken);
    if (!['ADMIN', 'SUPER_ADMIN', 'TEAM_MANAGER'].includes(caller.role)) {
      throw new Error('Unauthorized: Only administrators or assigned team managers can delete registrations.');
    }

    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Unavailable: Cannot delete registration.');
    if (!registrationId?.trim()) {
      throw new Error('Validation Error: registrationId is required.');
    }

    const [{ data: regRow }, { data: themeRow }] = await Promise.all([
      admin.from('registrations').select('*').eq('id', registrationId).maybeSingle(),
      admin.from('settings').select('value').eq('key', 'publicTheme').maybeSingle(),
    ]);

    assertThemeRegistrationUnlocked(themeRow?.value, 'cancel');
    if (!regRow) {
      return { deleted: false, registrationId };
    }

    const teamId = String(regRow.team_id || '').trim();
    if (caller.role === 'TEAM_MANAGER') {
      if (!caller.teamId || caller.teamId !== teamId) {
        throw new Error('Unauthorized: Cross-team access denied while deleting registration.');
      }
      const { data: teamRow } = await admin
        .from('teams')
        .select('status')
        .eq('id', teamId)
        .maybeSingle();
      if (teamRow?.status === 'DISABLED') {
        throw new Error('Unauthorized: Team contingent is currently disabled by fest administration.');
      }
    }

    const targetCompId = String(regRow.competition_id || '').trim();
    const wasApproved = regRow.status === 'APPROVED' || !regRow.status;
    const affectedParticipantIds = extractRegistrationParticipantIds({
      participantId: regRow.participant_id,
      groupLeaderId: regRow.group_leader_id,
      groupMembers: regRow.group_members,
      groupMemberIds: regRow.group_member_ids,
    });

    const [{ data: grRows }, { data: reportRows }, { data: resultRows }, { data: compRegRows }] = await Promise.all([
      admin
        .from('green_room_assignments')
        .select('code_letter')
        .eq('registration_id', registrationId)
        .limit(1),
      admin
        .from('green_room_reports')
        .select('report_status')
        .eq('registration_id', registrationId)
        .eq('report_status', 'REPORTED')
        .limit(1),
      targetCompId
        ? admin.from('results').select('ranks').eq('competition_id', targetCompId)
        : Promise.resolve({ data: [] as Array<{ ranks: Json }> }),
      targetCompId
        ? admin.from('registrations').select('*').eq('competition_id', targetCompId)
        : Promise.resolve({ data: [] }),
    ]);

    if (grRows && grRows.length > 0) {
      const codeLetter = String(grRows[0].code_letter || '').trim();
      throw new Error(
        `Validation Error: Cannot delete registration "${regRow.code || registrationId}" because it is already assigned in the Green Room${codeLetter ? ` (Code Letter ${codeLetter})` : ''}.`
      );
    }
    if (reportRows && reportRows.length > 0) {
      throw new Error(
        `Validation Error: Cannot delete registration "${regRow.code || registrationId}" because it is already marked Reported in the Green Room.`
      );
    }

    const referencedInResult = (resultRows || []).some((row) => {
      const ranks = row.ranks;
      return (
        Array.isArray(ranks) &&
        ranks.some(
          (rank) =>
            Boolean(rank && typeof rank === 'object' && (rank as Record<string, unknown>).registrationId === registrationId)
        )
      );
    });
    if (referencedInResult) {
      throw new Error(
        `Validation Error: Cannot delete registration "${regRow.code || registrationId}" because competition results already reference it.`
      );
    }

    const otherActiveCompRegs = (compRegRows || [])
      .filter((r) => r.id !== registrationId && r.status !== 'REJECTED' && r.status !== 'CANCELLED')
      .map((r) => ({
        participantId: r.participant_id,
        groupLeaderId: r.group_leader_id,
        groupMembers: r.group_members,
        groupMemberIds: r.group_member_ids,
      }));

    await admin.from('registrations').delete().eq('id', registrationId);

    if (targetCompId && affectedParticipantIds.length > 0) {
      const { data: partRows } = await admin
        .from('participants')
        .select('id, registered_event_ids')
        .in('id', affectedParticipantIds);

      for (const p of partRows || []) {
        const hasOtherActive = otherActiveCompRegs.some((other) => registrationHasParticipant(other, p.id));
        if (!hasOtherActive) {
          const existingEvents = Array.isArray(p.registered_event_ids)
            ? (p.registered_event_ids as string[])
            : [];
          await admin
            .from('participants')
            .update({
              registered_event_ids: existingEvents.filter((eId) => eId !== targetCompId) as NonNullable<Json>,
            })
            .eq('id', p.id);
        }
      }
    }

    return {
      deleted: true,
      registrationId,
      competitionId: targetCompId || undefined,
      wasApproved,
      affectedParticipantIds,
    };
  }

  static async updateRegistrationStatus(
    idToken: string,
    registrationId: string,
    status: RegistrationStatus,
    _scopeOverride?: unknown
  ): Promise<{
    registrationId: string;
    status: RegistrationStatus;
    competitionId?: string;
    prevStatus?: string;
    affectedParticipantIds?: string[];
  }> {
    await AuthService.assertAdmin(idToken);
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Unavailable: Cannot update registration status.');
    if (!registrationId?.trim()) {
      throw new Error('Validation Error: registrationId is required.');
    }

    const [{ data: regRow }, { data: themeRow }] = await Promise.all([
      admin.from('registrations').select('*').eq('id', registrationId).maybeSingle(),
      admin.from('settings').select('value').eq('key', 'publicTheme').maybeSingle(),
    ]);

    assertThemeRegistrationUnlocked(themeRow?.value, 'modify');
    if (!regRow) {
      throw new Error(`Validation Error: Registration "${registrationId}" was not found.`);
    }

    const prevStatus = String(regRow.status || 'PENDING');
    const targetCompId = String(regRow.competition_id || '').trim();
    const affectedParticipantIds = extractRegistrationParticipantIds({
      participantId: regRow.participant_id,
      groupLeaderId: regRow.group_leader_id,
      groupMembers: regRow.group_members,
      groupMemberIds: regRow.group_member_ids,
    });

    if (prevStatus === status) {
      return {
        registrationId,
        status,
        competitionId: targetCompId || undefined,
        prevStatus,
        affectedParticipantIds,
      };
    }

    const wasActive = prevStatus !== 'REJECTED' && prevStatus !== 'CANCELLED';
    const willBeActive = status !== 'REJECTED' && status !== 'CANCELLED';

    const [{ data: grRows }, { data: compRegRows }, { data: compRow }] = await Promise.all([
      status !== 'APPROVED'
        ? admin.from('green_room_assignments').select('code_letter').eq('registration_id', registrationId).limit(1)
        : Promise.resolve({ data: [] as Array<{ code_letter: string }> }),
      targetCompId
        ? admin.from('registrations').select('*').eq('competition_id', targetCompId)
        : Promise.resolve({ data: [] }),
      targetCompId
        ? admin.from('competitions').select('max_entries_per_team').eq('id', targetCompId).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    if (status !== 'APPROVED' && grRows && grRows.length > 0) {
      const codeLetter = String(grRows[0].code_letter || '').trim();
      throw new Error(
        `Validation Error: Cannot change status to ${status} because this registration is already assigned in the Green Room${codeLetter ? ` (Code Letter ${codeLetter})` : ''}.`
      );
    }

    const otherActiveCompRegs = (compRegRows || [])
      .filter((r) => r.id !== registrationId && r.status !== 'REJECTED' && r.status !== 'CANCELLED')
      .map((r) => ({
        teamId: r.team_id,
        participantId: r.participant_id,
        groupLeaderId: r.group_leader_id,
        groupMembers: r.group_members,
        groupMemberIds: r.group_member_ids,
      }));

    if (!wasActive && willBeActive && targetCompId && compRow) {
      const targetTeamId = String(regRow.team_id || '');
      const maximumEntries = resolveMaxEntriesPerTeam({
        maxEntriesPerTeam: compRow.max_entries_per_team,
      });
      const activeTeamEntriesCount = otherActiveCompRegs.filter((d) => d.teamId === targetTeamId).length;
      if (targetTeamId && activeTeamEntriesCount >= maximumEntries) {
        throw new Error(
          `Validation Error: This team can register up to ${maximumEntries} entr${maximumEntries === 1 ? 'y' : 'ies'} for this competition; ${activeTeamEntriesCount} already active.`
        );
      }
    }

    await admin.from('registrations').update({ status }).eq('id', registrationId);

    if (targetCompId && affectedParticipantIds.length > 0) {
      const { data: partRows } = await admin
        .from('participants')
        .select('id, registered_event_ids')
        .in('id', affectedParticipantIds);

      for (const p of partRows || []) {
        const existingEvents = Array.isArray(p.registered_event_ids)
          ? (p.registered_event_ids as string[])
          : [];
        if (status === 'REJECTED' || status === 'CANCELLED') {
          const hasOtherActive = otherActiveCompRegs.some((other) => registrationHasParticipant(other, p.id));
          if (!hasOtherActive) {
            await admin
              .from('participants')
              .update({
                registered_event_ids: existingEvents.filter((eId) => eId !== targetCompId) as NonNullable<Json>,
              })
              .eq('id', p.id);
          }
        } else {
          await admin
            .from('participants')
            .update({
              registered_event_ids: Array.from(new Set([...existingEvents, targetCompId])) as NonNullable<Json>,
            })
            .eq('id', p.id);
        }
      }
    }

    return {
      registrationId,
      status,
      competitionId: targetCompId || undefined,
      prevStatus,
      affectedParticipantIds,
    };
  }
}
