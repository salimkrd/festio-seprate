import { parseScheduleTimeMinutes } from '@/domain/scheduleStatus';
import { isOpenCategoryPolicy, resolveCategoryEligibilityPolicy } from '@/domain/eligibility';
import type {
  Category,
  Competition,
  CompetitionPerformanceMode,
  CompetitionType,
  Registration,
  ScheduleSlot,
  Stage,
  StageMode,
} from '@/types/fest';

export interface AutoScheduleTimeWindow {
  startTime: string;
  endTime: string;
}

export type MissingDurationBehavior = 'WARN_AND_SKIP' | 'USE_FALLBACK_WITH_WARNING';

export interface AutoSchedulerOptions {
  date: string;
  timeWindows: AutoScheduleTimeWindow[];
  selectedStageIds: string[];
  selectedCompetitionIds: string[];
  durationOverrides?: Record<string, number | null | undefined>;
  missingDurationBehavior?: MissingDurationBehavior;
  fallbackDurationMinutes?: number;
  allowParallelAcrossStages?: boolean;
  avoidBackToBackSameCategory?: boolean;
  protectEmptyOpenCategoryOverlap?: boolean;
  avoidJudgeOverlap?: boolean;
  stageBufferMinutes?: number;
  participantBufferMinutes?: number;
  replaceExistingScheduledForSelected?: boolean;
}

export interface AutoSchedulerDataset {
  competitions: Competition[];
  stages: Stage[];
  categories: Category[];
  registrations: Registration[];
  existingSchedules: ScheduleSlot[];
}

export interface PlacedSchedulePreview {
  competitionId: string;
  competitionCode: string;
  competitionName: string;
  categoryId: string;
  categoryName: string;
  type: CompetitionType;
  performanceMode?: CompetitionPerformanceMode;
  stageId: string;
  stageName: string;
  stageMode: StageMode;
  date: string;
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
  durationMinutes: number;
  durationSource: 'EXPLICIT' | 'FALLBACK';
  entriesCount: number;
  warnings: string[];
}

export type UnplacedReasonCode =
  | 'MISSING_DURATION'
  | 'ALREADY_LIVE_OR_COMPLETED'
  | 'STAGE_MODE_MISMATCH'
  | 'INSUFFICIENT_WINDOW_TIME'
  | 'PARTICIPANT_CONFLICT'
  | 'JUDGE_CONFLICT'
  | 'SEQUENTIAL_MODE_CONFLICT';

export interface UnplacedCompetitionItem {
  competitionId: string;
  competitionCode: string;
  competitionName: string;
  categoryId: string;
  categoryName: string;
  performanceMode?: CompetitionPerformanceMode;
  entriesCount: number;
  durationMinutes: number | null;
  reasonCode: UnplacedReasonCode;
  reason: string;
}

export interface AutoScheduleResult {
  date: string;
  placedSlots: PlacedSchedulePreview[];
  unplacedItems: UnplacedCompetitionItem[];
  totalSelected: number;
  totalPlaced: number;
  totalMinutesScheduled: number;
  warnings: string[];
}

export interface SlotConflictIssue {
  code: 'INVALID_TIME' | 'OUTSIDE_WINDOW' | 'STAGE_CONFLICT' | 'PARTICIPANT_CONFLICT' | 'SEQUENTIAL_CONFLICT' | 'JUDGE_CONFLICT' | 'STAGE_MODE_MISMATCH';
  message: string;
}

interface NormalizedWindow {
  start: number;
  end: number;
}

interface OccupiedInterval {
  competitionId: string;
  competitionName: string;
  categoryId: string;
  stageId: string;
  start: number;
  end: number;
  isBatchItem: boolean;
}

const TIME_STEP_MINUTES = 5;

export function formatMinutesAsStoredTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  const displayHours = hours % 12 || 12;
  return `${String(displayHours).padStart(2, '0')}:${String(minutes).padStart(2, '0')} ${hours >= 12 ? 'PM' : 'AM'}`;
}

export function formatMinutesAsInputTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function normalizeTimeWindows(windows: AutoScheduleTimeWindow[]): NormalizedWindow[] {
  const parsed: NormalizedWindow[] = [];
  for (const w of windows) {
    const start = parseScheduleTimeMinutes(w.startTime);
    const end = parseScheduleTimeMinutes(w.endTime);
    if (start === null || end === null || end <= start) continue;
    parsed.push({ start, end });
  }
  if (parsed.length === 0) return [];
  parsed.sort((a, b) => a.start - b.start || a.end - b.end);

  const merged: NormalizedWindow[] = [{ ...parsed[0] }];
  for (let i = 1; i < parsed.length; i += 1) {
    const prev = merged[merged.length - 1];
    const curr = parsed[i];
    if (curr.start <= prev.end) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

function intervalsOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && aEnd > bStart;
}

export function isStageCompatibleWithCompetition(
  stageMode: StageMode | undefined,
  performanceMode: CompetitionPerformanceMode | undefined
): boolean {
  const resolvedStageMode: StageMode = stageMode || 'BOTH';
  if (resolvedStageMode === 'BOTH' || !performanceMode) return true;
  return resolvedStageMode === performanceMode;
}

export function buildCompetitionParticipantMap(registrations: Registration[]): {
  participantsByComp: Map<string, Set<string>>;
  entriesCountByComp: Map<string, number>;
} {
  const participantsByComp = new Map<string, Set<string>>();
  const entriesCountByComp = new Map<string, number>();

  for (const reg of registrations) {
    if (reg.status === 'REJECTED' || reg.status === 'CANCELLED') continue;
    const compId = String(reg.competitionId || '').trim();
    if (!compId) continue;

    entriesCountByComp.set(compId, (entriesCountByComp.get(compId) || 0) + 1);

    let set = participantsByComp.get(compId);
    if (!set) {
      set = new Set<string>();
      participantsByComp.set(compId, set);
    }

    if (reg.participantId) set.add(`pid:${reg.participantId}`);
    if (reg.groupLeaderId) set.add(`pid:${reg.groupLeaderId}`);
    if (Array.isArray(reg.groupMemberIds)) {
      for (const memberId of reg.groupMemberIds) {
        if (memberId) set.add(`pid:${memberId}`);
      }
    }
    if (Array.isArray(reg.groupMemberSnapshots)) {
      for (const snap of reg.groupMemberSnapshots) {
        if (snap?.id) set.add(`pid:${snap.id}`);
        else if (snap?.bib) set.add(`bib:${snap.bib.trim().toLowerCase()}`);
      }
    }
    if (!reg.participantId && !reg.groupLeaderId && reg.participantName) {
      set.add(`name:${reg.teamId || ''}:${reg.participantName.trim().toLowerCase()}`);
    }
  }

  return { participantsByComp, entriesCountByComp };
}

function setsIntersect(a: Set<string> | undefined, b: Set<string> | undefined): boolean {
  if (!a || !b || a.size === 0 || b.size === 0) return false;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of smaller) {
    if (larger.has(item)) return true;
  }
  return false;
}

function normalizeJudgeSet(comp: Competition | undefined): Set<string> {
  const out = new Set<string>();
  if (!comp || !Array.isArray(comp.assignedJudges)) return out;
  for (const j of comp.assignedJudges) {
    const clean = String(j || '').trim().toLowerCase();
    if (clean) out.add(clean);
  }
  return out;
}

function resolveCompetitionEffectiveDuration(
  comp: Competition,
  options: AutoSchedulerOptions
): { durationMinutes: number | null; source: 'EXPLICIT' | 'FALLBACK' | 'MISSING' } {
  const overrideRaw = options.durationOverrides?.[comp.id];
  if (overrideRaw !== undefined) {
    if (overrideRaw === null) {
      // Explicit blank in inline modal overrides configuredDurationMinutes to missing
      if (options.missingDurationBehavior === 'USE_FALLBACK_WITH_WARNING') {
        return {
          durationMinutes: Math.max(5, Math.round(Number(options.fallbackDurationMinutes) || 45)),
          source: 'FALLBACK',
        };
      }
      return { durationMinutes: null, source: 'MISSING' };
    }
    if (Number.isFinite(Number(overrideRaw)) && Number(overrideRaw) >= 5) {
      return { durationMinutes: Math.round(Number(overrideRaw)), source: 'EXPLICIT' };
    }
  }

  if (
    typeof comp.configuredDurationMinutes === 'number' &&
    Number.isFinite(comp.configuredDurationMinutes) &&
    comp.configuredDurationMinutes >= 5
  ) {
    return { durationMinutes: Math.round(comp.configuredDurationMinutes), source: 'EXPLICIT' };
  }

  if (options.missingDurationBehavior === 'USE_FALLBACK_WITH_WARNING') {
    return {
      durationMinutes: Math.max(5, Math.round(Number(options.fallbackDurationMinutes) || 45)),
      source: 'FALLBACK',
    };
  }

  return { durationMinutes: null, source: 'MISSING' };
}

function checkCandidateConflicts(params: {
  competition: Competition;
  stage: Stage;
  start: number;
  end: number;
  occupied: OccupiedInterval[];
  competitionsById: Map<string, Competition>;
  categoriesById: Map<string, Category>;
  participantsByComp: Map<string, Set<string>>;
  allowParallelAcrossStages: boolean;
  protectEmptyOpenCategoryOverlap: boolean;
  avoidJudgeOverlap: boolean;
  stageBufferMinutes: number;
  participantBufferMinutes: number;
}): { ok: boolean; conflictCategory: 'STAGE' | 'PARTICIPANT' | 'JUDGE' | 'SEQUENTIAL' | null; blockerName?: string } {
  const {
    competition,
    stage,
    start,
    end,
    occupied,
    competitionsById,
    categoriesById,
    participantsByComp,
    allowParallelAcrossStages,
    protectEmptyOpenCategoryOverlap,
    avoidJudgeOverlap,
    stageBufferMinutes,
    participantBufferMinutes,
  } = params;

  const compParticipants = participantsByComp.get(competition.id);
  const compJudges = avoidJudgeOverlap ? normalizeJudgeSet(competition) : new Set<string>();
  const compCat = categoriesById.get(competition.categoryId);
  const compPolicy = resolveCategoryEligibilityPolicy(compCat);
  const compIsOpen = isOpenCategoryPolicy(compPolicy);

  for (const occ of occupied) {
    // 1. Same stage check (with stage gap buffer)
    if (occ.stageId === stage.id) {
      if (intervalsOverlap(start, end + stageBufferMinutes, occ.start, occ.end + stageBufferMinutes)) {
        return { ok: false, conflictCategory: 'STAGE', blockerName: occ.competitionName };
      }
    }

    // 2. Sequential mode across stages (only applies among batch or active events when parallel is disabled)
    if (!allowParallelAcrossStages && occ.isBatchItem) {
      if (intervalsOverlap(start, end + stageBufferMinutes, occ.start, occ.end + stageBufferMinutes)) {
        return { ok: false, conflictCategory: 'SEQUENTIAL', blockerName: occ.competitionName };
      }
    }

    // Check cross-stage overlap window with participant buffer
    const overlapsWithParticipantGap = intervalsOverlap(
      start,
      end + participantBufferMinutes,
      occ.start,
      occ.end + participantBufferMinutes
    );
    if (!overlapsWithParticipantGap) continue;

    // 3. Exact participant overlap check (Solo + Group members across all categories including Junior/Senior/General)
    const occParticipants = participantsByComp.get(occ.competitionId);
    if (setsIntersect(compParticipants, occParticipants)) {
      return { ok: false, conflictCategory: 'PARTICIPANT', blockerName: occ.competitionName };
    }

    // 4. Optional guard if an OPEN_TO_ALL / OPEN_TO_SELECTED competition has 0 registrations entered yet
    if (protectEmptyOpenCategoryOverlap) {
      const occComp = competitionsById.get(occ.competitionId);
      const occCat = occComp ? categoriesById.get(occComp.categoryId) : undefined;
      const occPolicy = resolveCategoryEligibilityPolicy(occCat);
      const occIsOpen = isOpenCategoryPolicy(occPolicy);
      const compHasRegs = (compParticipants?.size || 0) > 0;
      const occHasRegs = (occParticipants?.size || 0) > 0;
      const potentialOverlap =
        compPolicy === 'OPEN_TO_ALL' ||
        occPolicy === 'OPEN_TO_ALL' ||
        (compPolicy === 'OPEN_TO_SELECTED' &&
          occPolicy === 'OPEN_TO_SELECTED' &&
          (compCat?.eligibleCategoryIds || []).some((id) => (occCat?.eligibleCategoryIds || []).includes(id))) ||
        (compPolicy === 'OPEN_TO_SELECTED' &&
          Boolean(occCat?.id && (compCat?.eligibleCategoryIds || []).includes(occCat.id))) ||
        (occPolicy === 'OPEN_TO_SELECTED' &&
          Boolean(compCat?.id && (occCat?.eligibleCategoryIds || []).includes(compCat.id)));

      if (((compIsOpen && !compHasRegs) || (occIsOpen && !occHasRegs)) && potentialOverlap) {
        return { ok: false, conflictCategory: 'PARTICIPANT', blockerName: occ.competitionName };
      }
    }

    // 5. Optional Judge overlap check
    if (avoidJudgeOverlap && compJudges.size > 0) {
      const occComp = competitionsById.get(occ.competitionId);
      const occJudges = normalizeJudgeSet(occComp);
      if (setsIntersect(compJudges, occJudges)) {
        return { ok: false, conflictCategory: 'JUDGE', blockerName: occ.competitionName };
      }
    }
  }

  return { ok: true, conflictCategory: null };
}

/**
 * Generates an optimal, conflict-free schedule preview for the selected date,
 * time windows, stages, and competitions.
 */
export function generateAutoSchedule(
  dataset: AutoSchedulerDataset,
  options: AutoSchedulerOptions
): AutoScheduleResult {
  const date = String(options.date || '').trim();
  const windows = normalizeTimeWindows(options.timeWindows || []);
  const allowParallelAcrossStages = options.allowParallelAcrossStages !== false;
  const avoidBackToBackSameCategory = options.avoidBackToBackSameCategory !== false;
  const protectEmptyOpenCategoryOverlap = Boolean(options.protectEmptyOpenCategoryOverlap);
  const avoidJudgeOverlap = options.avoidJudgeOverlap !== false;
  const stageBufferMinutes = Math.max(0, Math.min(60, Math.round(Number(options.stageBufferMinutes ?? 5))));
  const participantBufferMinutes = Math.max(
    0,
    Math.min(60, Math.round(Number(options.participantBufferMinutes ?? 10)))
  );
  const replaceExistingScheduledForSelected = options.replaceExistingScheduledForSelected !== false;

  const competitionsById = new Map(dataset.competitions.map(c => [c.id, c]));
  const categoriesById = new Map(dataset.categories.map(c => [c.id, c]));
  const stagesById = new Map(dataset.stages.map(s => [s.id, s]));
  const { participantsByComp, entriesCountByComp } = buildCompetitionParticipantMap(dataset.registrations);

  const selectedStages = Array.from(new Set(options.selectedStageIds))
    .map(id => stagesById.get(id))
    .filter((s): s is Stage => Boolean(s));

  const selectedIdSet = new Set(options.selectedCompetitionIds);
  const selectedComps = Array.from(selectedIdSet)
    .map(id => competitionsById.get(id))
    .filter((c): c is Competition => Boolean(c));

  const warnings: string[] = [];
  if (!date) warnings.push('Select a festival date before generating a schedule.');
  if (windows.length === 0) warnings.push('Add at least one valid time window (end time must be after start time).');
  if (selectedStages.length === 0) warnings.push('Select at least one stage or venue.');

  // Seed occupied intervals from existing saved schedules on this date
  const occupied: OccupiedInterval[] = [];
  const lockedCompetitionIds = new Set<string>();

  for (const slot of dataset.existingSchedules) {
    if (slot.date !== date) continue;
    const slotStart = parseScheduleTimeMinutes(slot.startTime);
    const slotEnd = parseScheduleTimeMinutes(slot.endTime);
    if (slotStart === null || slotEnd === null || slotEnd <= slotStart) continue;

    const isSelected = selectedIdSet.has(slot.competitionId);
    const isProtectedStatus = slot.status === 'LIVE' || slot.status === 'COMPLETED';
    if (isSelected && isProtectedStatus) {
      lockedCompetitionIds.add(slot.competitionId);
    }

    const willBeReplaced = isSelected && !isProtectedStatus && replaceExistingScheduledForSelected;
    if (!willBeReplaced) {
      const comp = competitionsById.get(slot.competitionId);
      occupied.push({
        competitionId: slot.competitionId,
        competitionName: slot.competitionName,
        categoryId: comp?.categoryId || '',
        stageId: slot.stageId,
        start: slotStart,
        end: slotEnd,
        isBatchItem: false,
      });
    }
  }

  const placedSlots: PlacedSchedulePreview[] = [];
  const unplacedItems: UnplacedCompetitionItem[] = [];

  interface CandidateEntry {
    competition: Competition;
    durationMinutes: number;
    durationSource: 'EXPLICIT' | 'FALLBACK';
    entriesCount: number;
    compatibleStages: Stage[];
  }

  const candidates: CandidateEntry[] = [];

  for (const comp of selectedComps) {
    const entriesCount = entriesCountByComp.get(comp.id) ?? comp.entriesCount ?? 0;
    const durationInfo = resolveCompetitionEffectiveDuration(comp, options);

    if (lockedCompetitionIds.has(comp.id)) {
      unplacedItems.push({
        competitionId: comp.id,
        competitionCode: comp.code,
        competitionName: comp.name,
        categoryId: comp.categoryId,
        categoryName: comp.categoryName,
        performanceMode: comp.performanceMode,
        entriesCount,
        durationMinutes: durationInfo.durationMinutes,
        reasonCode: 'ALREADY_LIVE_OR_COMPLETED',
        reason: 'Already LIVE or COMPLETED on this date and cannot be moved automatically.',
      });
      continue;
    }

    if (durationInfo.durationMinutes === null) {
      unplacedItems.push({
        competitionId: comp.id,
        competitionCode: comp.code,
        competitionName: comp.name,
        categoryId: comp.categoryId,
        categoryName: comp.categoryName,
        performanceMode: comp.performanceMode,
        entriesCount,
        durationMinutes: null,
        reasonCode: 'MISSING_DURATION',
        reason: 'Time not set — enter total duration (minutes) in Competitions or inline to schedule.',
      });
      continue;
    }

    const compatibleStages = selectedStages.filter(stage =>
      isStageCompatibleWithCompetition(stage.stageMode, comp.performanceMode)
    );
    if (compatibleStages.length === 0) {
      unplacedItems.push({
        competitionId: comp.id,
        competitionCode: comp.code,
        competitionName: comp.name,
        categoryId: comp.categoryId,
        categoryName: comp.categoryName,
        performanceMode: comp.performanceMode,
        entriesCount,
        durationMinutes: durationInfo.durationMinutes,
        reasonCode: 'STAGE_MODE_MISMATCH',
        reason:
          comp.performanceMode === 'OFF_STAGE'
            ? 'No selected stage accepts Off-Stage events.'
            : 'No selected stage accepts On-Stage events.',
      });
      continue;
    }

    candidates.push({
      competition: comp,
      durationMinutes: durationInfo.durationMinutes,
      durationSource: durationInfo.source === 'FALLBACK' ? 'FALLBACK' : 'EXPLICIT',
      entriesCount,
      compatibleStages,
    });
  }

  // Iterative best-placement loop: prioritizes tightest participant-constrained
  // and category-interleaved fit at the earliest available window slot.
  const remaining = [...candidates];
  const failureReasonByCompId = new Map<string, { code: UnplacedReasonCode; reason: string }>();

  while (remaining.length > 0) {
    let bestPick: {
      candidateIndex: number;
      stage: Stage;
      start: number;
      end: number;
      score: number;
    } | null = null;

    for (let idx = 0; idx < remaining.length; idx += 1) {
      const cand = remaining[idx];
      const participantCount = participantsByComp.get(cand.competition.id)?.size || 0;

      for (const stage of cand.compatibleStages) {
        // Find previous slot on this stage before/at candidate time for category alternation
        const stageOccupied = occupied
          .filter(o => o.stageId === stage.id)
          .sort((a, b) => a.start - b.start);

        let foundForStage = false;
        let lastBlocker: { category: 'STAGE' | 'PARTICIPANT' | 'JUDGE' | 'SEQUENTIAL' | null; blockerName?: string } = {
          category: null,
        };

        for (const win of windows) {
          if (cand.durationMinutes > win.end - win.start) continue;

          for (let start = win.start; start + cand.durationMinutes <= win.end; start += TIME_STEP_MINUTES) {
            const end = start + cand.durationMinutes;
            const check = checkCandidateConflicts({
              competition: cand.competition,
              stage,
              start,
              end,
              occupied,
              competitionsById,
              categoriesById,
              participantsByComp,
              allowParallelAcrossStages,
              protectEmptyOpenCategoryOverlap,
              avoidJudgeOverlap,
              stageBufferMinutes,
              participantBufferMinutes,
            });

            if (!check.ok) {
              if (check.conflictCategory && check.conflictCategory !== 'STAGE') {
                lastBlocker = { category: check.conflictCategory, blockerName: check.blockerName };
              }
              continue;
            }

            // Valid candidate! Score it (lower is better).
            // 1. Primary: earliest start time (with slight stage-load preference for tight packing)
            let score = start * 100;

            // 2. Category interleaving on the same stage: penalize repeating the exact same category back-to-back
            if (avoidBackToBackSameCategory) {
              const prevOnStage = [...stageOccupied].reverse().find(o => o.end <= start);
              if (prevOnStage && prevOnStage.categoryId === cand.competition.categoryId) {
                score += 8000;
              }
              // Slight tie-breaker bonus to diversify categories running concurrently on parallel stages
              const concurrentSameCategory = occupied.some(
                o =>
                  o.stageId !== stage.id &&
                  o.categoryId === cand.competition.categoryId &&
                  intervalsOverlap(start, end, o.start, o.end)
              );
              if (concurrentSameCategory) {
                score += 250;
              }
            }

            // 3. Constrained items first (more participants / fewer compatible stages)
            score -= Math.min(participantCount, 50) * 5;
            score += cand.compatibleStages.length * 10;

            // 4. Honor pre-assigned preferred stage if matching
            if (cand.competition.stageId && cand.competition.stageId === stage.id) {
              score -= 20;
            }

            if (!bestPick || score < bestPick.score) {
              bestPick = { candidateIndex: idx, stage, start, end, score };
            }
            foundForStage = true;
            break; // earliest valid start for this (candidate, stage)
          }
          if (foundForStage) break;
        }

        if (!foundForStage && !failureReasonByCompId.has(cand.competition.id)) {
          if (lastBlocker.category === 'PARTICIPANT') {
            failureReasonByCompId.set(cand.competition.id, {
              code: 'PARTICIPANT_CONFLICT',
              reason: `Participant conflict with "${lastBlocker.blockerName || 'concurrent event'}" across all free slots.`,
            });
          } else if (lastBlocker.category === 'JUDGE') {
            failureReasonByCompId.set(cand.competition.id, {
              code: 'JUDGE_CONFLICT',
              reason: `Assigned judge conflict with "${lastBlocker.blockerName || 'concurrent event'}" across all free slots.`,
            });
          } else if (lastBlocker.category === 'SEQUENTIAL') {
            failureReasonByCompId.set(cand.competition.id, {
              code: 'SEQUENTIAL_MODE_CONFLICT',
              reason: 'Exceeds total sequential time available within the chosen window.',
            });
          }
        }
      }
    }

    if (!bestPick) {
      // None of the remaining competitions can fit into the remaining window capacity
      break;
    }

    const chosen = remaining.splice(bestPick.candidateIndex, 1)[0];
    const startTime = formatMinutesAsStoredTime(bestPick.start);
    const endTime = formatMinutesAsStoredTime(bestPick.end);

    occupied.push({
      competitionId: chosen.competition.id,
      competitionName: chosen.competition.name,
      categoryId: chosen.competition.categoryId,
      stageId: bestPick.stage.id,
      start: bestPick.start,
      end: bestPick.end,
      isBatchItem: true,
    });

    const slotWarnings: string[] = [];
    if (chosen.durationSource === 'FALLBACK') {
      slotWarnings.push(
        `Duration was not set on this competition; used fallback (${chosen.durationMinutes} min).`
      );
    }

    placedSlots.push({
      competitionId: chosen.competition.id,
      competitionCode: chosen.competition.code,
      competitionName: chosen.competition.name,
      categoryId: chosen.competition.categoryId,
      categoryName: chosen.competition.categoryName,
      type: chosen.competition.type,
      performanceMode: chosen.competition.performanceMode,
      stageId: bestPick.stage.id,
      stageName: bestPick.stage.name,
      stageMode: bestPick.stage.stageMode || 'BOTH',
      date,
      startTime,
      endTime,
      startMinutes: bestPick.start,
      endMinutes: bestPick.end,
      durationMinutes: chosen.durationMinutes,
      durationSource: chosen.durationSource,
      entriesCount: chosen.entriesCount,
      warnings: slotWarnings,
    });
  }

  for (const leftover of remaining) {
    const recordedFailure = failureReasonByCompId.get(leftover.competition.id);
    unplacedItems.push({
      competitionId: leftover.competition.id,
      competitionCode: leftover.competition.code,
      competitionName: leftover.competition.name,
      categoryId: leftover.competition.categoryId,
      categoryName: leftover.competition.categoryName,
      performanceMode: leftover.competition.performanceMode,
      entriesCount: leftover.entriesCount,
      durationMinutes: leftover.durationMinutes,
      reasonCode: recordedFailure?.code || 'INSUFFICIENT_WINDOW_TIME',
      reason:
        recordedFailure?.reason ||
        `Could not fit ${leftover.durationMinutes} min cleanly inside the selected time window(s) without conflicts.`,
    });
  }

  placedSlots.sort((a, b) => a.startMinutes - b.startMinutes || a.stageName.localeCompare(b.stageName));

  const totalMinutesScheduled = placedSlots.reduce((sum, slot) => sum + slot.durationMinutes, 0);

  if (unplacedItems.some(u => u.reasonCode === 'MISSING_DURATION')) {
    warnings.push(
      'One or more selected competitions do not have a duration set yet and were skipped with a warning.'
    );
  }

  return {
    date,
    placedSlots,
    unplacedItems,
    totalSelected: selectedComps.length,
    totalPlaced: placedSlots.length,
    totalMinutesScheduled,
    warnings,
  };
}

/**
 * Validates an individual preview slot after manual adjustment against time
 * windows, stage compatibility, participant overlaps, and existing schedules.
 */
export function validatePreviewSlotConflicts(params: {
  slot: PlacedSchedulePreview;
  otherPreviewSlots: PlacedSchedulePreview[];
  dataset: AutoSchedulerDataset;
  options: AutoSchedulerOptions;
}): SlotConflictIssue[] {
  const { slot, otherPreviewSlots, dataset, options } = params;
  const issues: SlotConflictIssue[] = [];

  if (!Number.isFinite(slot.startMinutes) || !Number.isFinite(slot.endMinutes) || slot.endMinutes <= slot.startMinutes) {
    issues.push({ code: 'INVALID_TIME', message: 'End time must be later than start time.' });
    return issues;
  }

  const windows = normalizeTimeWindows(options.timeWindows || []);
  const fitsWindow = windows.some(w => slot.startMinutes >= w.start && slot.endMinutes <= w.end);
  if (windows.length > 0 && !fitsWindow) {
    issues.push({
      code: 'OUTSIDE_WINDOW',
      message: 'Adjusted time falls outside the selected schedule time window(s).',
    });
  }

  const competitionsById = new Map(dataset.competitions.map(c => [c.id, c]));
  const categoriesById = new Map(dataset.categories.map(c => [c.id, c]));
  const stagesById = new Map(dataset.stages.map(s => [s.id, s]));
  const comp = competitionsById.get(slot.competitionId);
  const stage = stagesById.get(slot.stageId);
  if (comp && stage && !isStageCompatibleWithCompetition(stage.stageMode, comp.performanceMode)) {
    issues.push({
      code: 'STAGE_MODE_MISMATCH',
      message: `${stage.name} (${stage.stageMode}) does not match ${comp.performanceMode} mode.`,
    });
  }

  if (!comp || !stage) return issues;

  const { participantsByComp } = buildCompetitionParticipantMap(dataset.registrations);
  const stageBufferMinutes = Math.max(0, Math.round(Number(options.stageBufferMinutes ?? 5)));
  const participantBufferMinutes = Math.max(0, Math.round(Number(options.participantBufferMinutes ?? 10)));
  const selectedIdSet = new Set(options.selectedCompetitionIds);
  const replaceExisting = options.replaceExistingScheduledForSelected !== false;

  const occupied: OccupiedInterval[] = [];
  for (const other of otherPreviewSlots) {
    if (other.competitionId === slot.competitionId) continue;
    occupied.push({
      competitionId: other.competitionId,
      competitionName: other.competitionName,
      categoryId: other.categoryId,
      stageId: other.stageId,
      start: other.startMinutes,
      end: other.endMinutes,
      isBatchItem: true,
    });
  }

  for (const existing of dataset.existingSchedules) {
    if (existing.date !== slot.date) continue;
    const isProtected = existing.status === 'LIVE' || existing.status === 'COMPLETED';
    if (selectedIdSet.has(existing.competitionId) && !isProtected && replaceExisting) continue;
    if (existing.competitionId === slot.competitionId && !isProtected) continue;
    const s = parseScheduleTimeMinutes(existing.startTime);
    const e = parseScheduleTimeMinutes(existing.endTime);
    if (s === null || e === null || e <= s) continue;
    const existingComp = competitionsById.get(existing.competitionId);
    occupied.push({
      competitionId: existing.competitionId,
      competitionName: existing.competitionName,
      categoryId: existingComp?.categoryId || '',
      stageId: existing.stageId,
      start: s,
      end: e,
      isBatchItem: false,
    });
  }

  const check = checkCandidateConflicts({
    competition: comp,
    stage,
    start: slot.startMinutes,
    end: slot.endMinutes,
    occupied,
    competitionsById,
    categoriesById,
    participantsByComp,
    allowParallelAcrossStages: options.allowParallelAcrossStages !== false,
    protectEmptyOpenCategoryOverlap: Boolean(options.protectEmptyOpenCategoryOverlap),
    avoidJudgeOverlap: options.avoidJudgeOverlap !== false,
    stageBufferMinutes,
    participantBufferMinutes,
  });

  if (!check.ok) {
    const code =
      check.conflictCategory === 'PARTICIPANT'
        ? 'PARTICIPANT_CONFLICT'
        : check.conflictCategory === 'JUDGE'
          ? 'JUDGE_CONFLICT'
          : check.conflictCategory === 'SEQUENTIAL'
            ? 'SEQUENTIAL_CONFLICT'
            : 'STAGE_CONFLICT';
    issues.push({
      code,
      message: `${check.conflictCategory} conflict with "${check.blockerName || 'another slot'}".`,
    });
  }

  return issues;
}
