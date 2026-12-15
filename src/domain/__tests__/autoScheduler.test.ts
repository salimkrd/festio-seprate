import { describe, expect, it } from 'vitest';
import {
  generateAutoSchedule,
  validatePreviewSlotConflicts,
  type AutoSchedulerDataset,
} from '@/domain/autoScheduler';
import type { Category, Competition, Registration, ScheduleSlot, Stage } from '@/types/fest';

const makeCategory = (
  id: string,
  name: string,
  eligibility: Category['participantEligibility'] = 'CATEGORY_ONLY',
  eligibleCategoryIds?: string[]
): Category => ({
  id,
  name,
  code: id.toUpperCase(),
  eligibility: '',
  ageRange: '',
  classRange: '',
  enrolledCount: 0,
  competitionsCount: 0,
  status: 'ACTIVE',
  participantEligibility: eligibility,
  ...(eligibleCategoryIds ? { eligibleCategoryIds } : {}),
});

const makeStage = (
  id: string,
  name: string,
  stageMode: Stage['stageMode'] = 'BOTH'
): Stage => ({
  id,
  code: id.toUpperCase(),
  name,
  venue: name,
  stageMode,
  capacity: 200,
  managerName: '',
  managerPhone: '',
  audioVisualStatus: 'OPERATIONAL',
});

const makeComp = (overrides: Partial<Competition> & { id: string; name: string; categoryId: string; categoryName: string }): Competition => ({
  code: overrides.id.toUpperCase(),
  type: 'SOLO',
  performanceMode: 'STAGE',
  entriesCount: 5,
  stageId: '',
  stageName: '',
  assignedJudges: [],
  status: 'SCHEDULED',
  date: '',
  timeSlot: '',
  durationMinutes: 60,
  configuredDurationMinutes: 45,
  maxEntriesPerTeam: 2,
  criteria: [],
  ...overrides,
});

const makeReg = (
  id: string,
  competitionId: string,
  participantId: string,
  extra?: Partial<Registration>
): Registration => ({
  id,
  code: id.toUpperCase(),
  participantId,
  participantName: `Student ${participantId}`,
  teamId: 'team-1',
  teamCode: 'T1',
  teamName: 'Team 1',
  categoryId: 'cat-jr',
  categoryName: 'Junior',
  competitionId,
  competitionName: competitionId,
  type: 'SOLO',
  chestNumber: `10${id}`,
  status: 'APPROVED',
  registeredAt: '2026-10-01T00:00:00Z',
  ...extra,
});

describe('Festival Auto Scheduler Domain Engine', () => {
  it('warns and skips competitions with missing optional time unless fallback is opted in', () => {
    const dataset: AutoSchedulerDataset = {
      categories: [makeCategory('cat-jr', 'Junior')],
      stages: [makeStage('stg-1', 'Main Stage', 'STAGE')],
      competitions: [
        makeComp({ id: 'c1', name: 'Elocution', categoryId: 'cat-jr', categoryName: 'Junior', configuredDurationMinutes: 40 }),
        makeComp({ id: 'c2', name: 'Story Telling', categoryId: 'cat-jr', categoryName: 'Junior', configuredDurationMinutes: null }),
      ],
      registrations: [],
      existingSchedules: [],
    };

    const strictResult = generateAutoSchedule(dataset, {
      date: '2026-10-16',
      timeWindows: [{ startTime: '09:00', endTime: '11:00' }],
      selectedStageIds: ['stg-1'],
      selectedCompetitionIds: ['c1', 'c2'],
      missingDurationBehavior: 'WARN_AND_SKIP',
    });

    expect(strictResult.placedSlots.map(s => s.competitionId)).toEqual(['c1']);
    expect(strictResult.unplacedItems).toHaveLength(1);
    expect(strictResult.unplacedItems[0]).toMatchObject({
      competitionId: 'c2',
      reasonCode: 'MISSING_DURATION',
    });
    expect(strictResult.warnings.length).toBeGreaterThan(0);

    const fallbackResult = generateAutoSchedule(dataset, {
      date: '2026-10-16',
      timeWindows: [{ startTime: '09:00', endTime: '11:00' }],
      selectedStageIds: ['stg-1'],
      selectedCompetitionIds: ['c1', 'c2'],
      missingDurationBehavior: 'USE_FALLBACK_WITH_WARNING',
      fallbackDurationMinutes: 35,
    });

    expect(fallbackResult.placedSlots).toHaveLength(2);
    const c2Slot = fallbackResult.placedSlots.find(s => s.competitionId === 'c2');
    expect(c2Slot?.durationMinutes).toBe(35);
    expect(c2Slot?.durationSource).toBe('FALLBACK');
    expect(c2Slot?.warnings[0]).toContain('fallback');
  });

  it('allows Junior and Senior in parallel on two stages, and allows General when zero participants overlap while blocking overlapping students (including group members)', () => {
    const dataset: AutoSchedulerDataset = {
      categories: [
        makeCategory('cat-jr', 'Junior', 'CATEGORY_ONLY'),
        makeCategory('cat-sr', 'Senior', 'CATEGORY_ONLY'),
        makeCategory('cat-gen', 'General', 'OPEN_TO_ALL'),
      ],
      stages: [
        makeStage('stg-1', 'Stage 1', 'STAGE'),
        makeStage('stg-2', 'Stage 2', 'STAGE'),
      ],
      competitions: [
        makeComp({ id: 'jr-song', name: 'Junior Song', categoryId: 'cat-jr', categoryName: 'Junior', configuredDurationMinutes: 45 }),
        makeComp({ id: 'sr-speech', name: 'Senior Speech', categoryId: 'cat-sr', categoryName: 'Senior', configuredDurationMinutes: 45 }),
        makeComp({ id: 'gen-safe', name: 'General Quiz', categoryId: 'cat-gen', categoryName: 'General', configuredDurationMinutes: 45 }),
        makeComp({
          id: 'gen-shared',
          name: 'General Group Mime',
          categoryId: 'cat-gen',
          categoryName: 'General',
          type: 'GROUP',
          configuredDurationMinutes: 45,
        }),
      ],
      registrations: [
        makeReg('1', 'jr-song', 'p-jr-1'),
        makeReg('2', 'sr-speech', 'p-sr-1'),
        makeReg('3', 'gen-safe', 'p-other-1'), // does not overlap with p-jr-1 or p-sr-1
        makeReg('4', 'gen-shared', 'p-leader-9', {
          type: 'GROUP',
          groupMemberIds: ['p-jr-1'], // group member overlaps with jr-song!
        }),
      ],
      existingSchedules: [],
    };

    const result = generateAutoSchedule(dataset, {
      date: '2026-10-16',
      timeWindows: [{ startTime: '09:00', endTime: '11:00' }],
      selectedStageIds: ['stg-1', 'stg-2'],
      selectedCompetitionIds: ['jr-song', 'sr-speech', 'gen-safe', 'gen-shared'],
      participantBufferMinutes: 10,
    });

    expect(result.placedSlots).toHaveLength(4);
    const byId = new Map(result.placedSlots.map(s => [s.competitionId, s]));

    const jr = byId.get('jr-song')!;
    const sr = byId.get('sr-speech')!;
    const genSafe = byId.get('gen-safe')!;
    const genShared = byId.get('gen-shared')!;

    // Two stages are utilized concurrently at 09:00 AM with zero participant conflict
    const atNine = result.placedSlots.filter(s => s.startMinutes === 540);
    expect(atNine).toHaveLength(2);
    expect(atNine[0].stageId).not.toBe(atNine[1].stageId);
    expect(sr.startMinutes).toBe(540);
    expect(genSafe.startMinutes).toBeGreaterThanOrEqual(540);

    // General item sharing a group member with jr-song MUST stay separated by >= 10 min buffer
    const separatedByBuffer =
      genShared.startMinutes >= jr.endMinutes + 10 || jr.startMinutes >= genShared.endMinutes + 10;
    expect(separatedByBuffer).toBe(true);
  });

  it('alternates categories on a single stage so Junior is followed by Senior instead of back-to-back Junior', () => {
    const dataset: AutoSchedulerDataset = {
      categories: [
        makeCategory('cat-jr', 'Junior'),
        makeCategory('cat-sr', 'Senior'),
      ],
      stages: [makeStage('stg-1', 'Main Stage', 'STAGE')],
      competitions: [
        makeComp({ id: 'j1', name: 'Junior 1', categoryId: 'cat-jr', categoryName: 'Junior', configuredDurationMinutes: 30 }),
        makeComp({ id: 'j2', name: 'Junior 2', categoryId: 'cat-jr', categoryName: 'Junior', configuredDurationMinutes: 30 }),
        makeComp({ id: 's1', name: 'Senior 1', categoryId: 'cat-sr', categoryName: 'Senior', configuredDurationMinutes: 30 }),
      ],
      registrations: [],
      existingSchedules: [],
    };

    const result = generateAutoSchedule(dataset, {
      date: '2026-10-16',
      timeWindows: [{ startTime: '09:00', endTime: '11:00' }],
      selectedStageIds: ['stg-1'],
      selectedCompetitionIds: ['j1', 'j2', 's1'],
      avoidBackToBackSameCategory: true,
    });

    expect(result.placedSlots).toHaveLength(3);
    expect(result.placedSlots.map(s => s.categoryId)).toEqual(['cat-jr', 'cat-sr', 'cat-jr']);
  });

  it('separates Off-Stage and On-Stage venues, supports sequential-only mode, and reports window overflow cleanly', () => {
    const existingSlot: ScheduleSlot = {
      id: 'sch-existing',
      competitionId: 'other-live',
      competitionName: 'Inauguration',
      categoryName: 'General',
      type: 'GROUP',
      stageId: 'stg-main',
      stageName: 'Main Stage',
      date: '2026-10-16',
      startTime: '04:00 PM',
      endTime: '04:30 PM',
      status: 'LIVE',
    };

    const dataset: AutoSchedulerDataset = {
      categories: [makeCategory('cat-jr', 'Junior'), makeCategory('cat-sr', 'Senior')],
      stages: [
        makeStage('stg-main', 'Main Stage', 'BOTH'),
        makeStage('stg-room', 'Writing Hall', 'OFF_STAGE'),
        makeStage('stg-aud', 'Auditorium', 'STAGE'),
      ],
      competitions: [
        makeComp({ id: 'off1', name: 'Essay Writing', categoryId: 'cat-jr', categoryName: 'Junior', performanceMode: 'OFF_STAGE', configuredDurationMinutes: 45 }),
        makeComp({ id: 'off2', name: 'Poster Drawing', categoryId: 'cat-sr', categoryName: 'Senior', performanceMode: 'OFF_STAGE', configuredDurationMinutes: 45 }),
        makeComp({ id: 'off3', name: 'Calligraphy', categoryId: 'cat-sr', categoryName: 'Senior', performanceMode: 'OFF_STAGE', configuredDurationMinutes: 45 }),
      ],
      registrations: [],
      existingSchedules: [existingSlot],
    };

    // Only Auditorium (STAGE-only) selected -> incompatible with OFF_STAGE
    const mismatchResult = generateAutoSchedule(dataset, {
      date: '2026-10-16',
      timeWindows: [{ startTime: '16:00', endTime: '18:00' }],
      selectedStageIds: ['stg-aud'],
      selectedCompetitionIds: ['off1'],
    });
    expect(mismatchResult.unplacedItems[0].reasonCode).toBe('STAGE_MODE_MISMATCH');

    // Main Stage (BOTH) in 4:00-6:00 PM where 4:00-4:30 is already LIVE -> only 1 or 2 fit sequentially
    const tightResult = generateAutoSchedule(dataset, {
      date: '2026-10-16',
      timeWindows: [{ startTime: '16:00', endTime: '18:00' }],
      selectedStageIds: ['stg-main', 'stg-room'],
      selectedCompetitionIds: ['off1', 'off2', 'off3'],
      allowParallelAcrossStages: false, // Sequential one-at-a-time mode!
      stageBufferMinutes: 5,
    });

    // Window 16:00-18:00 (120m): off1 (45m at 16:00-16:45 on stg-room), off2 (45m at 16:50-17:35),
    // off3 needs 45m starting 17:40 -> ends 18:25 (> 18:00), so off3 overflows cleanly!
    expect(tightResult.placedSlots).toHaveLength(2);
    expect(tightResult.unplacedItems).toHaveLength(1);
    expect(tightResult.unplacedItems[0].reasonCode).toBe('SEQUENTIAL_MODE_CONFLICT');

    // Validate live preview conflict helper catches overlapping stage time
    const [first, second] = tightResult.placedSlots;
    const issues = validatePreviewSlotConflicts({
      slot: { ...second, stageId: first.stageId, startMinutes: first.startMinutes, endMinutes: first.endMinutes },
      otherPreviewSlots: [first],
      dataset,
      options: {
        date: '2026-10-16',
        timeWindows: [{ startTime: '16:00', endTime: '18:00' }],
        selectedStageIds: ['stg-main', 'stg-room'],
        selectedCompetitionIds: ['off1', 'off2', 'off3'],
        allowParallelAcrossStages: false,
      },
    });
    expect(issues.length).toBeGreaterThan(0);
  });

  it('protects OPEN_TO_SELECTED overlap only against included categories when registrations are empty', () => {
    const dataset: AutoSchedulerDataset = {
      categories: [
        makeCategory('cat-jr', 'Junior', 'CATEGORY_ONLY'),
        makeCategory('cat-sr', 'Senior', 'CATEGORY_ONLY'),
        makeCategory('cat-gen-a', 'General A', 'OPEN_TO_SELECTED', ['cat-jr']),
      ],
      stages: [
        makeStage('stg-1', 'Stage 1', 'STAGE'),
        makeStage('stg-2', 'Stage 2', 'STAGE'),
      ],
      competitions: [
        makeComp({ id: 'gen-a-1', name: 'Gen A Choir', categoryId: 'cat-gen-a', categoryName: 'General A', configuredDurationMinutes: 45 }),
        makeComp({ id: 'jr-1', name: 'Junior Mono Act', categoryId: 'cat-jr', categoryName: 'Junior', configuredDurationMinutes: 45 }),
        makeComp({ id: 'sr-1', name: 'Senior Debate', categoryId: 'cat-sr', categoryName: 'Senior', configuredDurationMinutes: 45 }),
      ],
      registrations: [],
      existingSchedules: [],
    };

    const result = generateAutoSchedule(dataset, {
      date: '2026-10-16',
      timeWindows: [{ startTime: '09:00', endTime: '09:45' }],
      selectedStageIds: ['stg-1', 'stg-2'],
      selectedCompetitionIds: ['gen-a-1', 'jr-1', 'sr-1'],
      protectEmptyOpenCategoryOverlap: true,
    });

    const placedIds = new Set(result.placedSlots.map(s => s.competitionId));
    // gen-a-1 (OPEN_TO_SELECTED -> Junior) and sr-1 (Senior) have disjoint tiers, so both run in 09:00-09:45!
    // jr-1 cannot run alongside gen-a-1 while gen-a-1 has 0 registrations and protects Junior overlap.
    expect(placedIds.has('gen-a-1')).toBe(true);
    expect(placedIds.has('sr-1')).toBe(true);
    expect(placedIds.has('jr-1')).toBe(false);
  });
});
