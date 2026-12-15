'use client';

import React, { createContext, useContext, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getSupabaseAccessToken } from '@/lib/supabase/clientAuth';
import { PRIMARY_FESTIVAL_ID, SINGLE_FEST_PORTAL_URLS, type SingleFestivalPortalUrls } from '@/lib/festival/scope';
import {
  mapStoredCategory,
  mapStoredCompetition,
  mapStoredResult,
  mapStoredSchedule,
  mapStoredStage,
  mapStoredTeam,
} from '@/domain/festMappers';
import type { PublicFestivalSnapshot } from '@/services/publicSnapshotService';
import { festivalNameFontFamily, festivalFontStylesheet } from '@/domain/festivalFonts';
import { createUnloadedFestivalTheme, mergePublishedFestivalTheme } from '@/domain/festivalSettings';
import {
  isOpenCategoryPolicy,
  isParticipantEligibleForCategory,
  normalizeEligibleCategoryIds,
  resolveCategoryEligibilityPolicy,
} from '@/domain/eligibility';
import {
  computeNextCategoryChestNumber,
  formatChestNumber,
  rebalanceAutoCategoryChestStarts,
  suggestNextChestNumberStart,
} from '@/domain/chestNumbering';
import { findDuplicateCompetitionCode, normalizeCompetitionCode } from '@/domain/competitionCode';
import {
  countActiveTeamEntriesForCompetition,
  doesCompetitionMatchLimitScope,
  normalizeMaxEntriesPerTeamInput,
  resolveMaxEntriesPerTeam,
  type CompetitionLimitScope,
} from '@/domain/competitionQuota';
import type { PosterMediaRecord, ReleasedPoster } from '@/services/posterService';
import {
  Category,
  Team,
  Competition,
  FestivalLocale,
  FestivalRecord,
  Participant,
  Registration,
  Stage,
  ScheduleSlot,
  MarkEntry,
  CompetitionResult,
  ResultRank,
  PublicThemeSettings,
  PosterConfig,
  ResultStatus,
  PointsLedgerEntry
} from '@/types/fest';
import {
  EDITORIAL_2026_THEME_PATCH,
  getLocaleDirection,
  resolveInitialFestivalLocale,
  resolveLocalizedTheme,
} from '@/domain/publicI18n';
import {
  commitResultToLedger,
  reverseResultInLedger,
  recalculateTeamChampionship
} from '@/domain/ledger';
import {
  createJudgeAssignment
} from '@/domain/judgeAuth';
import {
  isJudgeAssignmentActive,
  isJudgeAssignmentExpired
} from '@/domain/judgeAssignmentStatus';

interface FestContextType {
  theme: PublicThemeSettings;
  localizedTheme: PublicThemeSettings;
  activeLocale: FestivalLocale;
  setActiveLocale: (locale: FestivalLocale) => void;
  isRtl: boolean;
  setThemePreviewOverride: (patch: Partial<PublicThemeSettings> | null) => void;
  themeSyncState: 'loading' | 'ready' | 'error' | 'idle';
  updateTheme: (newTheme: Partial<PublicThemeSettings>) => Promise<void>;

  categories: Category[];
  categoriesSyncState: 'loading' | 'ready' | 'error' | 'idle';
  addCategory: (cat: Omit<Category, 'id' | 'enrolledCount' | 'competitionsCount'>) => Promise<void>;
  updateCategory: (id: string, cat: Partial<Category>) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;

  teams: Team[];
  teamsSyncState: 'loading' | 'ready' | 'error' | 'idle';
  addTeam: (team: Omit<Team, 'id' | 'totalPoints' | 'soloPoints' | 'groupPoints' | 'rank' | 'firstCount' | 'secondCount' | 'thirdCount' | 'contestantsCount' | 'eventsCount'> & { id?: string }) => Promise<void>;
  updateTeam: (id: string, team: Partial<Team>) => Promise<void>;
  deleteTeam: (id: string) => Promise<void>;

  competitions: Competition[];
  competitionsSyncState: 'loading' | 'ready' | 'error' | 'idle';
  addCompetition: (comp: Omit<Competition, 'id' | 'entriesCount'>) => Promise<void>;
  updateCompetition: (id: string, comp: Partial<Competition>) => Promise<void>;
  deleteCompetition: (id: string) => Promise<void>;
  applyCompetitionTeamLimit: (
    maxEntriesPerTeam: number,
    targetType?: CompetitionLimitScope
  ) => Promise<{ updatedCount: number; maxEntriesPerTeam: number; targetType: CompetitionLimitScope }>;

  participants: Participant[];
  participantsSyncState: 'loading' | 'ready' | 'error' | 'idle';
  addParticipant: (part: Omit<Participant, 'id' | 'bib' | 'idStatus'>) => Promise<Participant>;
  updateParticipant: (id: string, part: Partial<Participant>) => Promise<void>;
  deleteParticipant: (id: string) => Promise<void>;
  checkParticipantCategoryConflicts: (participantId: string, newCategoryId: string) => Promise<Array<{
    registrationId: string;
    registrationCode: string;
    competitionId: string;
    competitionName: string;
    competitionCode: string;
    competitionCategoryName: string;
  }>>;

  registrations: Registration[];
  registrationsSyncState: 'loading' | 'ready' | 'error' | 'idle';
  lockedRegistrationIds: string[];
  addRegistration: (reg: Omit<Registration, 'id' | 'code' | 'registeredAt' | 'participantName' | 'participantId' | 'groupLeaderId'> & {
    participantName?: string;
    participantId?: string;
    groupLeaderId?: string;
    participantIds?: string[];
    groupLeaderIds?: string[];
    groupMemberIds?: string[];
  }) => Promise<void>;
  updateRegistrationStatus: (id: string, status: 'APPROVED' | 'PENDING' | 'REJECTED' | 'CANCELLED') => Promise<void>;
  deleteRegistration: (id: string) => Promise<void>;

  stages: Stage[];
  stagesSyncState: 'loading' | 'ready' | 'error' | 'idle';
  addStage: (stage: Omit<Stage, 'id'>) => Promise<void>;
  updateStage: (id: string, stage: Partial<Stage>) => Promise<void>;
  deleteStage: (id: string) => Promise<void>;

  schedules: ScheduleSlot[];
  schedulesSyncState: 'loading' | 'ready' | 'error' | 'idle';
  addSchedule: (slot: Omit<ScheduleSlot, 'id'>) => Promise<void>;
  updateSchedule: (id: string, slot: Partial<ScheduleSlot>) => Promise<void>;
  deleteSchedule: (id: string) => Promise<void>;
  applyAutoSchedule: (payload: {
    date: string;
    replaceExistingScheduledForSelected?: boolean;
    slots: Array<{
      competitionId: string;
      stageId: string;
      date: string;
      startTime: string;
      endTime: string;
      durationMinutes: number;
    }>;
    durationUpdates?: Record<string, number | null>;
  }) => Promise<{ createdCount: number }>;

  markEntries: MarkEntry[];
  markEntriesSyncState: 'loading' | 'ready' | 'error' | 'idle';
  addOrUpdateJudgeAssignment: (assignment: {
    competitionId: string;
    judgeName: string;
    judgePhone: string;
    stageName?: string;
    autoRevokeExpired?: boolean;
  }) => Promise<{ assignmentId: string; accessCode: string; oneTimeSecret: string; directUrl: string; autoRevokedExpiredCount?: number }>;
  submitJudgeMarks: (markEntryId: string, scores: MarkEntry['scores'], verificationHash?: string) => void;
  revokeJudgeAssignment: (markEntryId: string) => Promise<{ resultRefreshWarning?: string }>;
  revokeExpiredJudgeAssignments: (options?: { competitionId?: string }) => Promise<{
    revokedCount: number;
    revokedIds: string[];
    affectedCompetitions: string[];
    skippedCount: number;
    skippedCompetitions: Array<{ competitionId: string; competitionName: string; reason: string; expiredCount: number }>;
    resultRefreshWarnings: Array<{ competitionId: string; warning: string }>;
  }>;
  cleanupOrphanedJudgeAssignments: (options?: { dryRun?: boolean; confirm?: boolean }) => Promise<{
    success: boolean;
    dryRun?: boolean;
    requiresConfirmation?: boolean;
    totalOrphaned?: number;
    removedJudgeAssignments?: number;
    removedMarkEntries?: number;
    message?: string;
    orphanedJudgeDetails?: Array<{ id: string; competitionId: string; judgeName: string }>;
    orphanedMarkDetails?: Array<{ id: string; competitionId: string }>;
  }>;

  // Official Results & Tabulation Ledger
  results: CompetitionResult[];
  resultsSyncState: 'loading' | 'ready' | 'error' | 'idle';
  topScorersSyncState: 'loading' | 'ready' | 'error' | 'idle';
  pointsLedger: PointsLedgerEntry[];
  publishResult: (resultId: string, options?: { markAnnounced?: boolean }) => Promise<void>;
  unpublishResult: (resultId: string, reason?: string) => Promise<void>;
  setResultAnnounced: (resultId: string, announced: boolean) => Promise<void>;
  updateResultStatus: (resultId: string, status: ResultStatus) => void;
  confirmResultPositionsAndGrades: (resultId: string, ranks: ResultRank[]) => Promise<void>;
  updatePosterConfig: (resultId: string, config: PosterConfig, release?: boolean) => Promise<void>;

  currentTeamUser: Team | null;
  setCurrentTeamUser: (team: Team | null) => void;

  festival: FestivalRecord | null;
  festivalId: string;
  festivalSlug?: string;
  portalUrls: SingleFestivalPortalUrls;
  scopedHeaders: (extra?: Record<string, string>) => Record<string, string>;
}

const defaultTheme: PublicThemeSettings = {
  ...EDITORIAL_2026_THEME_PATCH,
  festivalName: 'Sahithyolsav 2025',
  institutionName: 'Markaz Knowledge City',
  tagline: 'Annual Arts & Cultural Fest',
  year: '2025',
  headingFont: 'Poppins',
  bodyFont: 'Inter',
  fontFamily: 'Inter',
  heroBannerText: 'Celebrating Art, Literature, Eloquence & Cultural Heritage',
};

const initialBaseTeams: Team[] = [
  {
    id: 'team-1',
    name: 'Al-Bayan House',
    code: 'ABH',
    color: '#2563EB',
    managerName: 'Zayd Al-Ansari',
    managerEmail: 'bayan@fest.org',
    managerPhone: '+91 98471 20001',
    zone: 'East Wing Campus',
    contestantsCount: 124,
    eventsCount: 38,
    totalPoints: 45,
    soloPoints: 22,
    groupPoints: 23,
    rank: 1,
    firstCount: 3,
    secondCount: 0,
    thirdCount: 0,
    portalAccess: true
  },
  {
    id: 'team-2',
    name: 'Badr Squad',
    code: 'BSH',
    color: '#059669',
    managerName: 'Rashid Farooq',
    managerEmail: 'badr@fest.org',
    managerPhone: '+91 98471 20002',
    zone: 'West Wing Campus',
    contestantsCount: 118,
    eventsCount: 36,
    totalPoints: 38,
    soloPoints: 17,
    groupPoints: 21,
    rank: 2,
    firstCount: 0,
    secondCount: 3,
    thirdCount: 0,
    portalAccess: true
  },
  {
    id: 'team-3',
    name: 'Khalid Al-Walid',
    code: 'KAH',
    color: '#D97706',
    managerName: 'Salman Tariq',
    managerEmail: 'khalid@fest.org',
    managerPhone: '+91 98471 20003',
    zone: 'North Wing Campus',
    contestantsCount: 120,
    eventsCount: 35,
    totalPoints: 28,
    soloPoints: 12,
    groupPoints: 16,
    rank: 3,
    firstCount: 0,
    secondCount: 0,
    thirdCount: 3,
    portalAccess: true
  },
  {
    id: 'team-4',
    name: 'Fathul Mubeen',
    code: 'FSH',
    color: '#7C3AED',
    managerName: 'Hamza Niyas',
    managerEmail: 'fath@fest.org',
    managerPhone: '+91 98471 20004',
    zone: 'South Wing Campus',
    contestantsCount: 120,
    eventsCount: 34,
    totalPoints: 0,
    soloPoints: 0,
    groupPoints: 0,
    rank: 4,
    firstCount: 0,
    secondCount: 0,
    thirdCount: 0,
    portalAccess: true
  }
];

// Initial Results with exact Sahithyolsav points matrix
const initialResults: CompetitionResult[] = [
  {
    id: 'res-1',
    competitionId: 'cmp-1',
    competitionCode: 'CMP-01',
    competitionName: 'Extempore Speech (English)',
    categoryName: 'Senior',
    type: 'SOLO',
    stageName: 'Main Auditorium',
    marksStatus: 'COMPLETE',
    resultStatus: 'PUBLISHED',
    publishedDate: '2025-11-14 11:30 AM',
    posterReleased: true,
    posterConfig: {
      aspectRatio: '1:1',
      fontFamily: 'Montserrat',
      fontSize: 'standard',
      fontWeight: '700',
      colorPreset: 'royal'
    },
    ranks: [
      {
        rank: 1,
        registrationId: 'reg-1',
        bib: '#1042',
        candidateName: 'Rayan Siddiqui',
        teamId: 'team-1',
        teamCode: 'ABH',
        teamName: 'Al-Bayan House',
        teamColor: '#2563EB',
        score: 95,
        grade: 'A+',
        officialPoints: 11, // Solo, A+, 1st = 11 pts
        totalEarnedPoints: 11
      },
      {
        rank: 2,
        registrationId: 'reg-2',
        bib: '#1018',
        candidateName: 'Faris Ibrahim',
        teamId: 'team-2',
        teamCode: 'BSH',
        teamName: 'Badr Squad',
        teamColor: '#059669',
        score: 89,
        grade: 'A',
        officialPoints: 8, // Solo, A, 2nd = 8 pts
        totalEarnedPoints: 8
      },
      {
        rank: 3,
        registrationId: 'reg-3',
        bib: '#1035',
        candidateName: 'Hassan Bilgrami',
        teamId: 'team-3',
        teamCode: 'KAH',
        teamName: 'Khalid Al-Walid',
        teamColor: '#D97706',
        score: 82,
        grade: 'A',
        officialPoints: 6, // Solo, A, 3rd = 6 pts
        totalEarnedPoints: 6
      }
    ]
  },
  {
    id: 'res-2',
    competitionId: 'cmp-2',
    competitionCode: 'CMP-02',
    competitionName: 'Quran Recitation (Tajweed)',
    categoryName: 'Junior',
    type: 'SOLO',
    stageName: 'Seminar Hall A',
    marksStatus: 'COMPLETE',
    resultStatus: 'PUBLISHED',
    publishedDate: '2025-11-14 01:45 PM',
    posterReleased: true,
    posterConfig: {
      aspectRatio: '4:5',
      fontFamily: 'Montserrat',
      fontSize: 'standard',
      fontWeight: '600',
      colorPreset: 'emerald'
    },
    ranks: [
      {
        rank: 1,
        registrationId: 'reg-5',
        bib: '#2011',
        candidateName: 'Aasim Faizee',
        teamId: 'team-1',
        teamCode: 'ABH',
        teamName: 'Al-Bayan House',
        teamColor: '#2563EB',
        score: 98,
        grade: 'A+',
        officialPoints: 11, // Solo, A+, 1st = 11 pts
        totalEarnedPoints: 11
      },
      {
        rank: 2,
        registrationId: 'reg-6',
        bib: '#2045',
        candidateName: 'Zayd Imran',
        teamId: 'team-2',
        teamCode: 'BSH',
        teamName: 'Badr Squad',
        teamColor: '#059669',
        score: 93,
        grade: 'A+',
        officialPoints: 9, // Solo, A+, 2nd = 9 pts
        totalEarnedPoints: 9
      },
      {
        rank: 3,
        registrationId: 'reg-7',
        bib: '#2062',
        candidateName: 'Bilal Madani',
        teamId: 'team-3',
        teamCode: 'KAH',
        teamName: 'Khalid Al-Walid',
        teamColor: '#D97706',
        score: 86,
        grade: 'A',
        officialPoints: 6, // Solo, A, 3rd = 6 pts
        totalEarnedPoints: 6
      }
    ]
  },
  {
    id: 'res-3',
    competitionId: 'cmp-3',
    competitionCode: 'CMP-03',
    competitionName: 'Sufi & Cultural Group Song',
    categoryName: 'General',
    type: 'GROUP',
    stageName: 'Open Amphitheatre',
    marksStatus: 'COMPLETE',
    resultStatus: 'PUBLISHED',
    publishedDate: '2025-11-14 04:45 PM',
    posterReleased: true,
    posterConfig: {
      aspectRatio: '1:1',
      fontFamily: 'Montserrat',
      fontSize: 'standard',
      fontWeight: '700',
      colorPreset: 'royal'
    },
    ranks: [
      {
        rank: 1,
        registrationId: 'reg-grp-1',
        bib: '#GRP-ABH',
        candidateName: 'Al-Bayan Harmony Troupe',
        teamId: 'team-1',
        teamCode: 'ABH',
        teamName: 'Al-Bayan House',
        teamColor: '#2563EB',
        score: 96,
        grade: 'A+',
        officialPoints: 23, // Group, A+, 1st = 23 pts (awarded once per group)
        totalEarnedPoints: 23
      },
      {
        rank: 2,
        registrationId: 'reg-grp-2',
        bib: '#GRP-BSH',
        candidateName: 'Badr Voice Ensemble',
        teamId: 'team-2',
        teamCode: 'BSH',
        teamName: 'Badr Squad',
        teamColor: '#059669',
        score: 91,
        grade: 'A+',
        officialPoints: 21, // Group, A+, 2nd = 21 pts
        totalEarnedPoints: 21
      },
      {
        rank: 3,
        registrationId: 'reg-grp-3',
        bib: '#GRP-KAH',
        candidateName: 'Khalid Al-Walid Choral Choir',
        teamId: 'team-3',
        teamCode: 'KAH',
        teamName: 'Khalid Al-Walid',
        teamColor: '#D97706',
        score: 85,
        grade: 'A',
        officialPoints: 16, // Group, A, 3rd = 16 pts
        totalEarnedPoints: 16
      }
    ]
  },
  {
    id: 'res-4',
    competitionId: 'cmp-4',
    competitionCode: 'CMP-04',
    competitionName: 'Arabic Calligraphy',
    categoryName: 'Senior',
    type: 'SOLO',
    stageName: 'Seminar Hall A',
    marksStatus: 'COMPLETE',
    resultStatus: 'READY_FOR_REVIEW', // Judge submitted marks; awaiting Admin review & publication
    ranks: [
      {
        rank: 1,
        registrationId: 'reg-8',
        bib: '#1055',
        candidateName: 'Luqman Hakim',
        teamId: 'team-1',
        teamCode: 'ABH',
        teamName: 'Al-Bayan House',
        teamColor: '#2563EB',
        score: 94,
        grade: 'A+',
        officialPoints: 11,
        totalEarnedPoints: 11
      },
      {
        rank: 2,
        registrationId: 'reg-9',
        bib: '#1072',
        candidateName: 'Sufyan Ali',
        teamId: 'team-2',
        teamCode: 'BSH',
        teamName: 'Badr Squad',
        teamColor: '#059669',
        score: 88,
        grade: 'A',
        officialPoints: 8,
        totalEarnedPoints: 8
      }
    ],
    posterReleased: false
  }
];

// Seed initial points ledger from published results res-1, res-2, res-3
const initialPointsLedger: PointsLedgerEntry[] = [
  // res-1 (SOLO - Extempore)
  {
    id: 'res-1_reg-1',
    resultId: 'res-1',
    competitionId: 'cmp-1',
    competitionCode: 'CMP-01',
    competitionName: 'Extempore Speech (English)',
    competitionType: 'SOLO',
    teamId: 'team-1',
    teamCode: 'ABH',
    teamName: 'Al-Bayan House',
    registrationId: 'reg-1',
    candidateName: 'Rayan Siddiqui',
    bib: '#1042',
    score: 95,
    rank: 1,
    grade: 'A+',
    points: 11,
    status: 'COMMITTED',
    publishedAt: '2025-11-14 11:30 AM'
  },
  {
    id: 'res-1_reg-2',
    resultId: 'res-1',
    competitionId: 'cmp-1',
    competitionCode: 'CMP-01',
    competitionName: 'Extempore Speech (English)',
    competitionType: 'SOLO',
    teamId: 'team-2',
    teamCode: 'BSH',
    teamName: 'Badr Squad',
    registrationId: 'reg-2',
    candidateName: 'Faris Ibrahim',
    bib: '#1018',
    score: 89,
    rank: 2,
    grade: 'A',
    points: 8,
    status: 'COMMITTED',
    publishedAt: '2025-11-14 11:30 AM'
  },
  {
    id: 'res-1_reg-3',
    resultId: 'res-1',
    competitionId: 'cmp-1',
    competitionCode: 'CMP-01',
    competitionName: 'Extempore Speech (English)',
    competitionType: 'SOLO',
    teamId: 'team-3',
    teamCode: 'KAH',
    teamName: 'Khalid Al-Walid',
    registrationId: 'reg-3',
    candidateName: 'Hassan Bilgrami',
    bib: '#1035',
    score: 82,
    rank: 3,
    grade: 'A',
    points: 6,
    status: 'COMMITTED',
    publishedAt: '2025-11-14 11:30 AM'
  },
  // res-2 (SOLO - Quran)
  {
    id: 'res-2_reg-5',
    resultId: 'res-2',
    competitionId: 'cmp-2',
    competitionCode: 'CMP-02',
    competitionName: 'Quran Recitation (Tajweed)',
    competitionType: 'SOLO',
    teamId: 'team-1',
    teamCode: 'ABH',
    teamName: 'Al-Bayan House',
    registrationId: 'reg-5',
    candidateName: 'Aasim Faizee',
    bib: '#2011',
    score: 98,
    rank: 1,
    grade: 'A+',
    points: 11,
    status: 'COMMITTED',
    publishedAt: '2025-11-14 01:45 PM'
  },
  {
    id: 'res-2_reg-6',
    resultId: 'res-2',
    competitionId: 'cmp-2',
    competitionCode: 'CMP-02',
    competitionName: 'Quran Recitation (Tajweed)',
    competitionType: 'SOLO',
    teamId: 'team-2',
    teamCode: 'BSH',
    teamName: 'Badr Squad',
    registrationId: 'reg-6',
    candidateName: 'Zayd Imran',
    bib: '#2045',
    score: 93,
    rank: 2,
    grade: 'A+',
    points: 9,
    status: 'COMMITTED',
    publishedAt: '2025-11-14 01:45 PM'
  },
  {
    id: 'res-2_reg-7',
    resultId: 'res-2',
    competitionId: 'cmp-2',
    competitionCode: 'CMP-02',
    competitionName: 'Quran Recitation (Tajweed)',
    competitionType: 'SOLO',
    teamId: 'team-3',
    teamCode: 'KAH',
    teamName: 'Khalid Al-Walid',
    registrationId: 'reg-7',
    candidateName: 'Bilal Madani',
    bib: '#2062',
    score: 86,
    rank: 3,
    grade: 'A',
    points: 6,
    status: 'COMMITTED',
    publishedAt: '2025-11-14 01:45 PM'
  },
  // res-3 (GROUP - Sufi Song)
  {
    id: 'res-3_reg-grp-1',
    resultId: 'res-3',
    competitionId: 'cmp-3',
    competitionCode: 'CMP-03',
    competitionName: 'Sufi & Cultural Group Song',
    competitionType: 'GROUP',
    teamId: 'team-1',
    teamCode: 'ABH',
    teamName: 'Al-Bayan House',
    registrationId: 'reg-grp-1',
    candidateName: 'Al-Bayan Harmony Troupe',
    bib: '#GRP-ABH',
    score: 96,
    rank: 1,
    grade: 'A+',
    points: 23,
    status: 'COMMITTED',
    publishedAt: '2025-11-14 04:45 PM'
  },
  {
    id: 'res-3_reg-grp-2',
    resultId: 'res-3',
    competitionId: 'cmp-3',
    competitionCode: 'CMP-03',
    competitionName: 'Sufi & Cultural Group Song',
    competitionType: 'GROUP',
    teamId: 'team-2',
    teamCode: 'BSH',
    teamName: 'Badr Squad',
    registrationId: 'reg-grp-2',
    candidateName: 'Badr Voice Ensemble',
    bib: '#GRP-BSH',
    score: 91,
    rank: 2,
    grade: 'A+',
    points: 21,
    status: 'COMMITTED',
    publishedAt: '2025-11-14 04:45 PM'
  },
  {
    id: 'res-3_reg-grp-3',
    resultId: 'res-3',
    competitionId: 'cmp-3',
    competitionCode: 'CMP-03',
    competitionName: 'Sufi & Cultural Group Song',
    competitionType: 'GROUP',
    teamId: 'team-3',
    teamCode: 'KAH',
    teamName: 'Khalid Al-Walid',
    registrationId: 'reg-grp-3',
    candidateName: 'Khalid Al-Walid Choral Choir',
    bib: '#GRP-KAH',
    score: 85,
    rank: 3,
    grade: 'A',
    points: 16,
    status: 'COMMITTED',
    publishedAt: '2025-11-14 04:45 PM'
  }
];

const FestContext = createContext<FestContextType | undefined>(undefined);

export function FestProvider({
  children,
  initialFestival = null,
  initialTheme = null,
  disableDocumentBranding = false,
}: {
  children: React.ReactNode;
  initialFestival?: FestivalRecord | null;
  initialTheme?: PublicThemeSettings | null;
  disableDocumentBranding?: boolean;
}) {
  const portalUrls = SINGLE_FEST_PORTAL_URLS;
  const scopedHeaders = useCallback(
    (extra?: Record<string, string>): Record<string, string> => ({ ...(extra || {}) }),
    []
  );

  const isProduction = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  const isDemoMode = !isProduction && process.env.NEXT_PUBLIC_DEMO_MODE === 'true';
  const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
  const isIsolatedDemoOrTest = isDemoMode || isTestEnv;
  const hasInitialTheme = Boolean(initialTheme);
  const supabase = useMemo(() => (typeof window !== 'undefined' && !isIsolatedDemoOrTest ? getSupabaseBrowserClient() : null), [isIsolatedDemoOrTest]);

  const [authSessionMode, setAuthSessionMode] = useState<'loading' | 'public' | 'staff'>(
    isIsolatedDemoOrTest ? 'public' : (supabase ? 'loading' : 'public')
  );

  useEffect(() => {
    if (isIsolatedDemoOrTest) return;
    if (!supabase) {
      setAuthSessionMode('public');
      return;
    }
    let cancelled = false;

    const evaluateSession = (session: { user?: { app_metadata?: Record<string, unknown>; user_metadata?: Record<string, unknown> } } | null) => {
      if (cancelled) return;
      if (!session?.user) {
        setAuthSessionMode('public');
        return;
      }
      const role = String(session.user.app_metadata?.role || session.user.user_metadata?.role || '').toUpperCase();
      const isStaff =
        role === 'ADMIN' ||
        role === 'SUPER_ADMIN' ||
        role === 'TEAM_MANAGER' ||
        role === 'GREEN_ROOM_STAFF';
      setAuthSessionMode(isStaff ? 'staff' : 'public');
    };

    void supabase.auth.getSession().then(({ data }) => evaluateSession(data.session));

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      evaluateSession(session);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [isIsolatedDemoOrTest, supabase]);

  const [theme, setTheme] = useState<PublicThemeSettings>(() => {
    if (initialTheme) {
      return mergePublishedFestivalTheme(defaultTheme, initialTheme);
    }
    if (isIsolatedDemoOrTest && typeof window !== 'undefined') {
      const saved = localStorage.getItem('fest_theme_settings_v2');
      if (saved) {
        try { return { ...defaultTheme, ...JSON.parse(saved) }; } catch (e) { console.error(e); }
      }
    }
    // Production and emulator sessions start without sample festival identity.
    // This prevents "Sahithyolsav 2025 / Markaz Knowledge City" flashing on refresh.
    return isIsolatedDemoOrTest ? defaultTheme : createUnloadedFestivalTheme(defaultTheme);
  });
  const [themeSyncState, setThemeSyncState] = useState<'loading' | 'ready' | 'error' | 'idle'>(
    isIsolatedDemoOrTest || hasInitialTheme ? 'ready' : 'loading'
  );
  const [themePreviewOverride, setThemePreviewOverride] = useState<Partial<PublicThemeSettings> | null>(null);
  const [localeOverride, setLocaleOverride] = useState<FestivalLocale | null>(null);

  useEffect(() => {
    setLocaleOverride(null);
    if (typeof window === 'undefined') return;
    try {
      localStorage.removeItem(`fest_public_locale_${PRIMARY_FESTIVAL_ID}`);
    } catch {
      // ignore storage cleanup failures
    }
  }, []);

  const effectiveTheme = useMemo<PublicThemeSettings>(() => {
    if (!themePreviewOverride) return theme;
    return {
      ...theme,
      ...themePreviewOverride,
      publicSections: themePreviewOverride.publicSections
        ? { ...(theme.publicSections || {}), ...themePreviewOverride.publicSections }
        : theme.publicSections,
      localizedContent: themePreviewOverride.localizedContent
        ? { ...(theme.localizedContent || {}), ...themePreviewOverride.localizedContent }
        : theme.localizedContent,
    };
  }, [theme, themePreviewOverride]);

  const activeLocale = useMemo(
    () => resolveInitialFestivalLocale(effectiveTheme, localeOverride),
    [effectiveTheme, localeOverride]
  );

  const setActiveLocale = useCallback(
    (locale: FestivalLocale) => {
      setLocaleOverride(locale);
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(`fest_public_locale_${PRIMARY_FESTIVAL_ID}`, locale);
        } catch {
          // ignore storage write failures
        }
      }
    },
    []
  );

  const localizedTheme = useMemo(
    () => resolveLocalizedTheme(effectiveTheme, activeLocale),
    [effectiveTheme, activeLocale]
  );

  const isRtl = getLocaleDirection(activeLocale) === 'rtl';

  // Staff snapshot & Supabase Realtime subscriptions live below.

  // Only branded festival name text changes fonts; no portal body/control typography is modified.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const font = effectiveTheme.festivalNameFont || 'Montserrat';
    document.documentElement.style.setProperty('--festival-name-font', festivalNameFontFamily(font));
    const href = festivalFontStylesheet([font]);
    const old = document.getElementById('festival-name-selected-font') as HTMLLinkElement | null;
    if (href) {
      if (!old) {
        const link = document.createElement('link');
        link.id = 'festival-name-selected-font';
        link.rel = 'stylesheet';
        link.href = href;
        document.head.appendChild(link);
      } else if (old.href !== href) {
        old.href = href;
      }
    } else {
      old?.remove();
    }
  }, [effectiveTheme.festivalNameFont]);

  // Browser title and favicon follow the published festival identity on festival routes.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (disableDocumentBranding) {
      document.querySelector<HTMLLinkElement>('link[data-festival-icon="true"]')?.remove();
      return;
    }
    const customTitle = effectiveTheme.siteTitle?.trim();
    const festName = localizedTheme.festivalName.trim();
    const institutionName = localizedTheme.institutionName.trim();
    document.title = customTitle
      ? customTitle
      : festName
        ? institutionName
          ? `${festName} | ${institutionName}`
          : festName
        : 'Festival Portal';
    const iconSource = effectiveTheme.faviconUrl?.trim() || effectiveTheme.logoUrl?.trim();
    const existing = document.querySelector<HTMLLinkElement>('link[data-festival-icon="true"]');
    if (iconSource) {
      const icon = existing || document.createElement('link');
      icon.rel = 'icon';
      icon.href = `/api/festival/logo?slot=icon&v=${encodeURIComponent(iconSource.slice(-48))}`;
      icon.dataset.festivalIcon = 'true';
      if (!existing) document.head.appendChild(icon);
    } else {
      existing?.remove();
    }
  }, [
    disableDocumentBranding,
    effectiveTheme.siteTitle,
    localizedTheme.festivalName,
    localizedTheme.institutionName,
    effectiveTheme.faviconUrl,
    effectiveTheme.logoUrl,
  ]);

  const [categoriesSyncState, setCategoriesSyncState] = useState<'loading' | 'ready' | 'error' | 'idle'>(isIsolatedDemoOrTest ? 'ready' : 'loading');

  const [categories, setCategories] = useState<Category[]>(() => {
    if (!isIsolatedDemoOrTest) {
      return [];
    }

    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('fest_categories_v2');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
        } catch (e) {
          console.error(e);
        }
      }
    }
    return [];
  });

  const [competitionsSyncState, setCompetitionsSyncState] = useState<'loading' | 'ready' | 'error' | 'idle'>(isIsolatedDemoOrTest ? 'ready' : 'loading');

  const [competitions, setCompetitions] = useState<Competition[]>(() => {
    if (!isIsolatedDemoOrTest) {
      return [];
    }

    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('fest_competitions_v2');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
        } catch (e) {
          console.error(e);
        }
      }
    }
    return [];
  });

  const [participantsSyncState, setParticipantsSyncState] = useState<'loading' | 'ready' | 'error' | 'idle'>(isIsolatedDemoOrTest ? 'ready' : 'loading');

  const [participants, setParticipants] = useState<Participant[]>(() => {
    if (!isIsolatedDemoOrTest) {
      return [];
    }

    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('fest_participants_v2');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
        } catch (e) {
          console.error(e);
        }
      }
    }
    return [];
  });

  const [registrationsSyncState, setRegistrationsSyncState] = useState<'loading' | 'ready' | 'error' | 'idle'>(isIsolatedDemoOrTest ? 'ready' : 'loading');
  const [lockedRegistrationIds, setLockedRegistrationIds] = useState<string[]>([]);

  const [registrations, setRegistrations] = useState<Registration[]>(() => {
    if (!isIsolatedDemoOrTest) {
      return [];
    }

    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('fest_registrations_v2');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
        } catch (e) {
          console.error(e);
        }
      }
    }
    return [];
  });

  const [stages, setStages] = useState<Stage[]>(() => {
    if (!isIsolatedDemoOrTest) {
      return [];
    }

    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('fest_stages_v2');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
        } catch (e) {
          console.error(e);
        }
      }
    }
    return [];
  });

  const [stagesSyncState, setStagesSyncState] = useState<'loading' | 'ready' | 'error' | 'idle'>(isIsolatedDemoOrTest ? 'ready' : 'loading');

  const [schedulesSyncState, setSchedulesSyncState] = useState<'loading' | 'ready' | 'error' | 'idle'>(isIsolatedDemoOrTest ? 'ready' : 'loading');

  const [schedules, setSchedules] = useState<ScheduleSlot[]>(() => {
    if (!isIsolatedDemoOrTest) {
      return [];
    }

    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('fest_schedules_v2');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
        } catch (e) {
          console.error(e);
        }
      }
    }
    return [];
  });

  const [rawJudgeAssignments, setRawJudgeAssignments] = useState<MarkEntry[]>([]);
  const [markEntriesSyncState, setMarkEntriesSyncState] = useState<'loading' | 'ready' | 'error' | 'idle'>(isIsolatedDemoOrTest ? 'ready' : 'loading');

  // Show ONLY judge assignments and mark entries for competitions that actually exist in Firestore
  const markEntries = useMemo(() => {
    if (competitions.length === 0) return [];
    const validCompIds = new Set(competitions.map(c => c.id));
    return rawJudgeAssignments.filter(entry => validCompIds.has(entry.competitionId));
  }, [rawJudgeAssignments, competitions]);

  const setMarkEntries = useCallback((action: React.SetStateAction<MarkEntry[]>) => {
    setRawJudgeAssignments(action);
  }, []);

  const [resultRecords, setResults] = useState<CompetitionResult[]>(() => {
    if (!isIsolatedDemoOrTest) {
      return [];
    }

    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('fest_results_v2');
      if (saved) {
        try { return JSON.parse(saved); } catch (e) { console.error(e); }
      }
    }
    return initialResults;
  });
  const [resultsSyncState, setResultsSyncState] = useState<'loading' | 'ready' | 'error' | 'idle'>(isIsolatedDemoOrTest ? 'ready' : 'loading');

  const topScorersSyncState = useMemo(() => {
    const states = [competitionsSyncState, participantsSyncState, registrationsSyncState, resultsSyncState];
    if (states.includes('error')) return 'error' as const;
    if (states.every(state => state === 'ready')) return 'ready' as const;
    if (states.includes('idle')) return 'idle' as const;
    return 'loading' as const;
  }, [competitionsSyncState, participantsSyncState, registrationsSyncState, resultsSyncState]);

  // Draft artwork lives only in memory after an authenticated API read. Cached result
  // data never determines whether a poster is publicly available.
  const [posterMedia, setPosterMedia] = useState<Record<string, PosterMediaRecord>>({});
  const posterRevision = useRef(0);
  const results = useMemo(() => resultRecords.map(result => {
    const media = posterMedia[result.id];
    const published = result.resultStatus === 'PUBLISHED' && media?.posterReleased === true;
    return {
      ...result,
      posterReleased: published,
      posterConfig: published ? media.posterPublishedConfig : undefined,
      posterPublishedConfig: published ? media.posterPublishedConfig : undefined,
      posterDraftConfig: media?.posterDraftConfig,
    };
  }), [resultRecords, posterMedia]);

  const [pointsLedger, setPointsLedger] = useState<PointsLedgerEntry[]>(() => {
    if (!isIsolatedDemoOrTest) {
      return [];
    }

    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('fest_points_ledger_v2');
      if (saved) {
        try { return JSON.parse(saved); } catch (e) { console.error(e); }
      }
    }
    return initialPointsLedger;
  });

  // Teams with points dynamically updated from the Points Ledger
  const [teamsSyncState, setTeamsSyncState] = useState<'loading' | 'ready' | 'error' | 'idle'>(isIsolatedDemoOrTest ? 'ready' : 'loading');

  const [teams, setTeams] = useState<Team[]>(() => {
    // In live production, demo fixtures are strictly isolated; authoritative source is Firestore
    if (!isIsolatedDemoOrTest) {
      return [];
    }

    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('fest_teams_v2');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        } catch (e) {
          console.error(e);
        }
      }
    }
    const calculated = recalculateTeamChampionship(initialBaseTeams, initialPointsLedger);
    return initialBaseTeams.map(t => {
      const agg = calculated.find(c => c.teamId === t.id);
      return {
        ...t,
        totalPoints: agg ? agg.totalPoints : 0,
        soloPoints: agg ? agg.soloPoints : 0,
        groupPoints: agg ? agg.groupPoints : 0,
        firstCount: agg ? agg.firstCount : 0,
        secondCount: agg ? agg.secondCount : 0,
        thirdCount: agg ? agg.thirdCount : 0,
        rank: agg ? agg.rank : 1
      };
    });
  });

  const [currentTeamUser, setCurrentTeamUser] = useState<Team | null>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('fest_current_team_user_v2');
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch (e) {
          console.error(e);
        }
      }
    }
    return null;
  });

  // Keep the authenticated manager's in-memory team in sync with the authoritative
  // team collection. Scores and standings can change while a manager stays signed in.
  useEffect(() => {
    if (!currentTeamUser) return;
    const latestTeam = teams.find(team => team.id === currentTeamUser.id);
    if (latestTeam && latestTeam !== currentTeamUser) {
      setCurrentTeamUser(latestTeam);
    }
  }, [teams, currentTeamUser]);


  // Purge stale localStorage caches in live production
  useEffect(() => {
    if (!isIsolatedDemoOrTest && typeof window !== 'undefined') {
      try {
        localStorage.removeItem('fest_teams_v2');
        localStorage.removeItem('fest_current_team_user_v2');
        localStorage.removeItem('fest_theme_settings_v2');
        localStorage.removeItem('fest_categories_v2');
        localStorage.removeItem('fest_competitions_v2');
        localStorage.removeItem('fest_participants_v2');
        localStorage.removeItem('fest_registrations_v2');
        localStorage.removeItem('fest_stages_v2');
        localStorage.removeItem('fest_schedules_v2');
        localStorage.removeItem('fest_mark_entries_v2');
        localStorage.removeItem('fest_results_v2');
        localStorage.removeItem('fest_points_ledger_v2');
      } catch {}
    }
  }, [isIsolatedDemoOrTest]);

  // Public visitors consume the CDN-cached public snapshot instead of opening
  // 8 live Firestore WebSocket listeners per browser tab.
  useEffect(() => {
    if (isIsolatedDemoOrTest || authSessionMode !== 'public') return;
    if (disableDocumentBranding) {
      if (!hasInitialTheme) setThemeSyncState('ready');
      setResultsSyncState('idle');
      setTeamsSyncState('idle');
      setCategoriesSyncState('idle');
      setCompetitionsSyncState('idle');
      setStagesSyncState('idle');
      setSchedulesSyncState('idle');
      return;
    }

    let cancelled = false;
    let inFlight = false;
    let lastLoadedAt = 0;

    const loadPublicSnapshot = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const res = await fetch('/api/public/snapshot', {
          headers: scopedHeaders(),
        });
        if (!res.ok) {
          throw new Error(`Snapshot fetch failed (${res.status})`);
        }
        const snapshot = (await res.json()) as PublicFestivalSnapshot;
        if (cancelled) return;

        if (snapshot.theme) {
          setTheme(mergePublishedFestivalTheme(defaultTheme, snapshot.theme));
        }
        setThemeSyncState('ready');

        setTeams(Array.isArray(snapshot.teams) ? snapshot.teams : []);
        setTeamsSyncState('ready');

        setCategories(Array.isArray(snapshot.categories) ? snapshot.categories : []);
        setCategoriesSyncState('ready');

        setCompetitions(Array.isArray(snapshot.competitions) ? snapshot.competitions : []);
        setCompetitionsSyncState('ready');

        setStages(Array.isArray(snapshot.stages) ? snapshot.stages : []);
        setStagesSyncState('ready');

        setSchedules(Array.isArray(snapshot.schedules) ? snapshot.schedules : []);
        setSchedulesSyncState('ready');

        setResults(Array.isArray(snapshot.results) ? snapshot.results : []);
        const posterRecords: Record<string, PosterMediaRecord> = {};
        if (Array.isArray(snapshot.posters)) {
          for (const item of snapshot.posters) {
            posterRecords[item.resultId] = {
              resultId: item.resultId,
              posterReleased: true,
              posterPublishedConfig: item.config,
            };
          }
        }
        setPosterMedia(posterRecords);
        setResultsSyncState('ready');
        lastLoadedAt = Date.now();
      } catch (error) {
        console.warn('[FestContext] Public snapshot fetch warning:', error);
        if (!cancelled) {
          if (!hasInitialTheme) setThemeSyncState('error');
          setResultsSyncState('error');
          setTeamsSyncState('error');
          setCategoriesSyncState('error');
          setCompetitionsSyncState('error');
          setStagesSyncState('error');
          setSchedulesSyncState('error');
        }
      } finally {
        inFlight = false;
      }
    };

    void loadPublicSnapshot();

    let realtimeTimer: number | null = null;
    const schedulePublicRefresh = () => {
      if (cancelled) return;
      if (realtimeTimer !== null) window.clearTimeout(realtimeTimer);
      realtimeTimer = window.setTimeout(() => {
        realtimeTimer = null;
        void loadPublicSnapshot();
      }, 300);
    };

    const publicChannel = supabase
      ? supabase
          .channel('fest-public-realtime')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, schedulePublicRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'teams' }, schedulePublicRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'leaderboard' }, schedulePublicRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, schedulePublicRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'competitions' }, schedulePublicRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'stages' }, schedulePublicRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'schedules' }, schedulePublicRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'results' }, schedulePublicRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'result_posters' }, schedulePublicRefresh)
          .subscribe()
      : null;

    const refreshWhenVisible = (force = false) => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (!force && Date.now() - lastLoadedAt < 5_000) return;
      void loadPublicSnapshot();
    };

    const interval = window.setInterval(() => refreshWhenVisible(true), 60_000);
    const onFocusOrVisible = () => refreshWhenVisible(false);
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      cancelled = true;
      if (realtimeTimer !== null) window.clearTimeout(realtimeTimer);
      if (publicChannel && supabase) void supabase.removeChannel(publicChannel);
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [isIsolatedDemoOrTest, authSessionMode, disableDocumentBranding, hasInitialTheme, scopedHeaders, supabase]);

  // Staff snapshot & Supabase Realtime synchronization for authenticated portals.
  const refreshStaffSnapshot = useCallback(async () => {
    if (isIsolatedDemoOrTest || authSessionMode !== 'staff') return;
    const token = await getSupabaseAccessToken();
    if (!token) return;

    const res = await fetch('/api/staff/snapshot', {
      headers: scopedHeaders({ Authorization: `Bearer ${token}` }),
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`Staff snapshot fetch failed (${res.status})`);
    }
    const snapshot = (await res.json()) as {
      theme?: PublicThemeSettings | null;
      teams?: Team[];
      categories?: Category[];
      competitions?: Competition[];
      stages?: Stage[];
      schedules?: ScheduleSlot[];
      results?: CompetitionResult[];
      posters?: Array<PosterMediaRecord | ReleasedPoster>;
      participants?: Participant[];
      registrations?: Registration[];
      judgeAssignments?: MarkEntry[];
      lockedRegistrationIds?: string[];
    };

    setTheme(mergePublishedFestivalTheme(defaultTheme, snapshot.theme || null));
    setThemeSyncState('ready');
    setTeams(Array.isArray(snapshot.teams) ? snapshot.teams : []);
    setTeamsSyncState('ready');
    setCategories(Array.isArray(snapshot.categories) ? snapshot.categories : []);
    setCategoriesSyncState('ready');
    setCompetitions(Array.isArray(snapshot.competitions) ? snapshot.competitions : []);
    setCompetitionsSyncState('ready');
    setStages(Array.isArray(snapshot.stages) ? snapshot.stages : []);
    setStagesSyncState('ready');
    setSchedules(Array.isArray(snapshot.schedules) ? snapshot.schedules : []);
    setSchedulesSyncState('ready');
    setResults(Array.isArray(snapshot.results) ? snapshot.results : []);
    setResultsSyncState('ready');

    const posterRecords: Record<string, PosterMediaRecord> = {};
    for (const item of snapshot.posters || []) {
      posterRecords[item.resultId] =
        'config' in item
          ? { resultId: item.resultId, posterReleased: true, posterPublishedConfig: item.config }
          : item;
    }
    setPosterMedia(posterRecords);
    setParticipants(Array.isArray(snapshot.participants) ? snapshot.participants : []);
    setParticipantsSyncState('ready');
    setRegistrations(Array.isArray(snapshot.registrations) ? snapshot.registrations : []);
    setRegistrationsSyncState('ready');
    setRawJudgeAssignments(Array.isArray(snapshot.judgeAssignments) ? snapshot.judgeAssignments : []);
    setMarkEntriesSyncState('ready');
    setLockedRegistrationIds(
      Array.isArray(snapshot.lockedRegistrationIds) ? snapshot.lockedRegistrationIds : []
    );
  }, [isIsolatedDemoOrTest, authSessionMode, scopedHeaders, setMarkEntries]);

  useEffect(() => {
    if (isIsolatedDemoOrTest) {
      setThemeSyncState('ready');
      setTeamsSyncState('ready');
      setCategoriesSyncState('ready');
      setCompetitionsSyncState('ready');
      setStagesSyncState('ready');
      setSchedulesSyncState('ready');
      setResultsSyncState('ready');
      setParticipantsSyncState('ready');
      setRegistrationsSyncState('ready');
      setMarkEntriesSyncState('ready');
      return;
    }
    if (authSessionMode !== 'staff') {
      if (authSessionMode === 'public') {
        setParticipants([]);
        setRegistrations([]);
        setLockedRegistrationIds([]);
        setRawJudgeAssignments([]);
        setParticipantsSyncState('idle');
        setRegistrationsSyncState('idle');
        setMarkEntriesSyncState('idle');
      }
      return;
    }

    let cancelled = false;
    let realtimeTimer: number | null = null;
    setTeamsSyncState('loading');
    setCategoriesSyncState('loading');
    setCompetitionsSyncState('loading');
    setStagesSyncState('loading');
    setSchedulesSyncState('loading');
    setResultsSyncState('loading');
    setParticipantsSyncState('loading');
    setRegistrationsSyncState('loading');
    setMarkEntriesSyncState('loading');

    const runRefresh = () => {
      if (cancelled) return;
      void refreshStaffSnapshot().catch((err) => {
        if (cancelled) return;
        console.warn('[FestContext] Staff snapshot refresh failed:', err);
        setResultsSyncState('error');
        setTeamsSyncState('error');
        setCategoriesSyncState('error');
        setCompetitionsSyncState('error');
        setStagesSyncState('error');
        setSchedulesSyncState('error');
        setParticipantsSyncState('error');
        setRegistrationsSyncState('error');
        setMarkEntriesSyncState('error');
      });
    };

    runRefresh();

    const scheduleRefresh = () => {
      if (cancelled) return;
      if (realtimeTimer !== null) window.clearTimeout(realtimeTimer);
      realtimeTimer = window.setTimeout(() => {
        realtimeTimer = null;
        runRefresh();
      }, 250);
    };

    const staffChannel = supabase
      ? supabase
          .channel('fest-staff-realtime')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, scheduleRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'teams' }, scheduleRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'team_private' }, scheduleRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'leaderboard' }, scheduleRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, scheduleRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'competitions' }, scheduleRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'stages' }, scheduleRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'schedules' }, scheduleRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'results' }, scheduleRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'result_posters' }, scheduleRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'participants' }, scheduleRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'registrations' }, scheduleRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'judge_assignments' }, scheduleRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'green_room_assignments' }, scheduleRefresh)
          .subscribe()
      : null;

    const interval = window.setInterval(runRefresh, 60_000);
    const onFocus = () => runRefresh();
    window.addEventListener('focus', onFocus);

    return () => {
      cancelled = true;
      if (realtimeTimer !== null) window.clearTimeout(realtimeTimer);
      if (staffChannel && supabase) void supabase.removeChannel(staffChannel);
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [isIsolatedDemoOrTest, authSessionMode, refreshStaffSnapshot, supabase]);

  // Keep timetable status accurate while an Admin or Green Room Staff portal is open.
  useEffect(() => {
    if (isIsolatedDemoOrTest || authSessionMode !== 'staff' || !supabase || typeof window === 'undefined') return;

    let active = true;
    let intervalId: number | undefined;
    let syncInFlight = false;
    let lastSyncAt = 0;

    const syncDueSchedules = async (force = false) => {
      if (!active || syncInFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (!force && Date.now() - lastSyncAt < 30_000) return;
      const token = await getSupabaseAccessToken();
      if (!token || !active) return;
      syncInFlight = true;
      try {
        const response = await fetch('/api/admin/schedule/sync', {
          method: 'POST',
          headers: scopedHeaders({ Authorization: `Bearer ${token}` }),
          cache: 'no-store',
        });
        lastSyncAt = Date.now();
        if (!response.ok && response.status >= 500) {
          console.warn('[FestContext] Automatic schedule status sync failed:', response.status);
        }
      } catch (error) {
        console.warn('[FestContext] Automatic schedule status sync unavailable:', error);
      } finally {
        syncInFlight = false;
      }
    };

    void supabase.auth.getSession().then(({ data }) => {
      const role = String(data.session?.user?.app_metadata?.role || '').toUpperCase();
      if (!active || !['ADMIN', 'GREEN_ROOM_STAFF', 'SUPER_ADMIN'].includes(role)) return;
      void syncDueSchedules(true);
      intervalId = window.setInterval(() => {
        void syncDueSchedules(false);
      }, 120_000);
    });

    const handleFocus = () => {
      void syncDueSchedules(false);
    };
    window.addEventListener('focus', handleFocus);

    return () => {
      active = false;
      if (intervalId !== undefined) window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
    };
  }, [isIsolatedDemoOrTest, authSessionMode, scopedHeaders, supabase]);

  // Sync state to localStorage only in offline demo mode
  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (isIsolatedDemoOrTest) {
        localStorage.setItem('fest_theme_settings_v2', JSON.stringify(theme));
        localStorage.setItem('fest_categories_v2', JSON.stringify(categories));
        localStorage.setItem('fest_teams_v2', JSON.stringify(teams));
        localStorage.setItem('fest_competitions_v2', JSON.stringify(competitions));
        localStorage.setItem('fest_participants_v2', JSON.stringify(participants));
        localStorage.setItem('fest_registrations_v2', JSON.stringify(registrations));
        localStorage.setItem('fest_stages_v2', JSON.stringify(stages));
        localStorage.setItem('fest_schedules_v2', JSON.stringify(schedules));
        localStorage.setItem('fest_mark_entries_v2', JSON.stringify(markEntries));
        localStorage.setItem('fest_results_v2', JSON.stringify(results.map(result => ({
          ...result,
          posterReleased: false,
          posterConfig: undefined,
          posterPublishedConfig: undefined,
          posterDraftConfig: undefined,
        }))));
        localStorage.setItem('fest_points_ledger_v2', JSON.stringify(pointsLedger));
      } else {
        localStorage.removeItem('fest_categories_v2');
        localStorage.removeItem('fest_teams_v2');
        localStorage.removeItem('fest_competitions_v2');
        localStorage.removeItem('fest_participants_v2');
        localStorage.removeItem('fest_registrations_v2');
        localStorage.removeItem('fest_stages_v2');
        localStorage.removeItem('fest_schedules_v2');
        localStorage.removeItem('fest_mark_entries_v2');
        localStorage.removeItem('fest_results_v2');
        localStorage.removeItem('fest_points_ledger_v2');
      }
      if (currentTeamUser) {
        localStorage.setItem('fest_current_team_user_v2', JSON.stringify(currentTeamUser));
      } else {
        localStorage.removeItem('fest_current_team_user_v2');
      }
    }
  }, [theme, categories, teams, competitions, participants, registrations, stages, schedules, markEntries, results, pointsLedger, currentTeamUser, isIsolatedDemoOrTest]);

  const updateTheme = async (newTheme: Partial<PublicThemeSettings>) => {
    if (isIsolatedDemoOrTest) {
      setTheme(prev => ({ ...prev, ...newTheme }));
      setThemePreviewOverride(null);
      return;
    }
    const token = await getSupabaseAccessToken();
    if (!token) {
      throw new Error('Chief Administrator authentication is required to save settings.');
    }
    const res = await fetch('/api/admin/theme', {
      method: 'POST',
      headers: scopedHeaders({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      }),
      body: JSON.stringify(newTheme),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload.error || 'Could not save festival theme settings.');
    }
    setTheme(prev => ({ ...prev, ...newTheme }));
    setThemePreviewOverride(null);
    setThemeSyncState('ready');
  };

  const addCategory = async (catData: Omit<Category, 'id' | 'enrolledCount' | 'competitionsCount'>) => {
    let newCat: Category;
    let rebalancedList: Category[] | null = null;

    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) {
        throw new Error('Authentication required: Administrator sign-in is required to save a category.');
      }
      const res = await fetch('/api/admin/categories', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }),
        body: JSON.stringify(catData)
      });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(errPayload.error || `Failed to create category (HTTP ${res.status})`);
      }
      const data = await res.json();
      newCat = data.category;
      if (Array.isArray(data.categories)) {
        rebalancedList = data.categories as Category[];
      }
    } else {
      const newId = 'cat-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
      const policy = resolveCategoryEligibilityPolicy(catData as Category);
      const isOpen = isOpenCategoryPolicy(policy);
      newCat = {
        ...catData,
        id: newId,
        participantEligibility: policy,
        eligibleCategoryIds: policy === 'OPEN_TO_SELECTED' ? normalizeEligibleCategoryIds(catData.eligibleCategoryIds) : [],
        chestNumberMode: isOpen ? 'AUTO' : (catData.chestNumberMode || 'AUTO'),
        ...(isOpen ? { chestNumberStart: undefined } : { chestNumberStart: catData.chestNumberStart || suggestNextChestNumberStart(categories) }),
        enrolledCount: 0,
        competitionsCount: 0
      };
      const counts = new Map<string, number>();
      participants.forEach(p => { if (p.categoryId) counts.set(p.categoryId, (counts.get(p.categoryId) || 0) + 1); });
      const merged = [...categories, newCat];
      const starts = rebalanceAutoCategoryChestStarts(merged, counts);
      rebalancedList = merged.map(c => ({ ...c, chestNumberStart: starts.get(c.id) }));
    }

    setCategories(prev => rebalancedList ?? [...prev.filter(c => c.id !== newCat.id), newCat]);

    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('fest_categories_v2');
        if (cached) {
          const list: Category[] = JSON.parse(cached);
          localStorage.setItem('fest_categories_v2', JSON.stringify(rebalancedList ?? [...list.filter(c => c.id !== newCat.id), newCat]));
        }
      } catch (e) {
        console.warn('[FestContext] Error updating cached categories on add:', e);
      }
    }
  };

  const updateCategory = async (id: string, updated: Partial<Category>) => {
    let updatedCat: Category | null = null;
    let rebalancedList: Category[] | null = null;

    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) {
        throw new Error('Authentication required: Administrator sign-in is required to update a category.');
      }
      const res = await fetch(`/api/admin/categories/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }),
        body: JSON.stringify(updated)
      });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(errPayload.error || `Failed to update category (HTTP ${res.status})`);
      }
      const data = await res.json();
      updatedCat = data.category;
      if (Array.isArray(data.categories)) {
        rebalancedList = data.categories as Category[];
      }
    } else {
      const counts = new Map<string, number>();
      participants.forEach(p => { if (p.categoryId) counts.set(p.categoryId, (counts.get(p.categoryId) || 0) + 1); });
      const merged = categories.map(c => {
        if (c.id !== id) return c;
        const candidate = { ...c, ...updated };
        const policy = resolveCategoryEligibilityPolicy(candidate);
        const isOpen = isOpenCategoryPolicy(policy);
        return {
          ...candidate,
          participantEligibility: policy,
          eligibleCategoryIds:
            policy === 'OPEN_TO_SELECTED' ? normalizeEligibleCategoryIds(candidate.eligibleCategoryIds) : [],
          chestNumberMode: isOpen ? 'AUTO' : candidate.chestNumberMode,
          ...(isOpen ? { chestNumberStart: undefined } : {}),
        };
      });
      const starts = rebalanceAutoCategoryChestStarts(merged, counts);
      rebalancedList = merged.map(c => ({ ...c, chestNumberStart: starts.get(c.id) }));
    }

    setCategories(prev => rebalancedList ?? prev.map(c => {
      if (c.id === id) {
        return updatedCat ? updatedCat : { ...c, ...updated };
      }
      return c;
    }));

    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('fest_categories_v2');
        if (cached) {
          const list: Category[] = JSON.parse(cached);
          localStorage.setItem('fest_categories_v2', JSON.stringify(rebalancedList ?? list.map(c => {
            if (c.id === id) {
              return updatedCat ? updatedCat : { ...c, ...updated };
            }
            return c;
          })));
        }
      } catch (e) {
        console.warn('[FestContext] Error updating cached categories on update:', e);
      }
    }
  };

  const deleteCategory = async (id: string) => {
    // 1. Client-side guard: verify no active competitions are assigned to this category
    const dependentComps = competitions.filter(c => c.categoryId === id);
    if (dependentComps.length > 0) {
      const compNames = dependentComps.slice(0, 3).map(c => `"${c.name}"`).join(', ');
      const moreText = dependentComps.length > 3 ? ` and ${dependentComps.length - 3} more` : '';
      throw new Error(`Cannot delete category: ${dependentComps.length} active competition(s) (${compNames}${moreText}) are assigned to this category. Please reassign or delete them first.`);
    }

    // 2. In non-isolated mode, execute server deletion via Admin API
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) {
        throw new Error('Authentication required: Administrator sign-in is required to delete a category.');
      }
      const res = await fetch(`/api/admin/categories/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: scopedHeaders({
          Authorization: `Bearer ${token}`
        })
      });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(errPayload.error || `Failed to delete category (HTTP ${res.status})`);
      }
    }

    // 3. Update local state and localStorage cache only on success
    setCategories(prev => prev.filter(c => c.id !== id));

    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('fest_categories_v2');
        if (cached) {
          const list: Category[] = JSON.parse(cached);
          localStorage.setItem('fest_categories_v2', JSON.stringify(list.filter(c => c.id !== id)));
        }
      } catch (e) {
        console.warn('[FestContext] Error updating cached categories:', e);
      }
    }
  };

  const handleSetCurrentTeamUser = (teamUser: Team | null) => {
    setCurrentTeamUser(teamUser);
    if (teamUser) {
      // Do not overwrite live championship totals with the login/localStorage
      // snapshot. Firestore's teams collection remains authoritative for existing teams.
      setTeams(prev => (
        prev.some(team => team.id === teamUser.id)
          ? prev
          : [...prev, teamUser]
      ));
    }
  };

  const addTeam = async (teamData: Omit<Team, 'id' | 'totalPoints' | 'soloPoints' | 'groupPoints' | 'rank' | 'firstCount' | 'secondCount' | 'thirdCount' | 'contestantsCount' | 'eventsCount'> & { id?: string }) => {
    const optionalFields = teamData as Partial<Team>;
    const customId = optionalFields.id;
    const newId = customId || ('team-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6));
    let createdTeam: Team = {
      ...teamData,
      id: newId,
      contestantsCount: optionalFields.contestantsCount || 0,
      eventsCount: optionalFields.eventsCount || 0,
      totalPoints: optionalFields.totalPoints || 0,
      soloPoints: optionalFields.soloPoints || 0,
      groupPoints: optionalFields.groupPoints || 0,
      firstCount: optionalFields.firstCount || 0,
      secondCount: optionalFields.secondCount || 0,
      thirdCount: optionalFields.thirdCount || 0,
      rank: optionalFields.rank || (teams.length + 1)
    };
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Unauthorized: Administrator sign-in is required.');
      const res = await fetch('/api/admin/teams', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify(teamData),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not create team.');
      if (payload.team) createdTeam = payload.team as Team;
    }
    setTeams(prev => {
      const idx = prev.findIndex(t => t.id === createdTeam.id);
      if (idx !== -1) {
        const updated = [...prev];
        updated[idx] = { ...updated[idx], ...createdTeam };
        return updated;
      }
      return [...prev, createdTeam];
    });
  };

  const updateTeam = async (id: string, updated: Partial<Team>) => {
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Unauthorized: Administrator sign-in is required.');
      const res = await fetch(`/api/admin/teams/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify(updated),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not update team.');
    }
    setTeams(prev => prev.map(t => t.id === id ? { ...t, ...updated } : t));
  };

  const deleteTeam = async (id: string) => {
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Unauthorized: Administrator sign-in is required.');
      const res = await fetch(`/api/admin/teams/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: scopedHeaders({ Authorization: `Bearer ${token}` }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not delete team.');
    }
    setTeams(prev => prev.filter(t => t.id !== id));
  };

  const addCompetition = async (compData: Omit<Competition, 'id' | 'entriesCount'>) => {
    const normalizedCode = normalizeCompetitionCode(compData.code);
    if (!normalizedCode) throw new Error('Validation Error: Competition code is required.');

    const duplicateInState = findDuplicateCompetitionCode(competitions, normalizedCode);
    if (duplicateInState) {
      throw new Error(`Duplicate Competition Code: "${normalizedCode}" is already assigned to "${duplicateInState.name}". Edit the existing competition instead of creating another copy.`);
    }

    let newComp: Competition = {
      ...compData,
      code: normalizedCode,
      id: 'cmp-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6),
      entriesCount: 0
    };
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Unauthorized: Administrator sign-in is required.');
      const res = await fetch('/api/admin/competitions', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify({ ...compData, code: normalizedCode }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Failed to create competition.');
      if (payload.competition) newComp = payload.competition as Competition;
    }
    setCompetitions(prev => [...prev.filter(c => c.id !== newComp.id), newComp]);
  };

  const updateCompetition = async (id: string, updated: Partial<Competition>) => {
    let payload: Partial<Competition> = updated;
    if (updated.code !== undefined) {
      const normalizedCode = normalizeCompetitionCode(updated.code);
      if (!normalizedCode) {
        throw new Error('Validation Error: Competition code is required.');
      }
      const duplicateInState = findDuplicateCompetitionCode(competitions, normalizedCode, id);
      if (duplicateInState) {
        throw new Error(`Duplicate Competition Code: "${normalizedCode}" is already assigned to "${duplicateInState.name}".`);
      }
      payload = { ...updated, code: normalizedCode };
    }

    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Unauthorized: Administrator sign-in is required.');
      const res = await fetch(`/api/admin/competitions/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify(payload),
      });
      const resPayload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(resPayload.error || 'Failed to update competition.');
    }
    setCompetitions(prev => prev.map(c => c.id === id ? { ...c, ...payload } : c));
  };

  const deleteCompetition = async (id: string) => {
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) {
        throw new Error('Authentication required: Administrator sign-in is required to delete a competition.');
      }
      const res = await fetch(`/api/admin/competitions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: scopedHeaders({
          Authorization: `Bearer ${token}`
        })
      });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(errPayload.error || `Failed to delete competition (HTTP ${res.status})`);
      }
    }

    // 2. Safely update local state and cascade remove related records
    setCompetitions(prev => prev.filter(c => c.id !== id));
    setRawJudgeAssignments(prev => prev.filter(j => j.competitionId !== id));
    setRegistrations(prev => prev.filter(r => r.competitionId !== id));
    setSchedules(prev => prev.filter(s => s.competitionId !== id));
    setResults(prev => prev.filter(r => r.competitionId !== id && r.id !== `res-${id}`));

    // 3. Update points ledger and recalculate championship team points dynamically
    const remainingLedger = pointsLedger.filter(p => p.competitionId !== id);
    setPointsLedger(remainingLedger);
    const aggregated = recalculateTeamChampionship(initialBaseTeams, remainingLedger);
    setTeams(prev => prev.map(t => {
      const agg = aggregated.find(a => a.teamId === t.id);
      return agg ? {
        ...t,
        totalPoints: agg.totalPoints,
        soloPoints: agg.soloPoints,
        groupPoints: agg.groupPoints,
        firstCount: agg.firstCount,
        secondCount: agg.secondCount,
        thirdCount: agg.thirdCount,
        rank: agg.rank
      } : t;
    }));

    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('fest_competitions_v2');
        if (cached) {
          const list: Competition[] = JSON.parse(cached);
          localStorage.setItem('fest_competitions_v2', JSON.stringify(list.filter(c => c.id !== id)));
        }
      } catch (e) {
        console.warn('[FestContext] Error updating cached competitions:', e);
      }
    }
  };

  const applyCompetitionTeamLimit = async (
    maxEntriesPerTeam: number,
    targetType: CompetitionLimitScope = 'ALL'
  ) => {
    const normalizedLimit = normalizeMaxEntriesPerTeamInput(maxEntriesPerTeam);
    let updatedCount = competitions.filter(c => doesCompetitionMatchLimitScope(c.type, targetType)).length;

    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) {
        throw new Error('Authentication required: Sign in as an administrator to update competition limits.');
      }
      const res = await fetch('/api/admin/competitions/limit', {
        method: 'PATCH',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify({
          maxEntriesPerTeam: normalizedLimit,
          targetType,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        updatedCount?: number;
        maxEntriesPerTeam?: number;
        targetType?: CompetitionLimitScope;
      };
      if (!res.ok) {
        throw new Error(payload.error || 'Failed to update competition team limit.');
      }
      if (typeof payload.updatedCount === 'number') {
        updatedCount = payload.updatedCount;
      }
    }

    setCompetitions(prev =>
      prev.map(comp =>
        doesCompetitionMatchLimitScope(comp.type, targetType)
          ? { ...comp, maxEntriesPerTeam: normalizedLimit }
          : comp
      )
    );
    if (targetType === 'ALL') {
      setTheme(prev => ({ ...prev, defaultMaxEntriesPerTeam: normalizedLimit }));
    }

    return {
      updatedCount,
      maxEntriesPerTeam: normalizedLimit,
      targetType,
    };
  };

  const addParticipant = async (partData: Omit<Participant, 'id' | 'bib' | 'idStatus'>) => {
    let newParticipant: Participant;
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Unauthorized: Sign in before registering a participant.');
      if (!partData.teamId) throw new Error('Validation Error: Participant team is required.');

      const response = await fetch(`/api/team/${encodeURIComponent(partData.teamId)}/participants`, {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }),
        body: JSON.stringify(partData)
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Could not register the participant.');
      newParticipant = payload.participant as Participant;
    } else {
      const nextChestNum = computeNextCategoryChestNumber({
        categoryId: partData.categoryId,
        allCategories: categories,
        existingParticipants: participants,
      });
      newParticipant = {
        ...partData,
        id: 'part-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6),
        bib: formatChestNumber(nextChestNum),
        idStatus: 'GENERATED'
      };
    }

    setParticipants(prev => [...prev.filter(p => p.id !== newParticipant.id), newParticipant]);
    setTeams(prev => prev.map(t => t.id === partData.teamId ? { ...t, contestantsCount: t.contestantsCount + 1 } : t));
    return newParticipant;
  };

  const checkParticipantCategoryConflicts = useCallback(async (
    participantId: string,
    newCategoryId: string
  ): Promise<Array<{
    registrationId: string;
    registrationCode: string;
    competitionId: string;
    competitionName: string;
    competitionCode: string;
    competitionCategoryName: string;
  }>> => {
    const part = participants.find(p => p.id === participantId);
    if (!part) return [];
    if (part.categoryId === newCategoryId) return [];

    const allCats = categories;
    const targetCat = allCats.find(c => c.id === newCategoryId);
    const allComps = competitions;
    const relevantRegs: Registration[] = registrations.filter(
      r =>
        r.participantId === participantId ||
        r.groupLeaderId === participantId ||
        (Array.isArray(r.groupMemberIds) && r.groupMemberIds.includes(participantId))
    );

    const activeRegs = relevantRegs.filter(r => (r.status as string) !== 'REJECTED' && (r.status as string) !== 'CANCELLED');
    const simulatedParticipant: Participant = {
      ...part,
      categoryId: newCategoryId,
      categoryName: targetCat?.name || part.categoryName
    };

    const conflicts: Array<{
      registrationId: string;
      registrationCode: string;
      competitionId: string;
      competitionName: string;
      competitionCode: string;
      competitionCategoryName: string;
    }> = [];

    for (const reg of activeRegs) {
      const comp = allComps.find(c => c.id === reg.competitionId);
      if (!comp) continue;
      const compCat = allCats.find(c => c.id === comp.categoryId);
      const isEligible = isParticipantEligibleForCategory(simulatedParticipant, compCat, allCats);
      if (!isEligible) {
        conflicts.push({
          registrationId: reg.id,
          registrationCode: reg.code || 'REG',
          competitionId: comp.id,
          competitionName: comp.name || 'Competition',
          competitionCode: comp.code || 'CMP',
          competitionCategoryName: comp.categoryName || compCat?.name || 'Category'
        });
      }
    }

    return conflicts;
  }, [categories, competitions, isIsolatedDemoOrTest, participants, registrations]);

  const updateParticipant = async (id: string, updated: Partial<Participant>) => {
    const currentParticipant = participants.find(p => p.id === id);

    // F-01: Category Switching Validation (Enforce at Context / State Layer)
    if (updated.categoryId && currentParticipant && updated.categoryId !== currentParticipant.categoryId) {
      const conflicts = await checkParticipantCategoryConflicts(id, updated.categoryId);
      if (conflicts.length > 0) {
        const compList = conflicts.map(c => `${c.competitionCode} (${c.competitionName})`).join(', ');
        throw new Error(
          `Validation Error: Cannot change category for participant "${currentParticipant.name}". Conflicting active registrations exist in: ${compList}. Please resolve conflicting registrations first.`
        );
      }
    }

    // F-02: Team Switching Counter Synchronization
    const oldTeamId = currentParticipant?.teamId;
    const newTeamId = updated.teamId;
    const isTeamChanged = Boolean(newTeamId && oldTeamId && newTeamId !== oldTeamId);

    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Unauthorized: Sign in before updating a participant.');
      const response = await fetch(`/api/participants/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }),
        body: JSON.stringify(updated)
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || 'Failed to update participant.');
      }
    }

    // Synchronize local React state
    setParticipants(prev => prev.map(p => p.id === id ? { ...p, ...updated } : p));
    if (typeof updated.name === 'string' && updated.name.trim()) {
      const nextName = updated.name.trim();
      const primaryRegIds = new Set<string>();
      setRegistrations(prev =>
        prev.map(reg => {
          const isPrimary = reg.participantId === id || reg.groupLeaderId === id;
          if (isPrimary) primaryRegIds.add(reg.id);
          const nextRegName = reg.type === 'GROUP' ? `${nextName} & Team` : nextName;
          const nextSnapshots = Array.isArray(reg.groupMemberSnapshots)
            ? reg.groupMemberSnapshots.map(snap =>
                snap.id === id ? { ...snap, name: nextName } : snap
              )
            : reg.groupMemberSnapshots;
          if (!isPrimary && nextSnapshots === reg.groupMemberSnapshots) return reg;
          return {
            ...reg,
            ...(isPrimary ? { participantName: nextRegName } : {}),
            ...(nextSnapshots !== reg.groupMemberSnapshots ? { groupMemberSnapshots: nextSnapshots } : {}),
          };
        })
      );
      if (primaryRegIds.size > 0) {
        setResults(prev =>
          prev.map(res => {
            const expectedCandidateName = res.type === 'GROUP' ? `${nextName} & Team` : nextName;
            let changed = false;
            const nextRanks = res.ranks.map(rank => {
              if (primaryRegIds.has(rank.registrationId) && rank.candidateName !== expectedCandidateName) {
                changed = true;
                return { ...rank, candidateName: expectedCandidateName };
              }
              return rank;
            });
            return changed ? { ...res, ranks: nextRanks } : res;
          })
        );
      }
    }
    if (isTeamChanged) {
      setTeams(prev => prev.map(t => {
        if (t.id === oldTeamId) {
          return { ...t, contestantsCount: Math.max(0, (t.contestantsCount ?? 0) - 1) };
        }
        if (t.id === newTeamId) {
          return { ...t, contestantsCount: (t.contestantsCount ?? 0) + 1 };
        }
        return t;
      }));
    }
  };

  const deleteParticipant = async (id: string) => {
    const partToDelete = participants.find(p => p.id === id);
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Unauthorized: Sign in before deleting a participant.');
      const res = await fetch(`/api/participants/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: scopedHeaders({ Authorization: `Bearer ${token}` }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not delete participant.');
    }
    setParticipants(prev => prev.filter(p => p.id !== id));
    if (partToDelete?.teamId) {
      setTeams(prev => prev.map(t => t.id === partToDelete.teamId ? { ...t, contestantsCount: Math.max(0, t.contestantsCount - 1) } : t));
    }
  };

  const addRegistration = async (regData: Omit<Registration, 'id' | 'code' | 'registeredAt' | 'participantName' | 'participantId' | 'groupLeaderId'> & {
    participantName?: string;
    participantId?: string;
    groupLeaderId?: string;
    participantIds?: string[];
    groupLeaderIds?: string[];
    groupMemberIds?: string[];
  }) => {
    if (theme.registrationLocked) {
      throw new Error('Registration Locked: Competition registration is currently locked by festival administration.');
    }
    let newRegistrations: Registration[];
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Unauthorized: Sign in before registering for a competition.');
      if (!regData.teamId) throw new Error('Validation Error: Registration team is required.');

      const response = await fetch(`/api/team/${encodeURIComponent(regData.teamId)}/registrations`, {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }),
        body: JSON.stringify({
          competitionId: regData.competitionId,
          participantId: regData.participantId,
          participantIds: regData.participantIds,
          groupLeaderId: regData.groupLeaderId,
          groupLeaderIds: regData.groupLeaderIds,
          groupMemberIds: regData.groupMemberIds,
          groupMembers: regData.groupMembers
        })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Could not register for the competition.');
      newRegistrations = Array.isArray(payload.registrations)
        ? payload.registrations as Registration[]
        : payload.registration ? [payload.registration as Registration] : [];
      if (newRegistrations.length === 0) throw new Error('Registration was not confirmed by the server.');
    } else {
      const selectedIds = Array.from(new Set([
        ...(regData.participantIds || []),
        ...(regData.groupLeaderIds || []),
        ...(regData.participantId ? [regData.participantId] : []),
        ...(regData.groupLeaderId ? [regData.groupLeaderId] : [])
      ]));
      if (!selectedIds.length) throw new Error('Select at least one contestant or group leader.');
      const competition = competitions.find(item => item.id === regData.competitionId);
      const maxPerTeam = resolveMaxEntriesPerTeam(competition);
      const activeTeamCount = countActiveTeamEntriesForCompetition(
        registrations,
        regData.competitionId,
        regData.teamId
      );
      if (activeTeamCount + selectedIds.length > maxPerTeam) {
        throw new Error(
          `Validation Error: This team can register up to ${maxPerTeam} entr${maxPerTeam === 1 ? 'y' : 'ies'} for this competition; ${activeTeamCount} already registered.`
        );
      }
      let maxRegNum = 8820;
      for (const registration of registrations) {
        const num = parseInt((registration.code || '').replace('REG-', ''), 10);
        if (!isNaN(num) && num > maxRegNum) maxRegNum = num;
      }
      const selectedIsGroup = regData.type === 'GROUP';
      const selectedGroupMembers = selectedIsGroup ? Array.from(new Set(regData.groupMemberIds || [])) : [];
      const groupMemberParticipants = selectedGroupMembers.map(memberId => {
        const member = participants.find(item => item.id === memberId);
        if (!member || member.teamId !== regData.teamId) {
          throw new Error('A selected group member could not be found in the current team roster.');
        }
        return member;
      });
      if (selectedIsGroup && regData.groupMemberIds !== undefined) {
        const leaderId = selectedIds[0];
        if (selectedIds.length !== 1 || selectedGroupMembers.length !== Number(competition?.groupSize) - 1) {
          throw new Error(`Select one group leader and exactly ${Math.max(0, Number(competition?.groupSize || 0) - 1)} additional member(s).`);
        }
        if (selectedGroupMembers.includes(leaderId)) {
          throw new Error('The group leader cannot also be selected as an additional member.');
        }
      }
      newRegistrations = selectedIds.map((selectedId, index) => {
        const participant = participants.find(item => item.id === selectedId);
        if (!participant) throw new Error('A selected participant could not be found.');
        return {
          ...regData,
          participantId: selectedIsGroup ? undefined : selectedId,
          groupLeaderId: selectedIsGroup ? selectedId : undefined,
          groupMemberIds: selectedIsGroup ? selectedGroupMembers : undefined,
          groupMemberSnapshots: selectedIsGroup ? groupMemberParticipants.map(member => ({
            id: member.id, name: member.name, bib: member.bib || ''
          })) : undefined,
          participantName: selectedIsGroup ? `${participant.name} & Team` : participant.name,
          id: 'reg-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6) + '-' + index,
          code: `REG-${maxRegNum + index + 1}`,
          chestNumber: selectedIsGroup ? `GRP-${regData.teamCode}-${index + 1}` : participant.bib,
          registeredAt: new Date().toISOString()
        };
      });
      if (selectedIsGroup) {
        const groupRosterIds = new Set([...selectedIds, ...selectedGroupMembers]);
        setParticipants(prev => prev.map(participant =>
          groupRosterIds.has(participant.id)
            ? { ...participant, registeredEventIds: Array.from(new Set([...(participant.registeredEventIds || []), regData.competitionId])) }
            : participant
        ));
      }
    }

    setRegistrations(prev => {
      const newIds = new Set(newRegistrations.map(r => r.id));
      return [...prev.filter(r => !newIds.has(r.id)), ...newRegistrations];
    });
    setCompetitions(prev => prev.map(c => c.id === regData.competitionId
      ? { ...c, entriesCount: (c.entriesCount ?? 0) + newRegistrations.length }
      : c
    ));
  };

  const updateRegistrationStatus = async (id: string, status: 'APPROVED' | 'PENDING' | 'REJECTED' | 'CANCELLED') => {
    if (theme.registrationLocked) {
      throw new Error('Registration Locked: Competition registration is currently locked by festival administration.');
    }
    const existingReg = registrations.find(r => r.id === id);
    let targetCompId: string | undefined = existingReg?.competitionId;
    let targetPartId: string | undefined = existingReg?.participantId || existingReg?.groupLeaderId;
    let targetGroupMembers: string[] = Array.from(new Set([...(Array.isArray(existingReg?.groupMembers) ? existingReg.groupMembers : []), ...(Array.isArray(existingReg?.groupMemberIds) ? existingReg.groupMemberIds : [])]));
    let prevStatus: string | undefined = existingReg?.status;

    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Unauthorized: Sign in before updating registration status.');
      const res = await fetch(`/api/registrations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }),
        body: JSON.stringify({ status })
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        competitionId?: string;
        prevStatus?: string;
        affectedParticipantIds?: string[];
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not update registration status.');
      }
      targetCompId = data.competitionId || targetCompId;
      prevStatus = data.prevStatus || prevStatus;
      if (Array.isArray(data.affectedParticipantIds) && data.affectedParticipantIds.length) {
        targetPartId = data.affectedParticipantIds[0];
        targetGroupMembers = data.affectedParticipantIds.slice(1);
      }
    } else if (existingReg) {
      const wasActive = prevStatus !== 'REJECTED' && prevStatus !== 'CANCELLED';
      const willBeActive = status !== 'REJECTED' && status !== 'CANCELLED';
      if (!wasActive && willBeActive && existingReg.competitionId && existingReg.teamId) {
        const comp = competitions.find(c => c.id === existingReg.competitionId);
        const maxPerTeam = resolveMaxEntriesPerTeam(comp);
        const activeTeamEntriesCount = countActiveTeamEntriesForCompetition(
          registrations.filter(r => r.id !== id),
          existingReg.competitionId,
          existingReg.teamId
        );
        if (activeTeamEntriesCount >= maxPerTeam) {
          throw new Error(
            `Validation Error: This team can register up to ${maxPerTeam} entr${maxPerTeam === 1 ? 'y' : 'ies'} for this competition; ${activeTeamEntriesCount} already active.`
          );
        }
      }
    }

    // Synchronize local React state
    const resolvedPrevStatus = prevStatus || registrations.find(r => r.id === id)?.status;
    setRegistrations(prev => prev.map(r => r.id === id ? { ...r, status: status as 'APPROVED' | 'PENDING' | 'REJECTED' | 'CANCELLED' } : r));
    const wasActive = resolvedPrevStatus !== 'REJECTED' && resolvedPrevStatus !== 'CANCELLED';
    const isActive = status !== 'REJECTED' && status !== 'CANCELLED';

    if (wasActive && !isActive && targetCompId) {
      setCompetitions(prev => prev.map(c => c.id === targetCompId ? { ...c, entriesCount: Math.max(0, (c.entriesCount ?? 0) - 1) } : c));
    } else if (!wasActive && isActive && targetCompId) {
      setCompetitions(prev => prev.map(c => c.id === targetCompId ? { ...c, entriesCount: (c.entriesCount ?? 0) + 1 } : c));
    }

    if (targetCompId) {
      const allAffectedPartIds = Array.from(new Set([targetPartId, ...targetGroupMembers])).filter(Boolean) as string[];
      const otherActiveLocal = registrations.filter(r =>
        r.id !== id &&
        r.competitionId === targetCompId &&
        r.status !== 'REJECTED' &&
        r.status !== 'CANCELLED'
      );

      if (status === 'REJECTED' || status === 'CANCELLED') {
        setParticipants(prev => prev.map(p => {
          if (allAffectedPartIds.includes(p.id)) {
            const hasOtherActive = otherActiveLocal.some(r =>
              r.participantId === p.id ||
              r.groupLeaderId === p.id ||
              (Array.isArray(r.groupMembers) && r.groupMembers.includes(p.id)) ||
            (Array.isArray(r.groupMemberIds) && r.groupMemberIds.includes(p.id))
            );
            if (!hasOtherActive) {
              const existingEvents = p.registeredEventIds || [];
              return { ...p, registeredEventIds: existingEvents.filter(eId => eId !== targetCompId) };
            }
          }
          return p;
        }));
      } else if (status === 'APPROVED' || status === 'PENDING') {
        setParticipants(prev => prev.map(p => {
          if (allAffectedPartIds.includes(p.id)) {
            const existingEvents = p.registeredEventIds || [];
            return { ...p, registeredEventIds: Array.from(new Set([...existingEvents, targetCompId!])) };
          }
          return p;
        }));
      }
    }
  };

  const deleteRegistration = async (id: string) => {
    if (theme.registrationLocked) {
      throw new Error('Registration Locked: Competition registration is currently locked by festival administration.');
    }
    const regToDelete = registrations.find(r => r.id === id);
    let targetCompId = regToDelete?.competitionId;
    let targetPartId = regToDelete?.participantId || regToDelete?.groupLeaderId;
    let targetGroupMembers: string[] = Array.from(new Set([...(Array.isArray(regToDelete?.groupMembers) ? regToDelete.groupMembers : []), ...(Array.isArray(regToDelete?.groupMemberIds) ? regToDelete.groupMemberIds : [])]));
    let wasApproved = regToDelete ? (regToDelete.status === 'APPROVED' || !regToDelete.status) : false;

    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Unauthorized: Sign in before deleting a registration.');
      const res = await fetch(`/api/registrations/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: scopedHeaders({
          Authorization: `Bearer ${token}`
        })
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        competitionId?: string;
        wasApproved?: boolean;
        affectedParticipantIds?: string[];
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not delete registration.');
      }
      targetCompId = data.competitionId || targetCompId;
      if (typeof data.wasApproved === 'boolean') wasApproved = data.wasApproved;
      if (Array.isArray(data.affectedParticipantIds) && data.affectedParticipantIds.length) {
        targetPartId = data.affectedParticipantIds[0];
        targetGroupMembers = data.affectedParticipantIds.slice(1);
      }
    }

    // Synchronize local React state
    setRegistrations(prev => prev.filter(r => r.id !== id));
    if (wasApproved && targetCompId) {
      setCompetitions(prev => prev.map(c => c.id === targetCompId ? { ...c, entriesCount: Math.max(0, (c.entriesCount ?? 0) - 1) } : c));
    }
    if (targetCompId) {
      const allAffectedPartIds = Array.from(new Set([targetPartId, ...targetGroupMembers])).filter(Boolean) as string[];
      const otherActiveLocal = registrations.filter(r =>
        r.id !== id &&
        r.competitionId === targetCompId &&
        r.status !== 'REJECTED' &&
        r.status !== 'CANCELLED'
      );

      setParticipants(prev => prev.map(p => {
        if (allAffectedPartIds.includes(p.id)) {
          const hasOtherActive = otherActiveLocal.some(r =>
            r.participantId === p.id ||
            r.groupLeaderId === p.id ||
            (Array.isArray(r.groupMembers) && r.groupMembers.includes(p.id)) ||
            (Array.isArray(r.groupMemberIds) && r.groupMemberIds.includes(p.id))
          );
          if (!hasOtherActive) {
            const existingEvents = p.registeredEventIds || [];
            return { ...p, registeredEventIds: existingEvents.filter(eId => eId !== targetCompId) };
          }
        }
        return p;
      }));
    }
  };

  const addStage = async (stageData: Omit<Stage, 'id'>) => {
    const newId = 'stg-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
    let newStage: Stage = { ...stageData, id: newId };
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Unauthorized: Administrator sign-in is required.');
      const res = await fetch('/api/admin/stages', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify(stageData),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not create stage.');
      if (payload.stage) newStage = payload.stage as Stage;
    }
    setStages(prev => [...prev.filter(s => s.id !== newStage.id), newStage]);
  };

  const updateStage = async (id: string, updated: Partial<Stage>) => {
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Unauthorized: Administrator sign-in is required.');
      const res = await fetch(`/api/admin/stages/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify(updated),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not update stage.');
    }
    setStages(prev => prev.map(s => s.id === id ? { ...s, ...updated } : s));
  };

  const deleteStage = async (id: string) => {
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Unauthorized: Administrator sign-in is required.');
      const res = await fetch(`/api/admin/stages/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: scopedHeaders({ Authorization: `Bearer ${token}` }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not delete stage.');
    }
    setStages(prev => prev.filter(s => s.id !== id));
  };

  const addSchedule = async (slotData: Omit<ScheduleSlot, 'id'>) => {
    const newId = 'sch-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
    let newSlot: ScheduleSlot = { ...slotData, id: newId };
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) {
        throw new Error('Administrator sign-in is required to save schedule changes.');
      }
      const res = await fetch('/api/admin/schedules', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify(slotData),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not create schedule slot.');
      if (payload.schedule) newSlot = payload.schedule as ScheduleSlot;
    }
    setSchedules(prev => [...prev.filter(s => s.id !== newSlot.id), newSlot]);
  };

  const updateSchedule = async (id: string, updated: Partial<ScheduleSlot>) => {
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) {
        throw new Error('Administrator sign-in is required to save schedule changes.');
      }
      const res = await fetch(`/api/admin/schedules/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify(updated),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not update schedule slot.');
    }
    setSchedules(prev => prev.map(s => s.id === id ? { ...s, ...updated } : s));
  };

  const deleteSchedule = async (id: string) => {
    if (!isIsolatedDemoOrTest) {
      const token = await getSupabaseAccessToken();
      if (!token) {
        throw new Error('Administrator sign-in is required to save schedule changes.');
      }
      const res = await fetch(`/api/admin/schedules/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: scopedHeaders({ Authorization: `Bearer ${token}` }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not delete schedule slot.');
    }
    setSchedules(prev => prev.filter(s => s.id !== id));
  };

  const applyAutoSchedule = async (payload: {
    date: string;
    replaceExistingScheduledForSelected?: boolean;
    slots: Array<{
      competitionId: string;
      stageId: string;
      date: string;
      startTime: string;
      endTime: string;
      durationMinutes: number;
    }>;
    durationUpdates?: Record<string, number | null>;
  }) => {
    if (isIsolatedDemoOrTest) {
      const deletedSet = new Set<string>();
      const batchCompIds = new Set(payload.slots.map(s => s.competitionId));
      const newSlots: ScheduleSlot[] = payload.slots.map((s, idx) => {
        const comp = competitions.find(c => c.id === s.competitionId);
        const stage = stages.find(st => st.id === s.stageId);
        return {
          id: `sch-${Date.now().toString(36)}-${idx}`,
          competitionId: s.competitionId,
          competitionName: comp?.name || '',
          categoryName: comp?.categoryName || '',
          type: comp?.type || 'SOLO',
          stageId: s.stageId,
          stageName: stage?.name || '',
          date: s.date,
          startTime: s.startTime,
          endTime: s.endTime,
          status: 'SCHEDULED',
        };
      });
      if (payload.replaceExistingScheduledForSelected !== false) {
        for (const existing of schedules) {
          if (
            existing.date === payload.date &&
            batchCompIds.has(existing.competitionId) &&
            existing.status !== 'LIVE' &&
            existing.status !== 'COMPLETED'
          ) {
            deletedSet.add(existing.id);
          }
        }
      }
      setSchedules(prev => [...prev.filter(s => !deletedSet.has(s.id)), ...newSlots]);
      return { createdCount: newSlots.length };
    }

    const token = await getSupabaseAccessToken();
    if (!token) {
      throw new Error('Administrator sign-in is required to save auto-scheduled slots.');
    }
    const res = await fetch('/api/admin/schedules/auto-schedule', {
      method: 'POST',
      headers: scopedHeaders({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      }),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not save auto-scheduled timetable.');
    }

    const deletedIds = new Set<string>(Array.isArray(data.deletedScheduleIds) ? data.deletedScheduleIds : []);
    const createdSlots = Array.isArray(data.schedules) ? (data.schedules as ScheduleSlot[]) : [];
    const createdIds = new Set(createdSlots.map(s => s.id));
    setSchedules(prev => [
      ...prev.filter(s => !deletedIds.has(s.id) && !createdIds.has(s.id)),
      ...createdSlots,
    ]);

    if (Array.isArray(data.updatedCompetitions) && data.updatedCompetitions.length > 0) {
      const updatedMap = new Map(
        (data.updatedCompetitions as Competition[]).map(c => [c.id, c])
      );
      setCompetitions(prev =>
        prev.map(existing => {
          const updated = updatedMap.get(existing.id);
          return updated ? { ...existing, ...updated, entriesCount: existing.entriesCount } : existing;
        })
      );
    }

    return { createdCount: createdSlots.length };
  };

  // Secure Judge Assignment
  const addOrUpdateJudgeAssignment = async (params: {
    competitionId: string;
    judgeName: string;
    judgePhone: string;
    stageName?: string;
    autoRevokeExpired?: boolean;
  }): Promise<{ assignmentId: string; accessCode: string; oneTimeSecret: string; directUrl: string; autoRevokedExpiredCount?: number }> => {
    const comp = competitions.find(c => c.id === params.competitionId);
    const shouldAutoRevokeExpired = params.autoRevokeExpired !== false;
    let assignment: MarkEntry;
    let oneTimeSecret: string;
    let directUrl: string;
    let autoRevokedIds: string[] = [];

    if (isIsolatedDemoOrTest) {
      const creds = await createJudgeAssignment({
        id: 'asgn-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6),
        judgeName: params.judgeName,
        judgePhone: params.judgePhone,
        competitionId: params.competitionId,
        competitionCode: comp ? comp.code : 'CMP-X',
        competitionName: comp ? comp.name : 'Unknown Competition',
        stageName: params.stageName || (comp ? comp.stageName : 'Main Stage')
      });
      assignment = {
        id: creds.assignment.id,
        competitionId: params.competitionId,
        competitionName: comp ? comp.name : 'Unknown Competition',
        competitionCode: comp ? comp.code : 'CMP-X',
        categoryName: comp ? comp.categoryName : 'General',
        type: comp ? comp.type : 'SOLO',
        judgeName: params.judgeName,
        judgePhone: params.judgePhone,
        accessCode: creds.assignment.accessCode,
        secretHash: creds.assignment.secretHash,
        salt: creds.assignment.salt,
        expiresAt: creds.assignment.expiresAt,
        issuedAt: creds.assignment.issuedAt,
        revoked: false,
        status: 'NOT_STARTED',
        scores: []
      };
      oneTimeSecret = creds.oneTimeSecret;
      directUrl = creds.directLoginUrl;
      if (shouldAutoRevokeExpired) {
        const nowMs = Date.now();
        autoRevokedIds = markEntries
          .filter(entry => entry.competitionId === params.competitionId && isJudgeAssignmentExpired(entry, nowMs))
          .map(entry => entry.id);
      }
    } else {
      const token = await getSupabaseAccessToken();
      if (!token) {
        throw new Error('Unauthorized: Sign in as an administrator before assigning judges.');
      }

      const response = await fetch('/api/admin/judge-assignments', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }),
        body: JSON.stringify({
          competitionId: params.competitionId,
          judgeName: params.judgeName,
          judgePhone: params.judgePhone,
          autoRevokeExpired: shouldAutoRevokeExpired
        })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || 'Could not create the judge assignment.');
      }

      assignment = {
        ...payload.assignment,
        status: 'NOT_STARTED',
        scores: []
      } as MarkEntry;
      oneTimeSecret = payload.oneTimeSecret;
      directUrl = payload.directUrl;
      if (Array.isArray(payload.autoRevokedExpiredIds)) {
        autoRevokedIds = payload.autoRevokedExpiredIds.filter((id: unknown): id is string => typeof id === 'string');
      }
    }

    const revokedSet = new Set(autoRevokedIds);
    setMarkEntries(prev => [
      ...prev
        .filter(m => m.id !== assignment.id)
        .map(m => (revokedSet.has(m.id) ? { ...m, revoked: true, status: 'REVOKED' as const } : m)),
      assignment
    ]);

    return {
      assignmentId: assignment.id,
      accessCode: assignment.accessCode,
      oneTimeSecret,
      directUrl,
      autoRevokedExpiredCount: autoRevokedIds.length
    };
  };

  const revokeJudgeAssignment = async (
    markEntryId: string
  ): Promise<{ resultRefreshWarning?: string }> => {
    const assignment = markEntries.find(entry => entry.id === markEntryId);
    if (!assignment) {
      throw new Error('The selected judge assignment could not be found. Refresh the page and try again.');
    }
    if (assignment.revoked || assignment.status === 'REVOKED') {
      throw new Error('This judge assignment has already been removed.');
    }
    if (assignment.status === 'SUBMITTED') {
      throw new Error('This judge has already submitted final marks. Submitted assignments cannot be removed.');
    }

    if (isIsolatedDemoOrTest) {
      const existingResult = results.find(result => result.competitionId === assignment.competitionId);
      if (existingResult && ['PUBLISHED', 'READY_TO_PUBLISH'].includes(existingResult.resultStatus)) {
        throw new Error('This competition has entered result publication. Judge assignments can no longer be changed.');
      }

      const nowMs = Date.now();
      const remainingAssignments = markEntries.filter(entry =>
        entry.competitionId === assignment.competitionId &&
        entry.id !== markEntryId &&
        isJudgeAssignmentActive(entry, nowMs)
      );
      if (remainingAssignments.length === 0) {
        throw new Error('At least one active judge must remain assigned to this competition.');
      }

      setMarkEntries(prev => prev.map(entry =>
        entry.id === markEntryId
          ? { ...entry, revoked: true, status: 'REVOKED' }
          : entry
      ));

      const allRemainingJudgesSubmitted = remainingAssignments.every(entry => entry.status === 'SUBMITTED');
      setResults(prev => prev.map(result => result.competitionId === assignment.competitionId
        ? {
            ...result,
            marksStatus: allRemainingJudgesSubmitted ? 'COMPLETE' : 'PARTIAL',
            resultStatus: allRemainingJudgesSubmitted ? 'READY_FOR_REVIEW' : 'AWAITING_MARKS'
          }
        : result
      ));
      return {};
    }

    const token = await getSupabaseAccessToken();
    if (!token) {
      throw new Error('Administrator sign-in is required to remove a judge.');
    }

    const response = await fetch('/api/admin/judge-assignments/revoke', {
      method: 'POST',
      headers: scopedHeaders({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      }),
      body: JSON.stringify({ assignmentId: markEntryId })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        typeof payload.error === 'string'
          ? payload.error
          : 'Could not remove the judge assignment.'
      );
    }

    // Firestore onSnapshot will also deliver this change; update local state
    // immediately after the server confirms the transactional revocation.
    setMarkEntries(prev => prev.map(entry =>
      entry.id === markEntryId
        ? { ...entry, revoked: true, status: 'REVOKED' }
        : entry
    ));

    return {
      resultRefreshWarning: typeof payload.resultRefreshWarning === 'string'
        ? payload.resultRefreshWarning
        : undefined
    };
  };

  const revokeExpiredJudgeAssignments = async (options?: { competitionId?: string }) => {
    const targetCompetitionId = options?.competitionId?.trim() || '';

    if (isIsolatedDemoOrTest) {
      const nowMs = Date.now();
      const revokedIds: string[] = [];
      const affectedCompetitions: string[] = [];
      const skippedCompetitions: Array<{ competitionId: string; competitionName: string; reason: string; expiredCount: number }> = [];

      const byComp = new Map<string, MarkEntry[]>();
      markEntries.forEach(entry => {
        if (targetCompetitionId && entry.competitionId !== targetCompetitionId) return;
        if (!isJudgeAssignmentExpired(entry, nowMs)) return;
        const list = byComp.get(entry.competitionId) || [];
        list.push(entry);
        byComp.set(entry.competitionId, list);
      });

      const compReadyUpdates = new Map<string, boolean>();
      for (const [compId, expiredList] of byComp.entries()) {
        const existingResult = results.find(result => result.competitionId === compId);
        if (existingResult && ['PUBLISHED', 'READY_TO_PUBLISH'].includes(existingResult.resultStatus)) {
          skippedCompetitions.push({
            competitionId: compId,
            competitionName: expiredList[0]?.competitionName || compId,
            reason: 'Result publication has already started for this competition.',
            expiredCount: expiredList.length
          });
          continue;
        }
        const expiredSet = new Set(expiredList.map(item => item.id));
        const remainingValid = markEntries.filter(entry =>
          entry.competitionId === compId &&
          !expiredSet.has(entry.id) &&
          isJudgeAssignmentActive(entry, nowMs)
        );
        if (remainingValid.length === 0) {
          skippedCompetitions.push({
            competitionId: compId,
            competitionName: expiredList[0]?.competitionName || compId,
            reason: 'No active or submitted judge would remain; assign a replacement judge first.',
            expiredCount: expiredList.length
          });
          continue;
        }
        revokedIds.push(...expiredList.map(item => item.id));
        affectedCompetitions.push(compId);
        compReadyUpdates.set(compId, remainingValid.every(item => item.status === 'SUBMITTED'));
      }

      if (revokedIds.length > 0) {
        const revokedSet = new Set(revokedIds);
        setMarkEntries(prev => prev.map(entry =>
          revokedSet.has(entry.id) ? { ...entry, revoked: true, status: 'REVOKED' } : entry
        ));
        setResults(prev => prev.map(result => {
          if (!compReadyUpdates.has(result.competitionId)) return result;
          const allSubmitted = compReadyUpdates.get(result.competitionId)!;
          return {
            ...result,
            marksStatus: allSubmitted ? 'COMPLETE' : 'PARTIAL',
            resultStatus: allSubmitted ? 'READY_FOR_REVIEW' : 'AWAITING_MARKS'
          };
        }));
      }

      return {
        revokedCount: revokedIds.length,
        revokedIds,
        affectedCompetitions,
        skippedCount: skippedCompetitions.reduce((sum, item) => sum + item.expiredCount, 0),
        skippedCompetitions,
        resultRefreshWarnings: []
      };
    }

    const token = await getSupabaseAccessToken();
    if (!token) {
      throw new Error('Administrator sign-in is required to revoke expired judge links.');
    }

    const response = await fetch('/api/admin/judge-assignments/revoke-expired', {
      method: 'POST',
      headers: scopedHeaders({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      }),
      body: JSON.stringify(targetCompetitionId ? { competitionId: targetCompetitionId } : {})
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        typeof payload.error === 'string'
          ? payload.error
          : 'Could not revoke expired judge assignments.'
      );
    }

    const revokedIds: string[] = Array.isArray(payload.revokedIds)
      ? payload.revokedIds.filter((id: unknown): id is string => typeof id === 'string')
      : [];
    if (revokedIds.length > 0) {
      const revokedSet = new Set(revokedIds);
      setMarkEntries(prev => prev.map(entry =>
        revokedSet.has(entry.id) ? { ...entry, revoked: true, status: 'REVOKED' } : entry
      ));
    }

    return {
      revokedCount: typeof payload.revokedCount === 'number' ? payload.revokedCount : revokedIds.length,
      revokedIds,
      affectedCompetitions: Array.isArray(payload.affectedCompetitions) ? payload.affectedCompetitions : [],
      skippedCount: typeof payload.skippedCount === 'number' ? payload.skippedCount : 0,
      skippedCompetitions: Array.isArray(payload.skippedCompetitions) ? payload.skippedCompetitions : [],
      resultRefreshWarnings: Array.isArray(payload.resultRefreshWarnings) ? payload.resultRefreshWarnings : []
    };
  };

  // Task 2: Fix Result Publication Logic
  // When a judge submits marks, update result to READY_FOR_REVIEW.
  // DO NOT award championship points here!
  const submitJudgeMarks = (markEntryId: string, scores: MarkEntry['scores'], verificationHash?: string) => {
    const assignment = markEntries.find(m => m.id === markEntryId);

    setMarkEntries(prev => prev.map(m => {
      if (m.id === markEntryId) {
        return {
          ...m,
          status: 'SUBMITTED',
          submittedAt: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
          verificationHash: verificationHash || 'SHA256:' + Math.random().toString(36).substring(2, 15),
          scores
        };
      }
      return m;
    }));

    if (assignment) {
      // A competition is review-ready only after every active assigned judge has submitted.
      // The current submission is included even though React state updates asynchronously.
      const competitionAssignments = markEntries.filter(entry =>
        entry.competitionId === assignment.competitionId &&
        !entry.revoked &&
        entry.status !== 'REVOKED' &&
        entry.status !== 'EXPIRED'
      );
      const allJudgesSubmitted = competitionAssignments.length > 0 &&
        competitionAssignments.every(entry => entry.id === markEntryId || entry.status === 'SUBMITTED');
      const marksStatus: CompetitionResult['marksStatus'] = allJudgesSubmitted ? 'COMPLETE' : 'PARTIAL';
      const resultStatus: ResultStatus = allJudgesSubmitted ? 'READY_FOR_REVIEW' : 'AWAITING_MARKS';

      setResults(prev => {
        const existing = prev.find(r => r.competitionId === assignment.competitionId);
        if (existing) {
          return prev.map(r => r.id === existing.id
            ? { ...r, resultStatus, marksStatus }
            : r
          );
        }

        const comp = competitions.find(c => c.id === assignment.competitionId);
        const newRes: CompetitionResult = {
          id: 'res-' + (prev.length + 1),
          competitionId: assignment.competitionId,
          competitionCode: assignment.competitionCode,
          competitionName: assignment.competitionName,
          categoryName: assignment.categoryName,
          type: assignment.type,
          stageName: comp ? comp.stageName : 'Main Stage',
          marksStatus,
          resultStatus,
          ranks: [],
          posterReleased: false
        };
        return [...prev, newRes];
      });
    }
  };

  const updateResultStatus = (resultId: string, status: ResultStatus) => {
    setResults(prev => prev.map(r => r.id === resultId ? { ...r, resultStatus: status } : r));
  };

  const postAdminResultAction = async (
    resultId: string,
    action: 'CONFIRM' | 'PUBLISH' | 'UNPUBLISH' | 'ANNOUNCE' | 'UNANNOUNCE',
    payload: Record<string, unknown> = {}
  ) => {
    const token = await getSupabaseAccessToken();
    if (!token) {
      throw new Error('Unauthorized: Sign in as an administrator before managing results.');
    }

    const response = await fetch(`/api/admin/results/${encodeURIComponent(resultId)}`, {
      method: 'POST',
      headers: scopedHeaders({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      }),
      body: JSON.stringify({ action, ...payload })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(result.error || `Could not ${action.toLowerCase()} the result.`);
    }
    return result;
  };

  const confirmResultPositionsAndGrades = async (resultId: string, ranks: ResultRank[]) => {
    if (!isIsolatedDemoOrTest) {
      const response = await postAdminResultAction(resultId, 'CONFIRM', { ranks });
      setResults(prev => prev.map(r => r.id === resultId
        ? { ...r, resultStatus: 'READY_TO_PUBLISH', ranks: response.ranks || ranks }
        : r
      ));
      return;
    }

    setResults(prev => prev.map(r => {
      if (r.id === resultId) {
        return {
          ...r,
          resultStatus: 'READY_TO_PUBLISH',
          ranks
        };
      }
      return r;
    }));
  };

  // Official Result Publication: Commits points to Points Ledger and updates team championship points
  const publishResult = async (resultId: string, options?: { markAnnounced?: boolean }) => {
    if (!isIsolatedDemoOrTest) {
      await postAdminResultAction(
        resultId,
        'PUBLISH',
        options?.markAnnounced ? { markAnnounced: true } : {}
      );
      return;
    }

    const targetResult = results.find(r => r.id === resultId);
    if (!targetResult) return;

    const comp = competitions.find(c => c.id === targetResult.competitionId);
    const compType = targetResult.type || (comp ? comp.type : 'SOLO');

    // 1. Commit to ledger (idempotent)
    const ranksInput = targetResult.ranks.map(rk => ({
      registrationId: rk.registrationId,
      bib: rk.bib,
      candidateName: rk.candidateName,
      teamId: rk.teamId,
      teamCode: rk.teamCode,
      teamName: rk.teamName,
      score: rk.score,
      rank: rk.rank,
      grade: rk.grade
    }));

    const newLedger = commitResultToLedger(
      resultId,
      {
        id: targetResult.competitionId,
        code: targetResult.competitionCode,
        name: targetResult.competitionName,
        type: compType
      },
      ranksInput,
      pointsLedger
    );

    setPointsLedger(newLedger);

    // 2. Recalculate team points dynamically from the ledger
    const aggregated = recalculateTeamChampionship(initialBaseTeams, newLedger);
    setTeams(prev => prev.map(t => {
      const agg = aggregated.find(a => a.teamId === t.id);
      return agg ? {
        ...t,
        totalPoints: agg.totalPoints,
        soloPoints: agg.soloPoints,
        groupPoints: agg.groupPoints,
        firstCount: agg.firstCount,
        secondCount: agg.secondCount,
        thirdCount: agg.thirdCount,
        rank: agg.rank
      } : t;
    }));

    // 3. Mark result as published
    const announcedAt = options?.markAnnounced ? new Date().toISOString() : undefined;
    setResults(prev => prev.map(r => {
      if (r.id === resultId) {
        return {
          ...r,
          resultStatus: 'PUBLISHED',
          publishedDate: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
          ...(options?.markAnnounced ? { announced: true, announcedAt } : {})
        };
      }
      return r;
    }));
  };

  const setResultAnnounced = async (resultId: string, announced: boolean) => {
    if (!isIsolatedDemoOrTest) {
      const response = await postAdminResultAction(resultId, announced ? 'ANNOUNCE' : 'UNANNOUNCE');
      setResults(prev => prev.map(r => r.id === resultId
        ? {
            ...r,
            announced,
            announcedAt: typeof response.announcedAt === 'string' ? response.announcedAt : undefined,
            announcedBy: typeof response.announcedBy === 'string' ? response.announcedBy : undefined,
          }
        : r
      ));
      return;
    }

    const now = new Date().toISOString();
    setResults(prev => prev.map(r => r.id === resultId
      ? {
          ...r,
          announced,
          announcedAt: announced ? now : undefined,
          announcedBy: announced ? 'demo-admin' : undefined,
        }
      : r
    ));
  };

  // Result Unpublishing / Revision Reversal
  const unpublishResult = async (resultId: string, reason: string = 'Administrative review') => {
    if (!isIsolatedDemoOrTest) {
      await postAdminResultAction(resultId, 'UNPUBLISH', { reason });
      return;
    }

    // 1. Reverse ledger entries
    const newLedger = reverseResultInLedger(resultId, pointsLedger, reason);
    setPointsLedger(newLedger);

    // 2. Recalculate team points
    const aggregated = recalculateTeamChampionship(initialBaseTeams, newLedger);
    setTeams(prev => prev.map(t => {
      const agg = aggregated.find(a => a.teamId === t.id);
      return agg ? {
        ...t,
        totalPoints: agg.totalPoints,
        soloPoints: agg.soloPoints,
        groupPoints: agg.groupPoints,
        firstCount: agg.firstCount,
        secondCount: agg.secondCount,
        thirdCount: agg.thirdCount,
        rank: agg.rank
      } : t;
    }));

    // 3. Set status to REVISION_REQUIRED
    setResults(prev => prev.map(r => {
      if (r.id === resultId) {
        return {
          ...r,
          resultStatus: 'REVISION_REQUIRED',
          publishedDate: undefined,
          announced: false,
          announcedAt: undefined,
          announcedBy: undefined
        };
      }
      return r;
    }));
  };

  const updatePosterConfig = async (resultId: string, config: PosterConfig, release?: boolean): Promise<void> => {
    const token = await getSupabaseAccessToken();
    if (!token) throw new Error('Sign in as an administrator to save or publish a poster.');
    const response = await fetch(`/api/posters/results/${encodeURIComponent(resultId)}`, {
      method: 'PUT',
      headers: scopedHeaders({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }),
      body: JSON.stringify({ config, ...(release !== undefined ? { release } : {}) }),
    });
    const data = await response.json() as { poster?: PosterMediaRecord; error?: string };
    if (!response.ok || !data.poster) throw new Error(data.error || 'Could not save this poster. Please try again.');
    posterRevision.current++;
    const poster = data.poster;
    setPosterMedia(previous => ({ ...previous, [resultId]: poster }));
  };

  const cleanupOrphanedJudgeAssignments = useCallback(async (options?: { dryRun?: boolean; confirm?: boolean }) => {
    const token = !isIsolatedDemoOrTest ? await getSupabaseAccessToken() : null;
    if (isIsolatedDemoOrTest || !token) {
      return {
        success: true,
        dryRun: options?.dryRun ?? true,
        requiresConfirmation: false,
        totalOrphaned: 0,
        removedJudgeAssignments: 0,
        removedMarkEntries: 0,
        message: 'No actions performed in demo/unauthenticated mode.'
      };
    }

    try {
      const isDryRun = options?.dryRun ?? (!options?.confirm);
      const isConfirmed = options?.confirm === true;

      const res = await fetch('/api/admin/judge-assignments/cleanup-orphaned', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }),
        body: JSON.stringify({
          dryRun: isDryRun,
          confirm: isConfirmed
        })
      });

      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(errPayload.error || `Failed to clean up orphaned assignments (HTTP ${res.status})`);
      }

      const data = await res.json();
      if (data.confirmed && (data.removedJudgeAssignments > 0 || data.removedMarkEntries > 0)) {
        setRawJudgeAssignments(prev => {
          const validCompIds = new Set(competitions.map(c => c.id));
          return prev.filter(entry => validCompIds.has(entry.competitionId));
        });
      }
      return data;
    } catch (err) {
      console.warn('[FestContext] Cleanup orphaned judge assignments failed:', err);
      throw err;
    }
  }, [isIsolatedDemoOrTest, competitions, scopedHeaders]);

  return (
    <FestContext.Provider
      value={{
        theme: effectiveTheme,
        localizedTheme,
        activeLocale,
        setActiveLocale,
        isRtl,
        setThemePreviewOverride,
        themeSyncState,
        updateTheme,
        categories,
        categoriesSyncState,
        addCategory,
        updateCategory,
        deleteCategory,
        teams,
        teamsSyncState,
        addTeam,
        updateTeam,
        deleteTeam,
        competitions,
        competitionsSyncState,
        addCompetition,
        updateCompetition,
        deleteCompetition,
        applyCompetitionTeamLimit,
        participants,
        participantsSyncState,
        addParticipant,
        updateParticipant,
        deleteParticipant,
        checkParticipantCategoryConflicts,
        registrations,
        registrationsSyncState,
        lockedRegistrationIds,
        addRegistration,
        updateRegistrationStatus,
        deleteRegistration,
        stages,
        stagesSyncState,
        addStage,
        updateStage,
        deleteStage,
        schedules,
        schedulesSyncState,
        addSchedule,
        updateSchedule,
        deleteSchedule,
        applyAutoSchedule,
        markEntries,
        markEntriesSyncState,
        addOrUpdateJudgeAssignment,
        submitJudgeMarks,
        revokeJudgeAssignment,
        revokeExpiredJudgeAssignments,
        cleanupOrphanedJudgeAssignments,
        results,
        resultsSyncState,
        topScorersSyncState,
        pointsLedger,
        publishResult,
        unpublishResult,
        setResultAnnounced,
        updateResultStatus,
        confirmResultPositionsAndGrades,
        updatePosterConfig,
        currentTeamUser,
        setCurrentTeamUser: handleSetCurrentTeamUser,
        festival: initialFestival,
        festivalId: PRIMARY_FESTIVAL_ID,
        festivalSlug: PRIMARY_FESTIVAL_ID,
        portalUrls,
        scopedHeaders
      }}
    >
      {children}
    </FestContext.Provider>
  );
}

export function useFest() {
  const context = useContext(FestContext);
  if (!context) {
    throw new Error('useFest must be used within a FestProvider');
  }
  return context;
}

export function useSafeFest() {
  return useContext(FestContext);
}

export { defaultTheme };
