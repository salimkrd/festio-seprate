import type {
  Category,
  Competition,
  CompetitionResult,
  ScheduleSlot,
  Stage,
  Team,
} from '@/types/fest';

type StoredRecord = Record<string, unknown>;

export function mapStoredResult(id: string, data: StoredRecord): CompetitionResult {
  const ranksRaw = Array.isArray(data.ranks) ? (data.ranks as StoredRecord[]) : [];
  return {
    id,
    competitionId: String(data.competitionId || ''),
    competitionCode: String(data.competitionCode || ''),
    competitionName: String(data.competitionName || ''),
    categoryName: String(data.categoryName || data.category || ''),
    type: data.type === 'GROUP' ? 'GROUP' : 'SOLO',
    stageName: String(data.stageName || ''),
    marksStatus: data.marksStatus === 'PARTIAL' ? 'PARTIAL' : 'COMPLETE',
    resultStatus: data.resultStatus as CompetitionResult['resultStatus'],
    publishedDate:
      data.publishedDate === null
        ? undefined
        : ((data.publishedDate || data.publishedAt) as string | undefined),
    announced: data.announced === true,
    announcedAt: typeof data.announcedAt === 'string' && data.announcedAt ? data.announcedAt : undefined,
    announcedBy: typeof data.announcedBy === 'string' && data.announcedBy ? data.announcedBy : undefined,
    posterReleased: false,
    ranks: ranksRaw.map((rank) => ({
      rank: [1, 2, 3].includes(Number(rank.rank)) ? (Number(rank.rank) as 1 | 2 | 3) : null,
      registrationId: String(rank.registrationId || ''),
      bib: String(rank.bib || ''),
      candidateName: String(rank.candidateName || rank.name || ''),
      teamId: String(rank.teamId || ''),
      teamCode: String(rank.teamCode || ''),
      teamName: String(rank.teamName || ''),
      teamColor: String(rank.teamColor || '#2563EB'),
      score: typeof rank.score === 'number' ? rank.score : 0,
      grade: (rank.grade || 'NO_GRADE') as CompetitionResult['ranks'][number]['grade'],
      officialPoints: Number(rank.officialPoints ?? rank.points ?? rank.totalEarnedPoints ?? 0),
      totalEarnedPoints: Number(rank.totalEarnedPoints ?? rank.officialPoints ?? rank.points ?? 0),
    })),
  };
}

export function mapStoredTeam(
  id: string,
  dt: StoredRecord,
  fallbackRank: number,
  options?: { sanitizePublic?: boolean }
): Team {
  const sanitizePublic = options?.sanitizePublic === true;
  return {
    id,
    name: String(dt.name || ''),
    code: String(dt.code || ''),
    color: String(dt.color || '#2563EB'),
    managerName: sanitizePublic ? '' : String(dt.managerName || ''),
    managerEmail: sanitizePublic ? '' : String(dt.managerEmail || ''),
    managerPhone: sanitizePublic ? '' : String(dt.managerPhone || ''),
    zone: String(dt.zone || ''),
    contestantsCount: Number(dt.contestantsCount || 0),
    eventsCount: Number(dt.eventsCount || 0),
    totalPoints: Number(dt.totalPoints || 0),
    soloPoints: Number(dt.soloPoints || 0),
    groupPoints: Number(dt.groupPoints || 0),
    rank: Number(dt.rank || fallbackRank),
    firstCount: Number(dt.firstCount || 0),
    secondCount: Number(dt.secondCount || 0),
    thirdCount: Number(dt.thirdCount || 0),
    portalAccess: dt.portalAccess !== false && dt.status !== 'DISABLED',
    status: (dt.status === 'DISABLED' ? 'DISABLED' : 'ACTIVE') as Team['status'],
    provisioningStatus: (dt.provisioningStatus ||
      (dt.managerEmail ? 'PROVISIONED' : 'AWAITING_MANAGER')) as Team['provisioningStatus'],
    invitationStatus: (dt.invitationStatus || 'PENDING') as Team['invitationStatus'],
    invitationSentAt: String(dt.invitationSentAt || ''),
    invitationExpiresAt: String(dt.invitationExpiresAt || ''),
  };
}

export function mapStoredCategory(id: string, dt: StoredRecord): Category {
  return {
    id,
    name: String(dt.name || ''),
    code: String(dt.code || ''),
    eligibility: String(dt.eligibility || ''),
    ageRange: String(dt.ageRange || ''),
    classRange: String(dt.classRange || ''),
    enrolledCount: Number(dt.enrolledCount || 0),
    competitionsCount: Number(dt.competitionsCount || 0),
    status: (dt.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE') as Category['status'],
    ...(dt.participantEligibility
      ? { participantEligibility: dt.participantEligibility as Category['participantEligibility'] }
      : {}),
    eligibleCategoryIds: Array.isArray(dt.eligibleCategoryIds)
      ? Array.from(
          new Set(
            dt.eligibleCategoryIds
              .filter((item): item is string => typeof item === 'string')
              .map((item) => item.trim())
              .filter(Boolean)
          )
        )
      : [],
    ...(typeof dt.chestNumberStart === 'number' ? { chestNumberStart: dt.chestNumberStart } : {}),
    ...(dt.chestNumberMode ? { chestNumberMode: dt.chestNumberMode as Category['chestNumberMode'] } : {}),
  };
}

export function mapStoredCompetition(id: string, dt: StoredRecord): Competition {
  return {
    id,
    code: String(dt.code || ''),
    name: String(dt.name || ''),
    categoryId: String(dt.categoryId || ''),
    categoryName: String(dt.categoryName || ''),
    type: dt.type === 'GROUP' ? 'GROUP' : 'SOLO',
    performanceMode:
      dt.performanceMode === 'STAGE' || dt.performanceMode === 'OFF_STAGE'
        ? dt.performanceMode
        : undefined,
    groupSize:
      typeof dt.groupSize === 'number' && Number.isInteger(dt.groupSize) && dt.groupSize > 0
        ? dt.groupSize
        : undefined,
    entriesCount: Number(dt.entriesCount || 0),
    stageId: String(dt.stageId || ''),
    stageName: String(dt.stageName || ''),
    assignedJudges: Array.isArray(dt.assignedJudges) ? (dt.assignedJudges as string[]) : [],
    status: (dt.status || 'SCHEDULED') as Competition['status'],
    scheduleStatus:
      dt.scheduleStatus === 'LIVE' || dt.scheduleStatus === 'COMPLETED'
        ? dt.scheduleStatus
        : 'SCHEDULED',
    date: String(dt.date || ''),
    timeSlot: String(dt.timeSlot || ''),
    durationMinutes: Number(dt.durationMinutes || 60),
    configuredDurationMinutes:
      typeof dt.configuredDurationMinutes === 'number' &&
      Number.isFinite(dt.configuredDurationMinutes) &&
      dt.configuredDurationMinutes > 0
        ? Math.round(dt.configuredDurationMinutes)
        : null,
    maxEntriesPerTeam: Number(dt.maxEntriesPerTeam || 1),
    criteria: Array.isArray(dt.criteria) ? (dt.criteria as Competition['criteria']) : [],
  };
}

export function mapStoredStage(id: string, dt: StoredRecord): Stage {
  return {
    id,
    code: String(dt.code || ''),
    name: String(dt.name || ''),
    venue: String(dt.venue || dt.location || ''),
    stageMode:
      dt.stageMode === 'STAGE' || dt.stageMode === 'OFF_STAGE' || dt.stageMode === 'BOTH'
        ? dt.stageMode
        : 'BOTH',
    capacity: typeof dt.capacity === 'number' ? dt.capacity : Number(dt.capacity) || 0,
    managerName: String(dt.managerName || ''),
    managerPhone: String(dt.managerPhone || ''),
    audioVisualStatus: (dt.audioVisualStatus || 'OPERATIONAL') as Stage['audioVisualStatus'],
    currentEvent: String(dt.currentEvent || ''),
    nextEvent: String(dt.nextEvent || ''),
  };
}

export function mapStoredSchedule(id: string, dt: StoredRecord): ScheduleSlot {
  const rawStatus = String(dt.status || '');
  const safeStatus = (['SCHEDULED', 'LIVE', 'COMPLETED', 'DELAYED'].includes(rawStatus)
    ? rawStatus
    : 'SCHEDULED') as ScheduleSlot['status'];
  return {
    id,
    competitionId: String(dt.competitionId || ''),
    competitionName: String(dt.competitionName || ''),
    categoryName: String(dt.categoryName || ''),
    type: dt.type === 'GROUP' ? 'GROUP' : 'SOLO',
    stageId: String(dt.stageId || ''),
    stageName: String(dt.stageName || ''),
    date: String(dt.date || ''),
    startTime: String(dt.startTime || ''),
    endTime: String(dt.endTime || ''),
    status: safeStatus,
  };
}
