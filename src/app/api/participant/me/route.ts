import { NextRequest, NextResponse } from 'next/server';
import { getParticipantSession } from '@/services/participantPortalAuth';
import {
  rowToCompetitionRecord,
  rowToRegistrationRecord,
  rowToResultRecord,
  rowToScheduleRecord,
} from '@/lib/supabase/mappers';
import { countParticipantRegisteredCompetitions } from '@/domain/registrationCounts';

export async function GET(req: NextRequest) {
  try {
    const session = await getParticipantSession(req);
    if (!session) {
      return NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const { id, data, admin } = session;

    const { data: allRegRows } = await admin.from('registrations').select('*');
    const mappedRegs = (allRegRows || []).map((row) => rowToRegistrationRecord(row));
    const registrations = mappedRegs.filter(
      (reg) =>
        reg.status !== 'REJECTED' &&
        reg.status !== 'CANCELLED' &&
        (reg.participantId === id ||
          reg.groupLeaderId === id ||
          (Array.isArray(reg.groupMemberIds) && reg.groupMemberIds.includes(id)) ||
          (Array.isArray(reg.groupMembers) && reg.groupMembers.includes(id)))
    );

    const competitionIds = [
      ...new Set(
        registrations
          .map((reg) => reg.competitionId)
          .filter((val): val is string => typeof val === 'string' && !!val)
      ),
    ];

    const [{ data: compRows }, { data: resultRows }, { data: scheduleRows }, { data: grRows }] =
      competitionIds.length > 0
        ? await Promise.all([
            admin.from('competitions').select('*').in('id', competitionIds),
            admin
              .from('results')
              .select('*')
              .in('competition_id', competitionIds)
              .eq('result_status', 'PUBLISHED'),
            admin.from('schedules').select('*').in('competition_id', competitionIds),
            admin.from('green_room_assignments').select('id, competition_id, registration_id, code_letter').in('competition_id', competitionIds),
          ])
        : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];

    const compById = new Map(
      (compRows || []).map((row) => [row.id, rowToCompetitionRecord(row)])
    );
    const resultByCompId = new Map(
      (resultRows || []).map((row) => [row.competition_id, rowToResultRecord(row)])
    );
    const schedulesByCompId = new Map<string, Array<Record<string, unknown>>>();
    for (const row of scheduleRows || []) {
      const list = schedulesByCompId.get(row.competition_id) || [];
      list.push(rowToScheduleRecord(row));
      schedulesByCompId.set(row.competition_id, list);
    }
    const grByRegId = new Map(
      (grRows || []).map((row) => [row.registration_id, row.code_letter])
    );

    const normalizeCodeLetter = (value: unknown): string | null => {
      if (typeof value !== 'string') return null;
      const clean = value.trim().toUpperCase();
      return clean || null;
    };

    const events = registrations.map((reg) => {
      const regId = String(reg.id);
      const compId = String(reg.competitionId || '');
      const contest = compById.get(compId) || {};
      const published = resultByCompId.get(compId);
      const ranks = Array.isArray(published?.ranks)
        ? (published.ranks as Array<Record<string, unknown>>)
        : [];
      const rank = ranks.find((row) => row.registrationId === regId);
      const soloResult = reg.type === 'SOLO' && rank;
      const scheduleStatus =
        contest.scheduleStatus === 'LIVE' || contest.scheduleStatus === 'COMPLETED'
          ? contest.scheduleStatus
          : 'SCHEDULED';
      const isCompleted = scheduleStatus === 'COMPLETED' || Boolean(rank);
      const codeLetter = isCompleted
        ? normalizeCodeLetter(rank?.codeLetter) ||
          normalizeCodeLetter(reg.codeLetter) ||
          normalizeCodeLetter(grByRegId.get(regId))
        : null;

      const schedules = (schedulesByCompId.get(compId) || []).sort(
        (a, b) =>
          String(a.date || '').localeCompare(String(b.date || '')) ||
          String(a.startTime || '').localeCompare(String(b.startTime || ''))
      );

      return {
        registrationId: regId,
        competitionId: compId,
        name: String(contest.name || reg.competitionName || ''),
        code: String(contest.code || ''),
        type: reg.type === 'GROUP' ? 'GROUP' : 'SOLO',
        mode: contest.performanceMode || null,
        date: [...new Set(schedules.map((slot) => String(slot.date || '')).filter(Boolean))].join(', '),
        timeSlot: schedules
          .map((slot) => [slot.startTime, slot.endTime].filter(Boolean).join(' – '))
          .filter(Boolean)
          .join('; '),
        stageName: [...new Set(schedules.map((slot) => String(slot.stageName || '')).filter(Boolean))].join(
          ', '
        ),
        scheduleStatus,
        codeLetter,
        registrationStatus: reg.status,
        groupName: reg.type === 'GROUP' ? reg.participantName : undefined,
        published: !!rank,
        score: rank && Number.isFinite(Number(rank.score)) ? Number(rank.score) : null,
        grade: rank?.grade || null,
        position: rank?.rank ?? null,
        individualPoints: soloResult
          ? Number(rank.officialPoints ?? rank.totalEarnedPoints ?? rank.points ?? 0)
          : 0,
        groupTeamPoints:
          reg.type === 'GROUP' && rank
            ? Number(rank.officialPoints ?? rank.totalEarnedPoints ?? rank.points ?? 0)
            : 0,
      };
    });

    events.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
    const individualPoints = events.reduce(
      (sum, event) => sum + (event.published ? event.individualPoints : 0),
      0
    );
    const registeredCompetitionsCount = countParticipantRegisteredCompetitions(registrations, id);

    const profile = {
      id,
      bib: String(data.bib || ''),
      name: String(data.name || ''),
      place: String(data.place || ''),
      teamId: String(data.teamId || ''),
      teamName: String(data.teamName || ''),
      teamCode: String(data.teamCode || ''),
      categoryName: String(data.categoryName || ''),
      categoryId: String(data.categoryId || ''),
      classGrade: String(data.classGrade || ''),
      division: String(data.division || ''),
      photoUrl: String(data.photoUrl || ''),
      idStatus: String(data.idStatus || 'GENERATED'),
      email: String(data.email || ''),
      phone: String(data.phone || ''),
      remarks: String(data.participantRemarks || ''),
    };

    return NextResponse.json(
      {
        profile,
        events,
        summary: {
          competitions: registeredCompetitionsCount,
          soloEvents: events.filter((x) => x.type === 'SOLO').length,
          groupEvents: events.filter((x) => x.type === 'GROUP').length,
          individualPoints,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error(
      '[ParticipantPortal] Dashboard error:',
      err instanceof Error ? err.message : 'unknown'
    );
    return NextResponse.json({ error: 'Could not load the participant dashboard.' }, { status: 503 });
  }
}
