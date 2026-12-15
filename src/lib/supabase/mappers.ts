import type { Database } from '@/types/supabase';

type Tables = Database['public']['Tables'];

export function rowToTeamRecord(row: Tables['teams']['Row'], lb?: Tables['leaderboard']['Row'] | null): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    color: row.color,
    zone: row.zone,
    status: row.status,
    totalPoints: Number(lb?.total_points ?? 0),
    soloPoints: Number(lb?.solo_points ?? 0),
    groupPoints: Number(lb?.group_points ?? 0),
    rank: Number(lb?.rank ?? 0),
    firstCount: Number(lb?.first_count ?? 0),
    secondCount: Number(lb?.second_count ?? 0),
    thirdCount: Number(lb?.third_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function rowToCategoryRecord(row: Tables['categories']['Row']): Record<string, unknown> {
  const eligibleCategoryIds = Array.isArray(row.eligible_category_ids)
    ? Array.from(
        new Set(
          row.eligible_category_ids
            .filter((item): item is string => typeof item === 'string')
            .map((item) => item.trim())
            .filter(Boolean)
        )
      )
    : [];
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    eligibility: row.eligibility,
    ageRange: row.age_range,
    classRange: row.class_range,
    status: row.status,
    participantEligibility: row.participant_eligibility,
    eligibleCategoryIds,
    ...(row.chest_number_start !== null ? { chestNumberStart: row.chest_number_start } : {}),
    ...(row.chest_number_mode ? { chestNumberMode: row.chest_number_mode } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function rowToCompetitionRecord(row: Tables['competitions']['Row']): Record<string, unknown> {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    categoryId: row.category_id,
    categoryName: row.category_name,
    type: row.type,
    ...(row.performance_mode ? { performanceMode: row.performance_mode } : {}),
    ...(row.group_size !== null ? { groupSize: row.group_size } : {}),
    stageId: row.stage_id || '',
    stageName: row.stage_name,
    assignedJudges: Array.isArray(row.assigned_judges) ? row.assigned_judges : [],
    status: row.status,
    scheduleStatus: row.schedule_status,
    scheduleStartedAt: row.schedule_started_at,
    scheduleCompletedAt: row.schedule_completed_at,
    scheduleCompletedBy: row.schedule_completed_by,
    date: row.date,
    timeSlot: row.time_slot,
    durationMinutes: row.duration_minutes,
    configuredDurationMinutes: row.configured_duration_minutes ?? null,
    maxEntriesPerTeam: row.max_entries_per_team,
    criteria: Array.isArray(row.criteria) ? row.criteria : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function rowToStageRecord(row: Tables['stages']['Row']): Record<string, unknown> {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    venue: row.venue,
    stageMode: row.stage_mode || 'BOTH',
    capacity: row.capacity,
    managerName: row.manager_name,
    managerPhone: row.manager_phone,
    audioVisualStatus: row.audio_visual_status,
    currentEvent: row.current_event || '',
    nextEvent: row.next_event || '',
  };
}

export function rowToScheduleRecord(row: Tables['schedules']['Row']): Record<string, unknown> {
  return {
    id: row.id,
    competitionId: row.competition_id,
    competitionName: row.competition_name,
    categoryName: row.category_name,
    type: row.type,
    stageId: row.stage_id || '',
    stageName: row.stage_name,
    date: row.date,
    startTime: row.start_time,
    endTime: row.end_time,
    status: row.status,
  };
}

export function rowToResultRecord(row: Tables['results']['Row']): Record<string, unknown> {
  return {
    id: row.id,
    competitionId: row.competition_id,
    competitionCode: row.competition_code,
    competitionName: row.competition_name,
    categoryName: row.category_name,
    type: row.type,
    stageName: row.stage_name,
    marksStatus: row.marks_status,
    resultStatus: row.result_status,
    publishedDate: row.published_date,
    publishedBy: row.published_by,
    announced: row.announced,
    announcedAt: row.announced_at,
    announcedBy: row.announced_by,
    ranks: Array.isArray(row.ranks) ? row.ranks : [],
    posterReleased: row.poster_released,
    posterConfig: row.poster_config,
    scoringProfileId: row.scoring_profile_id,
    scoringProfileVersion: row.scoring_profile_version,
  };
}

export function rowToParticipantRecord(row: Tables['participants']['Row']): Record<string, unknown> {
  return {
    id: row.id,
    bib: row.bib,
    name: row.name,
    ...(row.place ? { place: row.place } : {}),
    email: row.email,
    phone: row.phone,
    teamId: row.team_id,
    teamCode: row.team_code,
    teamName: row.team_name,
    categoryId: row.category_id,
    categoryName: row.category_name,
    classGrade: row.class_grade,
    division: row.division,
    dob: row.dob,
    photoUrl: row.photo_url,
    registeredEventIds: Array.isArray(row.registered_event_ids) ? row.registered_event_ids : [],
    idStatus: row.id_status,
    ...(row.remarks ? { remarks: row.remarks } : {}),
    ...(row.participant_remarks ? { participantRemarks: row.participant_remarks } : {}),
    ...(row.erp_external_id ? { erpExternalId: row.erp_external_id } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function rowToRegistrationRecord(row: Tables['registrations']['Row']): Record<string, unknown> {
  return {
    id: row.id,
    code: row.code,
    ...(row.participant_id ? { participantId: row.participant_id } : {}),
    participantName: row.participant_name,
    teamId: row.team_id,
    teamCode: row.team_code,
    teamName: row.team_name,
    categoryId: row.category_id,
    categoryName: row.category_name,
    competitionId: row.competition_id,
    competitionName: row.competition_name,
    type: row.type,
    chestNumber: row.chest_number,
    status: row.status,
    groupMembers: Array.isArray(row.group_members) ? row.group_members : [],
    groupMemberIds: Array.isArray(row.group_member_ids) ? row.group_member_ids : [],
    groupMemberSnapshots: Array.isArray(row.group_member_snapshots) ? row.group_member_snapshots : [],
    ...(row.group_leader_id ? { groupLeaderId: row.group_leader_id } : {}),
    ...(row.group_size !== null ? { groupSize: row.group_size } : {}),
    registeredAt: row.registered_at,
  };
}

export function rowToGreenRoomRecord(row: Tables['green_room_assignments']['Row']): Record<string, unknown> {
  return {
    id: row.id,
    competitionId: row.competition_id,
    competitionCode: row.competition_code,
    competitionName: row.competition_name,
    categoryId: row.category_id,
    categoryName: row.category_name,
    stageId: row.stage_id,
    stageName: row.stage_name,
    registrationId: row.registration_id,
    registrationCode: row.registration_code,
    participantId: row.participant_id,
    participantName: row.participant_name,
    participantNameSnapshot: row.participant_name_snapshot,
    teamId: row.team_id,
    teamCode: row.team_code,
    teamName: row.team_name,
    chestNumber: row.chest_number,
    type: row.type,
    groupMembers: row.group_members,
    groupMemberIds: row.group_member_ids,
    groupMemberSnapshots: row.group_member_snapshots,
    groupLeaderId: row.group_leader_id,
    groupSize: row.group_size,
    codeLetter: row.code_letter,
    codeIndex: row.code_index,
    status: row.status,
  };
}

export function rowToJudgeAssignmentRecord(row: Tables['judge_assignments']['Row']) {
  return {
    id: row.id,
    judgeName: row.judge_name,
    judgePhone: row.judge_phone,
    competitionId: row.competition_id,
    competitionCode: row.competition_code,
    competitionName: row.competition_name,
    categoryName: row.category_name,
    type: (row.type === 'GROUP' ? 'GROUP' : 'SOLO') as 'SOLO' | 'GROUP',
    stageName: row.stage_name,
    accessCode: row.access_code,
    secretHash: row.secret_hash,
    salt: row.salt,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    revoked: row.revoked,
    status: row.status,
    submittedAt: row.submitted_at,
    verificationHash: row.verification_hash,
  };
}
