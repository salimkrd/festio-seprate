'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useFest } from '@/context/FestContext';
import {
  buildCompetitionParticipantMap,
  formatMinutesAsInputTime,
  formatMinutesAsStoredTime,
  generateAutoSchedule,
  isStageCompatibleWithCompetition,
  normalizeTimeWindows,
  validatePreviewSlotConflicts,
  type AutoSchedulerOptions,
  type AutoScheduleTimeWindow,
  type MissingDurationBehavior,
  type PlacedSchedulePreview,
  type UnplacedCompetitionItem,
} from '@/domain/autoScheduler';
import { parseScheduleTimeMinutes } from '@/domain/scheduleStatus';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

interface AutoSchedulerModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultDate: string;
  onSaved: (message: string) => void;
}

type ScopeFilter = 'ALL' | 'STAGE' | 'OFF_STAGE';

export function AutoSchedulerModal({
  isOpen,
  onClose,
  defaultDate,
  onSaved,
}: AutoSchedulerModalProps) {
  const {
    competitions,
    stages,
    categories,
    registrations,
    schedules,
    applyAutoSchedule,
  } = useFest();

  const [scopeMode, setScopeMode] = useState<ScopeFilter>('ALL');
  const [date, setDate] = useState(defaultDate);
  const [timeWindows, setTimeWindows] = useState<AutoScheduleTimeWindow[]>([
    { startTime: '09:00', endTime: '11:00' },
  ]);
  const [selectedStageIds, setSelectedStageIds] = useState<string[]>(() =>
    stages.map(s => s.id)
  );
  const [selectedCompIds, setSelectedCompIds] = useState<string[]>([]);
  const [durationOverrides, setDurationOverrides] = useState<Record<string, string>>({});
  const [missingDurationBehavior, setMissingDurationBehavior] =
    useState<MissingDurationBehavior>('WARN_AND_SKIP');
  const [fallbackDurationMinutes, setFallbackDurationMinutes] = useState(45);
  const [allowParallelAcrossStages, setAllowParallelAcrossStages] = useState(true);
  const [avoidBackToBackSameCategory, setAvoidBackToBackSameCategory] = useState(true);
  const [protectEmptyOpenCategoryOverlap, setProtectEmptyOpenCategoryOverlap] = useState(false);
  const [avoidJudgeOverlap, setAvoidJudgeOverlap] = useState(true);
  const [stageBufferMinutes, setStageBufferMinutes] = useState(5);
  const [participantBufferMinutes, setParticipantBufferMinutes] = useState(10);
  const [replaceExistingScheduled, setReplaceExistingScheduled] = useState(true);

  const [compSearch, setCompSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [onlyUnscheduled, setOnlyUnscheduled] = useState(true);

  const [previewSlots, setPreviewSlots] = useState<PlacedSchedulePreview[] | null>(null);
  const [unplacedItems, setUnplacedItems] = useState<UnplacedCompetitionItem[]>([]);
  const [globalWarnings, setGlobalWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const { entriesCountByComp } = useMemo(
    () => buildCompetitionParticipantMap(registrations),
    [registrations]
  );

  const scheduledCompIds = useMemo(
    () => new Set(schedules.map(s => s.competitionId)),
    [schedules]
  );

  const handleScopeChange = (nextScope: ScopeFilter) => {
    setScopeMode(nextScope);
    if (nextScope === 'ALL') {
      setSelectedStageIds(stages.map(s => s.id));
    } else {
      const compatible = stages
        .filter(s => isStageCompatibleWithCompetition(s.stageMode, nextScope))
        .map(s => s.id);
      if (compatible.length > 0) setSelectedStageIds(compatible);
    }
    setPreviewSlots(null);
    setUnplacedItems([]);
  };

  const filteredCompetitions = useMemo(() => {
    const query = compSearch.trim().toLowerCase();
    return competitions.filter(comp => {
      if (scopeMode !== 'ALL' && comp.performanceMode !== scopeMode) return false;
      if (categoryFilter !== 'ALL' && comp.categoryId !== categoryFilter) return false;
      if (onlyUnscheduled && scheduledCompIds.has(comp.id)) return false;
      if (
        query &&
        !comp.name.toLowerCase().includes(query) &&
        !comp.code.toLowerCase().includes(query) &&
        !comp.categoryName.toLowerCase().includes(query)
      ) {
        return false;
      }
      return true;
    });
  }, [competitions, scopeMode, categoryFilter, onlyUnscheduled, scheduledCompIds, compSearch]);

  const parsedDurationOverrides = useMemo(() => {
    const out: Record<string, number | null | undefined> = {};
    for (const [compId, raw] of Object.entries(durationOverrides)) {
      const trimmed = raw.trim();
      if (trimmed === '') {
        out[compId] = null;
      } else {
        const n = Number(trimmed);
        if (Number.isFinite(n) && n >= 5 && n <= 720) {
          out[compId] = Math.round(n);
        }
      }
    }
    return out;
  }, [durationOverrides]);

  const solverDataset = useMemo(
    () => ({
      competitions,
      stages,
      categories,
      registrations,
      existingSchedules: schedules,
    }),
    [competitions, stages, categories, registrations, schedules]
  );

  const solverOptions: AutoSchedulerOptions = useMemo(
    () => ({
      date,
      timeWindows,
      selectedStageIds,
      selectedCompetitionIds: selectedCompIds,
      durationOverrides: parsedDurationOverrides,
      missingDurationBehavior,
      fallbackDurationMinutes,
      allowParallelAcrossStages,
      avoidBackToBackSameCategory,
      protectEmptyOpenCategoryOverlap,
      avoidJudgeOverlap,
      stageBufferMinutes,
      participantBufferMinutes,
      replaceExistingScheduledForSelected: replaceExistingScheduled,
    }),
    [
      date,
      timeWindows,
      selectedStageIds,
      selectedCompIds,
      parsedDurationOverrides,
      missingDurationBehavior,
      fallbackDurationMinutes,
      allowParallelAcrossStages,
      avoidBackToBackSameCategory,
      protectEmptyOpenCategoryOverlap,
      avoidJudgeOverlap,
      stageBufferMinutes,
      participantBufferMinutes,
      replaceExistingScheduled,
    ]
  );

  const selectedStats = useMemo(() => {
    let explicitMinutes = 0;
    let missingCount = 0;
    for (const id of selectedCompIds) {
      const comp = competitions.find(c => c.id === id);
      if (!comp) continue;
      const override = parsedDurationOverrides[id];
      const effective =
        override !== undefined
          ? override
          : comp.configuredDurationMinutes ?? null;
      if (typeof effective === 'number' && effective > 0) {
        explicitMinutes += effective;
      } else {
        missingCount += 1;
      }
    }
    const mergedWindows = normalizeTimeWindows(timeWindows);
    const windowMinutes = mergedWindows.reduce((acc, w) => acc + (w.end - w.start), 0);
    const effectiveCapacity = allowParallelAcrossStages
      ? windowMinutes * Math.max(1, selectedStageIds.length)
      : windowMinutes;
    return {
      explicitMinutes,
      missingCount,
      windowMinutes,
      effectiveCapacity,
    };
  }, [
    selectedCompIds,
    competitions,
    parsedDurationOverrides,
    timeWindows,
    allowParallelAcrossStages,
    selectedStageIds.length,
  ]);

  const previewConflictsByCompId = useMemo(() => {
    if (!previewSlots) return new Map<string, string[]>();
    const map = new Map<string, string[]>();
    for (const slot of previewSlots) {
      const issues = validatePreviewSlotConflicts({
        slot,
        otherPreviewSlots: previewSlots,
        dataset: solverDataset,
        options: solverOptions,
      });
      if (issues.length > 0) {
        map.set(
          slot.competitionId,
          issues.map(i => i.message)
        );
      }
    }
    return map;
  }, [previewSlots, solverDataset, solverOptions]);

  const hasPreviewConflicts = previewConflictsByCompId.size > 0;

  const handleGenerate = () => {
    setError('');
    if (!date) {
      setError('Select a schedule date first.');
      return;
    }
    if (normalizeTimeWindows(timeWindows).length === 0) {
      setError('Enter at least one valid time window where End Time is after Start Time.');
      return;
    }
    if (selectedStageIds.length === 0) {
      setError('Select at least one stage or venue.');
      return;
    }
    if (selectedCompIds.length === 0) {
      setError('Select at least one competition to auto-schedule.');
      return;
    }

    const result = generateAutoSchedule(solverDataset, solverOptions);
    setPreviewSlots(result.placedSlots);
    setUnplacedItems(result.unplacedItems);
    setGlobalWarnings(result.warnings);
  };

  const handleAdjustPreviewSlot = (
    compId: string,
    patch: { stageId?: string; startInput?: string; endInput?: string }
  ) => {
    setPreviewSlots(prev => {
      if (!prev) return prev;
      return prev.map(slot => {
        if (slot.competitionId !== compId) return slot;
        const nextStage = patch.stageId
          ? stages.find(s => s.id === patch.stageId)
          : undefined;
        const nextStartMin =
          patch.startInput !== undefined
            ? (parseScheduleTimeMinutes(patch.startInput) ?? slot.startMinutes)
            : slot.startMinutes;
        const nextEndMin =
          patch.endInput !== undefined
            ? (parseScheduleTimeMinutes(patch.endInput) ?? slot.endMinutes)
            : slot.endMinutes;
        return {
          ...slot,
          ...(nextStage
            ? {
                stageId: nextStage.id,
                stageName: nextStage.name,
                stageMode: nextStage.stageMode || 'BOTH',
              }
            : {}),
          startMinutes: nextStartMin,
          endMinutes: nextEndMin,
          startTime: formatMinutesAsStoredTime(nextStartMin),
          endTime: formatMinutesAsStoredTime(nextEndMin),
          durationMinutes: Math.max(1, nextEndMin - nextStartMin),
        };
      });
    });
  };

  const handleConfirmSave = async () => {
    if (!previewSlots || previewSlots.length === 0 || hasPreviewConflicts || saving) return;
    setError('');
    setSaving(true);
    try {
      const durationUpdates: Record<string, number | null> = {};
      for (const [compId, val] of Object.entries(parsedDurationOverrides)) {
        if (val !== undefined) durationUpdates[compId] = val;
      }
      const res = await applyAutoSchedule({
        date,
        replaceExistingScheduledForSelected: replaceExistingScheduled,
        slots: previewSlots.map(s => ({
          competitionId: s.competitionId,
          stageId: s.stageId,
          date: s.date,
          startTime: s.startTime,
          endTime: s.endTime,
          durationMinutes: s.durationMinutes,
        })),
        ...(Object.keys(durationUpdates).length > 0 ? { durationUpdates } : {}),
      });
      onSaved(
        `Auto Scheduler saved ${res.createdCount} conflict-free timetable slot${
          res.createdCount === 1 ? '' : 's'
        } for ${date}.`
      );
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save generated schedule.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="Auto Scheduler"
      description="Select a day, time window(s), stages, and competitions to generate a conflict-free timetable."
      maxWidth="4xl"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-slate-500">
            {previewSlots
              ? `${previewSlots.length} placed · ${unplacedItems.length} unplaced`
              : `${selectedCompIds.length} competitions selected`}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" size="md" onClick={onClose} disabled={saving}>
              Close
            </Button>
            {previewSlots && (
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={handleGenerate}
                disabled={saving}
              >
                Re-run Auto Scheduler
              </Button>
            )}
            {!previewSlots ? (
              <Button
                type="button"
                variant="primary"
                size="md"
                leftIcon={<Sparkles className="h-4 w-4" />}
                onClick={handleGenerate}
                disabled={selectedCompIds.length === 0 || selectedStageIds.length === 0}
              >
                Generate Auto Schedule
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="md"
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
                onClick={handleConfirmSave}
                isLoading={saving}
                disabled={saving || previewSlots.length === 0 || hasPreviewConflicts}
              >
                Confirm &amp; Save ({previewSlots.length} slots)
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}

        {/* Scope Mode Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['ALL', 'All Competitions'],
                ['STAGE', 'On-Stage Only'],
                ['OFF_STAGE', 'Off-Stage Only'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => handleScopeChange(mode)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  scopeMode === mode
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {previewSlots && (
            <button
              type="button"
              onClick={() => setPreviewSlots(null)}
              className="text-xs font-semibold text-blue-700 hover:underline"
            >
              ← Edit selection &amp; windows
            </button>
          )}
        </div>

        {!previewSlots ? (
          <div className="space-y-5">
            {/* Step 1: Date & Time Windows */}
            <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 lg:grid-cols-[220px_1fr]">
              <div>
                <Input
                  label="Schedule Date"
                  type="date"
                  value={date}
                  onChange={e => setDate(e.target.value)}
                  required
                />
                <p className="mt-2 text-[11px] text-slate-500">
                  Existing LIVE / COMPLETED slots on this day are always protected.
                </p>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Available Time Window(s)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setTimeWindows(prev => [...prev, { startTime: '16:00', endTime: '18:00' }])
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-blue-700 border border-blue-200 hover:bg-blue-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Time Block
                  </button>
                </div>
                <div className="space-y-2">
                  {timeWindows.map((win, idx) => (
                    <div key={idx} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
                      <span className="text-xs font-semibold text-slate-500 w-16">
                        Slot {idx + 1}:
                      </span>
                      <input
                        type="time"
                        aria-label={`Window ${idx + 1} start time`}
                        value={win.startTime}
                        onChange={e =>
                          setTimeWindows(prev =>
                            prev.map((w, i) => (i === idx ? { ...w, startTime: e.target.value } : w))
                          )
                        }
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                      />
                      <span className="text-xs text-slate-400">to</span>
                      <input
                        type="time"
                        aria-label={`Window ${idx + 1} end time`}
                        value={win.endTime}
                        onChange={e =>
                          setTimeWindows(prev =>
                            prev.map((w, i) => (i === idx ? { ...w, endTime: e.target.value } : w))
                          )
                        }
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                      />
                      {timeWindows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setTimeWindows(prev => prev.filter((_, i) => i !== idx))}
                          className="ml-auto rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          aria-label="Remove time block"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Step 2: Stages & Conflict Rules */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Stages / Venues ({selectedStageIds.length}/{stages.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedStageIds(
                        selectedStageIds.length === stages.length ? [] : stages.map(s => s.id)
                      )
                    }
                    className="text-xs font-semibold text-blue-700 hover:underline"
                  >
                    {selectedStageIds.length === stages.length ? 'Clear all' : 'Select all'}
                  </button>
                </div>
                <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                  {stages.map(stage => {
                    const checked = selectedStageIds.includes(stage.id);
                    const modeLabel =
                      stage.stageMode === 'OFF_STAGE'
                        ? 'Off-Stage'
                        : stage.stageMode === 'STAGE'
                          ? 'On-Stage'
                          : 'Both';
                    return (
                      <label
                        key={stage.id}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer transition ${
                          checked
                            ? 'border-blue-300 bg-blue-50/60 text-slate-900'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={e =>
                              setSelectedStageIds(prev =>
                                e.target.checked
                                  ? [...prev, stage.id]
                                  : prev.filter(id => id !== stage.id)
                              )
                            }
                            className="h-4 w-4 accent-blue-600 shrink-0"
                          />
                          <span className="font-semibold truncate">{stage.name}</span>
                        </div>
                        <span className="shrink-0 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600">
                          {modeLabel}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-4 space-y-2.5 text-xs">
                <span className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                  Conflict &amp; Packing Rules
                </span>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowParallelAcrossStages}
                    onChange={e => setAllowParallelAcrossStages(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-blue-600"
                  />
                  <span>
                    <strong>Allow parallel events across stages</strong> (e.g., Junior on Stage 1 + Senior on Stage 2). Uncheck for strictly sequential one-at-a-time events.
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={avoidBackToBackSameCategory}
                    onChange={e => setAvoidBackToBackSameCategory(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-blue-600"
                  />
                  <span>
                    <strong>Alternate categories on each stage</strong> (avoids back-to-back Junior → Junior when Senior/other categories are waiting).
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={protectEmptyOpenCategoryOverlap}
                    onChange={e => setProtectEmptyOpenCategoryOverlap(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-blue-600"
                  />
                  <span>
                    <strong>Block General/Open overlap when 0 registrations exist yet</strong> (once students register, exact participant checks always apply).
                  </span>
                </label>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="block">
                    <span className="text-[11px] font-semibold text-slate-600">Stage gap (min)</span>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={stageBufferMinutes}
                      onChange={e => setStageBufferMinutes(Math.max(0, Number(e.target.value) || 0))}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-semibold text-slate-600">Participant buffer (min)</span>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={participantBufferMinutes}
                      onChange={e =>
                        setParticipantBufferMinutes(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                    />
                  </label>
                </div>
                <div className="border-t border-slate-100 pt-2 space-y-1.5">
                  <span className="block text-[11px] font-semibold text-slate-600">
                    When optional competition duration is not set:
                  </span>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="missingDurationBehavior"
                        checked={missingDurationBehavior === 'WARN_AND_SKIP'}
                        onChange={() => setMissingDurationBehavior('WARN_AND_SKIP')}
                      />
                      <span>Warn &amp; skip</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="missingDurationBehavior"
                        checked={missingDurationBehavior === 'USE_FALLBACK_WITH_WARNING'}
                        onChange={() => setMissingDurationBehavior('USE_FALLBACK_WITH_WARNING')}
                      />
                      <span>Use fallback</span>
                    </label>
                    {missingDurationBehavior === 'USE_FALLBACK_WITH_WARNING' && (
                      <input
                        type="number"
                        min={5}
                        max={240}
                        value={fallbackDurationMinutes}
                        onChange={e => setFallbackDurationMinutes(Math.max(5, Number(e.target.value) || 45))}
                        className="w-16 rounded border border-slate-200 px-2 py-0.5 text-xs font-semibold"
                        aria-label="Fallback minutes"
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Step 3: Competition Checklist + Inline Optional Duration */}
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    placeholder="Filter competitions..."
                    value={compSearch}
                    onChange={e => setCompSearch(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500"
                  />
                  <select
                    value={categoryFilter}
                    onChange={e => setCategoryFilter(e.target.value)}
                    aria-label="Filter by category"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                  >
                    <option value="ALL">All Categories</option>
                    {categories.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onlyUnscheduled}
                      onChange={e => setOnlyUnscheduled(e.target.checked)}
                      className="accent-blue-600"
                    />
                    <span>Unscheduled only</span>
                  </label>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedCompIds(prev =>
                        Array.from(new Set([...prev, ...filteredCompetitions.map(c => c.id)]))
                      )
                    }
                    className="font-semibold text-blue-700 hover:underline"
                  >
                    Select visible ({filteredCompetitions.length})
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => setSelectedCompIds([])}
                    className="font-semibold text-slate-600 hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                {filteredCompetitions.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500">
                    No competitions match the current filter.
                  </p>
                ) : (
                  filteredCompetitions.map(comp => {
                    const checked = selectedCompIds.includes(comp.id);
                    const entriesCount = entriesCountByComp.get(comp.id) ?? comp.entriesCount ?? 0;
                    const inlineVal =
                      durationOverrides[comp.id] !== undefined
                        ? durationOverrides[comp.id]
                        : typeof comp.configuredDurationMinutes === 'number' &&
                            comp.configuredDurationMinutes > 0
                          ? String(comp.configuredDurationMinutes)
                          : '';
                    const isMissingTime = inlineVal.trim() === '';

                    return (
                      <div
                        key={comp.id}
                        className={`flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs ${
                          checked ? 'bg-blue-50/40' : 'bg-white'
                        }`}
                      >
                        <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={e =>
                              setSelectedCompIds(prev =>
                                e.target.checked
                                  ? [...prev, comp.id]
                                  : prev.filter(id => id !== comp.id)
                              )
                            }
                            className="h-4 w-4 accent-blue-600 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] font-bold text-blue-700">
                                {comp.code}
                              </span>
                              <span className="font-semibold text-slate-900 truncate">
                                {comp.name}
                              </span>
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                                {comp.categoryName}
                              </span>
                              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                                {comp.performanceMode === 'OFF_STAGE' ? 'Off-Stage' : 'On-Stage'}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {entriesCount} {entriesCount === 1 ? 'entry' : 'entries'} registered
                            </p>
                          </div>
                        </label>

                        <div className="flex items-center gap-2 shrink-0">
                          {isMissingTime && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800"
                              title="Total time not set yet"
                            >
                              <AlertTriangle className="h-3 w-3" /> Time not set
                            </span>
                          )}
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={5}
                              max={720}
                              placeholder="Min"
                              aria-label={`Total minutes for ${comp.name}`}
                              value={inlineVal}
                              onChange={e =>
                                setDurationOverrides(prev => ({
                                  ...prev,
                                  [comp.id]: e.target.value,
                                }))
                              }
                              className={`w-16 rounded-lg border px-2 py-1 text-center text-xs font-semibold tabular-nums outline-none ${
                                isMissingTime
                                  ? 'border-amber-300 bg-amber-50/70'
                                  : 'border-slate-200 bg-white'
                              }`}
                            />
                            <span className="text-[11px] text-slate-500">min</span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
                <span>
                  Selected: <strong>{selectedCompIds.length}</strong> competitions · Entered time:{' '}
                  <strong>{selectedStats.explicitMinutes} min</strong>
                  {selectedStats.missingCount > 0 && (
                    <span className="ml-1.5 text-amber-700 font-semibold">
                      ({selectedStats.missingCount} missing duration)
                    </span>
                  )}
                </span>
                <span>
                  Window capacity:{' '}
                  <strong>
                    {selectedStats.windowMinutes} min/stage ({selectedStats.effectiveCapacity} min total)
                  </strong>
                </span>
              </div>
            </div>
          </div>
        ) : (
          /* Preview & Manual Adjustment View */
          <div className="space-y-4">
            {globalWarnings.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                {globalWarnings.map((w, idx) => (
                  <p key={idx} className="flex items-center gap-1.5 font-medium">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                    <span>{w}</span>
                  </p>
                ))}
              </div>
            )}

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <CalendarClock className="h-4 w-4 text-blue-600" />
                  <span>Generated Conflict-Free Schedule ({previewSlots.length})</span>
                </h3>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceExistingScheduled}
                    onChange={e => setReplaceExistingScheduled(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span>Replace existing SCHEDULED slots for these items on {date}</span>
                </label>
              </div>

              {previewSlots.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                  No competitions could be placed with the current constraints. Check unplaced reasons below or edit settings.
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                  {previewSlots.map(slot => {
                    const slotIssues = previewConflictsByCompId.get(slot.competitionId) || [];
                    return (
                      <div
                        key={slot.competitionId}
                        className={`rounded-xl border p-3 text-xs space-y-2 ${
                          slotIssues.length > 0
                            ? 'border-red-300 bg-red-50/70'
                            : 'border-emerald-200 bg-emerald-50/40'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="font-mono text-[11px] font-bold text-blue-700">
                              {slot.competitionCode}
                            </span>
                            <span className="font-bold text-slate-900">{slot.competitionName}</span>
                            <span className="rounded-full bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                              {slot.categoryName}
                            </span>
                            {slot.durationSource === 'FALLBACK' && (
                              <span className="rounded-full bg-amber-100 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                ⚠ Fallback {slot.durationMinutes}m
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewSlots(prev =>
                                prev ? prev.filter(p => p.competitionId !== slot.competitionId) : prev
                              )
                            }
                            className="rounded p-1 text-slate-400 hover:bg-red-100 hover:text-red-700"
                            aria-label={`Remove ${slot.competitionName} from preview`}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Stage for ${slot.competitionName}`}
                            value={slot.stageId}
                            onChange={e =>
                              handleAdjustPreviewSlot(slot.competitionId, { stageId: e.target.value })
                            }
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
                          >
                            {stages.map(s => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5 text-slate-400" />
                            <input
                              type="time"
                              aria-label={`Start time for ${slot.competitionName}`}
                              value={formatMinutesAsInputTime(slot.startMinutes)}
                              onChange={e =>
                                handleAdjustPreviewSlot(slot.competitionId, {
                                  startInput: e.target.value,
                                })
                              }
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold"
                            />
                            <span className="text-slate-400">–</span>
                            <input
                              type="time"
                              aria-label={`End time for ${slot.competitionName}`}
                              value={formatMinutesAsInputTime(slot.endMinutes)}
                              onChange={e =>
                                handleAdjustPreviewSlot(slot.competitionId, {
                                  endInput: e.target.value,
                                })
                              }
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold"
                            />
                            <span className="text-[11px] font-medium text-slate-600">
                              ({slot.durationMinutes} min)
                            </span>
                          </div>
                        </div>

                        {slotIssues.length > 0 && (
                          <div className="text-[11px] font-semibold text-red-700 space-y-0.5">
                            {slotIssues.map((msg, i) => (
                              <p key={i}>• {msg}</p>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {unplacedItems.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-amber-900">
                  Could Not Fit / Skipped ({unplacedItems.length})
                </h4>
                <div className="max-h-40 overflow-y-auto space-y-1.5 text-xs">
                  {unplacedItems.map(item => (
                    <div
                      key={item.competitionId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2"
                    >
                      <div>
                        <span className="font-mono text-[11px] font-bold text-slate-600 mr-1.5">
                          {item.competitionCode}
                        </span>
                        <span className="font-semibold text-slate-900">{item.competitionName}</span>
                        <span className="ml-1.5 text-[11px] text-slate-500">
                          ({item.categoryName})
                        </span>
                        <p className="text-[11px] text-amber-800 mt-0.5">{item.reason}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
