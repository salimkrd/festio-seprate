import { randomUUID } from 'crypto';
import { AuthService } from '@/services/authService';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { rowToCategoryRecord } from '@/lib/supabase/mappers';
import { FirestoreParticipant } from '@/types/firestore';
import { Category, Competition, Participant } from '@/types/fest';
import { isParticipantEligibleForCategory } from '@/domain/eligibility';
import {
  computeNextCategoryChestNumber,
  formatChestNumber,
  getParticipantChestCounterDocId,
  resolveCategoryChestStarts,
  type CategoryChestConfigLike,
} from '@/domain/chestNumbering';
import type { Database, Json } from '@/types/supabase';

export type NewParticipant = Pick<
  FirestoreParticipant,
  | 'name'
  | 'place'
  | 'email'
  | 'phone'
  | 'categoryId'
  | 'categoryName'
  | 'classGrade'
  | 'division'
  | 'dob'
  | 'photoUrl'
  | 'registeredEventIds'
> & { remarks?: string };

export class ParticipantService {
  static async createForTeam(
    idToken: string,
    teamId: string,
    input: NewParticipant,
    _scopeOverride?: unknown
  ): Promise<FirestoreParticipant> {
    await AuthService.assertTeamManager(idToken, teamId);

    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database Unavailable: Cannot register a participant.');
    }
    if (!teamId || !input.name?.trim() || !input.categoryId) {
      throw new Error('Validation Error: Team, participant name, and category are required.');
    }

    const counterId = getParticipantChestCounterDocId(input.categoryId);
    const [{ data: teamRow }, { data: categoryRow }, { data: counterRow }, { data: allCategoryRows }] =
      await Promise.all([
        admin.from('teams').select('*').eq('id', teamId).maybeSingle(),
        admin.from('categories').select('*').eq('id', input.categoryId).maybeSingle(),
        admin.from('system_counters').select('*').eq('id', counterId).maybeSingle(),
        admin.from('categories').select('*'),
      ]);

    if (!teamRow || teamRow.status === 'DISABLED') {
      throw new Error('Validation Error: The assigned team is unavailable.');
    }
    if (!categoryRow || categoryRow.status === 'INACTIVE') {
      throw new Error('Validation Error: Select an active participant category.');
    }

    const allCategories: CategoryChestConfigLike[] = (allCategoryRows || []).map((c) => ({
      id: c.id,
      name: c.name,
      code: c.code,
      ...(c.chest_number_start !== null ? { chestNumberStart: c.chest_number_start } : {}),
      ...(c.chest_number_mode ? { chestNumberMode: c.chest_number_mode as 'AUTO' | 'MANUAL' } : {}),
    }));

    const counterVal = Number(counterRow?.value || 0);
    let nextChestNum: number | null = null;

    if (counterRow && Number.isInteger(counterVal) && counterVal >= 1) {
      const starts = resolveCategoryChestStarts(allCategories);
      let categoryStart = starts.get(categoryRow.id);
      if (!categoryStart) {
        const maxAssignedBlock = Array.from(starts.values()).reduce(
          (maxB, s) => Math.max(maxB, Math.floor((s - 1) / 1000)),
          0
        );
        categoryStart = (maxAssignedBlock + 1) * 1000 + 1;
      }
      const candidate = Math.max(categoryStart, counterVal + 1);
      const { data: collision } = await admin
        .from('participants')
        .select('id')
        .eq('bib', formatChestNumber(candidate))
        .limit(1);
      if (!collision || collision.length === 0) {
        nextChestNum = candidate;
      }
    }

    if (nextChestNum === null) {
      const { data: existingPartRows } = await admin
        .from('participants')
        .select('category_id, bib');
      const existingParticipants = (existingPartRows || []).map((d) => ({
        categoryId: String(d.category_id || ''),
        bib: String(d.bib || ''),
      }));
      nextChestNum = computeNextCategoryChestNumber({
        categoryId: categoryRow.id,
        allCategories,
        existingParticipants,
        counterLastValue: counterVal,
      });
    }

    const participantId = `part-${randomUUID()}`;
    const now = new Date().toISOString();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const tryNum = nextChestNum + attempt;
      const bib = formatChestNumber(tryNum);
      const { error: insertErr } = await admin.from('participants').insert({
        id: participantId,
        bib,
        name: input.name.trim(),
        place: input.place?.trim().slice(0, 100) || '',
        email: input.email?.trim() || '',
        phone: input.phone?.trim() || '',
        team_id: teamId,
        team_code: teamRow.code || '',
        team_name: teamRow.name || '',
        category_id: categoryRow.id,
        category_name: categoryRow.name || '',
        class_grade: input.classGrade || '',
        division: input.division || '',
        dob: input.dob || '',
        photo_url: input.photoUrl || '',
        registered_event_ids: [] as NonNullable<Json>,
        id_status: 'GENERATED',
        remarks: input.remarks || '',
        created_at: now,
        updated_at: now,
      });

      if (!insertErr) {
        await admin.from('system_counters').upsert({
          id: counterId,
          value: tryNum,
          updated_at: now,
        });

        return {
          id: participantId,
          bib,
          name: input.name.trim(),
          place: input.place?.trim().slice(0, 100) || '',
          email: input.email?.trim() || '',
          phone: input.phone?.trim() || '',
          teamId,
          teamCode: teamRow.code || '',
          teamName: teamRow.name || '',
          categoryId: categoryRow.id,
          categoryName: categoryRow.name || '',
          classGrade: input.classGrade || '',
          division: input.division || '',
          dob: input.dob || '',
          photoUrl: input.photoUrl || '',
          registeredEventIds: [],
          idStatus: 'GENERATED',
          createdAt: now,
        };
      }

      if (insertErr.code !== '23505') {
        throw new Error(`Unable to register participant: ${insertErr.message}`);
      }
    }

    throw new Error('Unable to allocate unique chest number after multiple retries.');
  }

  static async updateParticipant(
    idToken: string,
    participantId: string,
    updates: Partial<Participant>,
    _scopeOverride?: unknown
  ): Promise<FirestoreParticipant> {
    const user = await AuthService.verifySession(idToken);
    if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN' && user.role !== 'TEAM_MANAGER') {
      throw new Error('Unauthorized: Insufficient permissions to update participant.');
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database Unavailable: Cannot update participant.');
    }

    const { data: partRow } = await admin
      .from('participants')
      .select('*')
      .eq('id', participantId)
      .maybeSingle();

    if (!partRow) {
      throw new Error(`Validation Error: Participant with ID "${participantId}" was not found.`);
    }

    if (user.role === 'TEAM_MANAGER') {
      if (user.teamId !== partRow.team_id) {
        throw new Error('Unauthorized: Team managers can only manage participants from their assigned team.');
      }
      if (updates.teamId && updates.teamId !== partRow.team_id) {
        throw new Error('Unauthorized: Team managers cannot transfer participants between teams.');
      }
    }

    const oldTeamId = partRow.team_id;
    const newTeamId = updates.teamId;
    const isTeamChanged = Boolean(newTeamId && oldTeamId && newTeamId !== oldTeamId);

    let newTeamRow: Database['public']['Tables']['teams']['Row'] | null = null;
    if (isTeamChanged && newTeamId) {
      const { data: tRow } = await admin.from('teams').select('*').eq('id', newTeamId).maybeSingle();
      if (!tRow || tRow.status === 'DISABLED') {
        throw new Error('Validation Error: Destination team does not exist or is disabled.');
      }
      newTeamRow = tRow;
    }

    const oldCatId = partRow.category_id;
    const newCatId = updates.categoryId;
    const isCatChanged = Boolean(newCatId && oldCatId && newCatId !== oldCatId);

    let targetCatName = partRow.category_name;
    if (isCatChanged && newCatId) {
      const [{ data: targetCatRow }, { data: allRegRows }] = await Promise.all([
        admin.from('categories').select('*').eq('id', newCatId).maybeSingle(),
        admin
          .from('registrations')
          .select('*')
          .not('status', 'in', '(REJECTED,CANCELLED)'),
      ]);

      if (!targetCatRow || targetCatRow.status === 'INACTIVE') {
        throw new Error('Validation Error: Target category does not exist or is inactive.');
      }
      targetCatName = targetCatRow.name;

      const activeRegs = (allRegRows || []).filter((r) => {
        if (r.participant_id === participantId || r.group_leader_id === participantId) return true;
        const gIds = Array.isArray(r.group_member_ids) ? (r.group_member_ids as string[]) : [];
        const gLegacy = Array.isArray(r.group_members) ? (r.group_members as string[]) : [];
        return gIds.includes(participantId) || gLegacy.includes(participantId);
      });

      if (activeRegs.length > 0) {
        const compIds = Array.from(new Set(activeRegs.map((r) => r.competition_id).filter(Boolean)));
        const [{ data: compRows }, { data: allCatRows }] = await Promise.all([
          admin.from('competitions').select('*').in('id', compIds),
          admin.from('categories').select('*'),
        ]);

        const allCats = (allCatRows || []).map(
          (c) => ({ id: c.id, ...rowToCategoryRecord(c) }) as Category
        );
        const comps = (compRows || []).map((c) => ({
          id: c.id,
          code: c.code,
          name: c.name,
          categoryId: c.category_id,
        })) as Competition[];

        const simulatedParticipant: Participant = {
          id: partRow.id,
          bib: partRow.bib,
          name: updates.name ?? partRow.name,
          email: updates.email ?? partRow.email,
          phone: updates.phone ?? partRow.phone,
          teamId: newTeamId || partRow.team_id,
          teamCode: newTeamRow?.code || partRow.team_code,
          teamName: newTeamRow?.name || partRow.team_name,
          categoryId: newCatId,
          categoryName: targetCatName,
          classGrade: updates.classGrade ?? partRow.class_grade,
          dob: updates.dob ?? partRow.dob,
          photoUrl: updates.photoUrl ?? partRow.photo_url,
          registeredEventIds: Array.isArray(partRow.registered_event_ids)
            ? (partRow.registered_event_ids as string[])
            : [],
          idStatus: partRow.id_status as Participant['idStatus'],
        };

        const conflicts: string[] = [];
        for (const reg of activeRegs) {
          const comp = comps.find((c) => c.id === reg.competition_id);
          if (!comp) continue;
          const compCat = allCats.find((c) => c.id === comp.categoryId);
          if (!isParticipantEligibleForCategory(simulatedParticipant, compCat, allCats)) {
            conflicts.push(`${comp.code || 'CMP'} (${comp.name || 'Competition'})`);
          }
        }

        if (conflicts.length > 0) {
          throw new Error(
            `Validation Error: Cannot change category for participant "${partRow.name}". Conflicting active registrations exist in: ${conflicts.join(', ')}. Please resolve conflicting registrations first.`
          );
        }
      }
    }

    if (updates.place !== undefined && typeof updates.place !== 'string') {
      throw new Error('Validation Error: Participant place must be text.');
    }
    if (updates.name !== undefined && (typeof updates.name !== 'string' || !updates.name.trim())) {
      throw new Error('Validation Error: Participant name cannot be empty.');
    }

    const now = new Date().toISOString();
    const updatePayload: Database['public']['Tables']['participants']['Update'] = {
      updated_at: now,
      ...(updates.name !== undefined ? { name: updates.name.trim() } : {}),
      ...(updates.place !== undefined ? { place: updates.place.trim().slice(0, 100) } : {}),
      ...(updates.email !== undefined ? { email: updates.email } : {}),
      ...(updates.phone !== undefined ? { phone: updates.phone } : {}),
      ...(updates.classGrade !== undefined ? { class_grade: updates.classGrade } : {}),
      ...(updates.division !== undefined ? { division: updates.division } : {}),
      ...(updates.dob !== undefined ? { dob: updates.dob } : {}),
      ...(updates.photoUrl !== undefined ? { photo_url: updates.photoUrl } : {}),
      ...(updates.idStatus !== undefined ? { id_status: updates.idStatus } : {}),
      ...(updates.remarks !== undefined ? { remarks: updates.remarks } : {}),
      ...(updates.participantRemarks !== undefined
        ? { participant_remarks: updates.participantRemarks }
        : {}),
      ...(isTeamChanged && newTeamRow
        ? {
            team_id: newTeamRow.id,
            team_code: newTeamRow.code,
            team_name: newTeamRow.name,
          }
        : {}),
      ...(isCatChanged && newCatId
        ? {
            category_id: newCatId,
            category_name: targetCatName,
          }
        : {}),
    };

    const { data: updatedRow, error: updErr } = await admin
      .from('participants')
      .update(updatePayload)
      .eq('id', participantId)
      .select('*')
      .single();

    if (updErr || !updatedRow) {
      throw new Error(`Unable to update participant: ${updErr?.message || 'unknown error'}`);
    }

    if (updates.name !== undefined && updatedRow.name) {
      await syncParticipantNameAcrossFestival(participantId, updatedRow.name);
    }

    return {
      id: updatedRow.id,
      bib: updatedRow.bib,
      name: updatedRow.name,
      place: updatedRow.place || '',
      email: updatedRow.email,
      phone: updatedRow.phone,
      teamId: updatedRow.team_id,
      teamCode: updatedRow.team_code,
      teamName: updatedRow.team_name,
      categoryId: updatedRow.category_id,
      categoryName: updatedRow.category_name,
      classGrade: updatedRow.class_grade,
      division: updatedRow.division,
      dob: updatedRow.dob,
      photoUrl: updatedRow.photo_url,
      registeredEventIds: Array.isArray(updatedRow.registered_event_ids)
        ? (updatedRow.registered_event_ids as string[])
        : [],
      idStatus: updatedRow.id_status as FirestoreParticipant['idStatus'],
      createdAt: updatedRow.created_at,
    };
  }
}

function updateGroupMemberSnapshotsName(
  rawSnapshots: unknown,
  participantId: string,
  newName: string
): { changed: boolean; nextSnapshots: Array<Record<string, unknown>> } {
  if (!Array.isArray(rawSnapshots)) return { changed: false, nextSnapshots: [] };
  let changed = false;
  const nextSnapshots = rawSnapshots.map((entry) => {
    if (!entry || typeof entry !== 'object') return entry as Record<string, unknown>;
    const record = entry as Record<string, unknown>;
    if (
      String(record.id || '').trim() === participantId &&
      String(record.name || '').trim() !== newName
    ) {
      changed = true;
      return { ...record, name: newName };
    }
    return record;
  });
  return { changed, nextSnapshots };
}

/**
 * Propagates a participant's updated name across registrations, Green Room
 * assignments, competition results, and points ledger entries.
 */
export async function syncParticipantNameAcrossFestival(
  participantIdOrLegacyDb: unknown,
  rawNewNameOrScope: unknown,
  maybeParticipantId?: string,
  maybeRawNewName?: string
): Promise<void> {
  const participantId =
    typeof participantIdOrLegacyDb === 'string'
      ? participantIdOrLegacyDb
      : typeof maybeParticipantId === 'string'
        ? maybeParticipantId
        : '';
  const rawNewName =
    typeof participantIdOrLegacyDb === 'string'
      ? String(rawNewNameOrScope || '')
      : String(maybeRawNewName || '');

  const newName = rawNewName.trim();
  const admin = getSupabaseAdmin();
  if (!admin || !participantId || !newName) return;

  const now = new Date().toISOString();

  const { data: regRows } = await admin.from('registrations').select('*');
  const matchingRegs = (regRows || []).filter((r) => {
    if (r.participant_id === participantId || r.group_leader_id === participantId) return true;
    const gIds = Array.isArray(r.group_member_ids) ? (r.group_member_ids as string[]) : [];
    const gLegacy = Array.isArray(r.group_members) ? (r.group_members as string[]) : [];
    return gIds.includes(participantId) || gLegacy.includes(participantId);
  });

  const primaryRegIds = new Set<string>();
  const affectedCompIds = new Set<string>();

  for (const reg of matchingRegs) {
    const isPrimary = reg.participant_id === participantId || reg.group_leader_id === participantId;
    if (isPrimary) primaryRegIds.add(reg.id);
    if (reg.competition_id) affectedCompIds.add(reg.competition_id);

    const expectedRegName = reg.type === 'GROUP' ? `${newName} & Team` : newName;
    const { changed: snapshotsChanged, nextSnapshots } = updateGroupMemberSnapshotsName(
      reg.group_member_snapshots,
      participantId,
      newName
    );
    const nameNeedsUpdate = isPrimary && reg.participant_name !== expectedRegName;
    if (nameNeedsUpdate || snapshotsChanged) {
      await admin
        .from('registrations')
        .update({
          ...(nameNeedsUpdate ? { participant_name: expectedRegName } : {}),
          ...(snapshotsChanged ? { group_member_snapshots: nextSnapshots as NonNullable<Json> } : {}),
        })
        .eq('id', reg.id);
    }
  }

  const { data: grRows } = await admin.from('green_room_assignments').select('*');
  for (const gr of grRows || []) {
    const gIds = Array.isArray(gr.group_member_ids) ? (gr.group_member_ids as string[]) : [];
    const gLegacy = Array.isArray(gr.group_members) ? (gr.group_members as string[]) : [];
    const matches =
      gr.participant_id === participantId ||
      gr.group_leader_id === participantId ||
      gIds.includes(participantId) ||
      gLegacy.includes(participantId) ||
      primaryRegIds.has(gr.registration_id);

    if (!matches) continue;

    const isPrimary =
      gr.participant_id === participantId ||
      gr.group_leader_id === participantId ||
      primaryRegIds.has(gr.registration_id);
    if (isPrimary && gr.registration_id) {
      primaryRegIds.add(gr.registration_id);
    }
    if (gr.competition_id) affectedCompIds.add(gr.competition_id);

    const expectedGrName = gr.type === 'GROUP' ? `${newName} & Team` : newName;
    const { changed: snapshotsChanged, nextSnapshots } = updateGroupMemberSnapshotsName(
      gr.group_member_snapshots,
      participantId,
      newName
    );
    const nameNeedsUpdate =
      isPrimary &&
      (gr.participant_name !== expectedGrName || gr.participant_name_snapshot !== expectedGrName);

    if (nameNeedsUpdate || snapshotsChanged) {
      await admin
        .from('green_room_assignments')
        .update({
          ...(nameNeedsUpdate
            ? { participant_name: expectedGrName, participant_name_snapshot: expectedGrName }
            : {}),
          ...(snapshotsChanged ? { group_member_snapshots: nextSnapshots as NonNullable<Json> } : {}),
          updated_at: now,
        })
        .eq('id', gr.id);
    }
  }

  if (primaryRegIds.size > 0) {
    const compIds = Array.from(affectedCompIds);
    const { data: resultRows } =
      compIds.length > 0
        ? await admin.from('results').select('*').in('competition_id', compIds)
        : await admin.from('results').select('*');

    for (const res of resultRows || []) {
      const ranks = Array.isArray(res.ranks) ? (res.ranks as Array<Record<string, unknown>>) : [];
      const expectedCandidateName = res.type === 'GROUP' ? `${newName} & Team` : newName;
      let ranksChanged = false;
      const nextRanks = ranks.map((rank) => {
        const regId = String(rank?.registrationId || '').trim();
        if (primaryRegIds.has(regId) && rank.candidateName !== expectedCandidateName) {
          ranksChanged = true;
          return { ...rank, candidateName: expectedCandidateName };
        }
        return rank;
      });
      if (ranksChanged) {
        await admin
          .from('results')
          .update({ ranks: nextRanks as NonNullable<Json>, updated_at: now })
          .eq('id', res.id);
      }
    }

    const { data: ledgerRows } = await admin
      .from('points_ledger')
      .select('id, competition_type, candidate_name')
      .in('registration_id', Array.from(primaryRegIds));

    for (const row of ledgerRows || []) {
      const expectedLedgerName = row.competition_type === 'GROUP' ? `${newName} & Team` : newName;
      if (row.candidate_name !== expectedLedgerName) {
        await admin
          .from('points_ledger')
          .update({ candidate_name: expectedLedgerName })
          .eq('id', row.id);
      }
    }
  }
}
