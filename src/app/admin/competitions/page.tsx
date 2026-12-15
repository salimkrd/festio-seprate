'use client';

import React, { useState } from 'react';
import { jsPDF } from 'jspdf';
import { AdminLayout } from '@/components/layout/AdminLayout';
import { useFest } from '@/context/FestContext';
import { Competition, CompetitionType, CompetitionStatus, CompetitionPerformanceMode } from '@/types/fest';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import {
  findDuplicateCompetitionCode,
  getNextCompetitionCode,
  normalizeCompetitionCode
} from '@/domain/competitionCode';
import {
  MAX_ENTRIES_PER_TEAM,
  MIN_ENTRIES_PER_TEAM,
  doesCompetitionMatchLimitScope,
  normalizeMaxEntriesPerTeamInput,
  resolveMaxEntriesPerTeam,
  type CompetitionLimitScope,
} from '@/domain/competitionQuota';
import { Plus, Search, Edit2, Trash2, Trophy, MapPin, AlertCircle, FileDown, SlidersHorizontal, CheckCircle2 } from 'lucide-react';
import { drawCanvasFestivalFooter, drawCanvasFestivalHeader, mixHex, resolvePrintBrand } from '@/domain/printBranding';

export default function CompetitionsPage() {
  const { competitions, categories, teams, schedules, registrations, registrationsSyncState, participants, results, markEntries, theme, addCompetition, updateCompetition, deleteCompetition, applyCompetitionTeamLimit } = useFest();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [performanceFilter, setPerformanceFilter] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingComp, setEditingComp] = useState<Competition | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [limitModalOpen, setLimitModalOpen] = useState(false);
  const [bulkLimitValue, setBulkLimitValue] = useState(2);
  const [bulkLimitScope, setBulkLimitScope] = useState<CompetitionLimitScope>('ALL');
  const [bulkLimitSaving, setBulkLimitSaving] = useState(false);
  const [bulkLimitError, setBulkLimitError] = useState('');
  const getCompetitionRegistrations = (competitionId: string) =>
    registrations
      .filter(reg => reg.competitionId === competitionId && reg.status !== 'REJECTED' && reg.status !== 'CANCELLED')
      .sort((a, b) => a.teamName.localeCompare(b.teamName) || a.participantName.localeCompare(b.participantName));

  const handleDownloadParticipants = (competition: Competition) => {
    try {
      const brand = resolvePrintBrand(theme);
      const headerTintHex = mixHex(brand.primaryHex, '#FFFFFF', 0.1);
      const entries = getCompetitionRegistrations(competition.id);
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
      const pageWidth = 1240;
      const pageHeight = 1754;
      const margin = 70;
      const contentWidth = pageWidth - margin * 2;
      const columnWidths = [60, 145, 280, 210, 220, 185];
      const columnLabels = ['No.', 'Chest No.', 'Participant / Group Leader', 'Team', 'Registration ID', 'Status'];
      const lineHeight = 22;
      const participantsById = new Map(participants.map((participant) => [participant.id, participant] as const));
      const renderedPages: Array<{ canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; isLast: boolean }> = [];
      let currentCanvas = document.createElement('canvas');
      let currentContext = currentCanvas.getContext('2d') as CanvasRenderingContext2D;
      let currentY = 0;

      const wrapText = (ctx: CanvasRenderingContext2D, value: string, maxWidth: number) => {
        const output: string[] = [];
        String(value || '-').split('\n').forEach((paragraph) => {
          const words = paragraph.split(/\s+/).filter(Boolean);
          if (words.length === 0) {
            output.push('');
            return;
          }
          let line = '';
          words.forEach((word) => {
            const candidate = line ? line + ' ' + word : word;
            if (ctx.measureText(candidate).width <= maxWidth) {
              line = candidate;
              return;
            }
            if (line) output.push(line);
            if (ctx.measureText(word).width <= maxWidth) {
              line = word;
              return;
            }
            let fragment = '';
            Array.from(word).forEach((character) => {
              const next = fragment + character;
              if (fragment && ctx.measureText(next).width > maxWidth) {
                output.push(fragment);
                fragment = character;
              } else {
                fragment = next;
              }
            });
            line = fragment;
          });
          if (line) output.push(line);
        });
        return output.length ? output : ['-'];
      };

      const drawTableHeader = (ctx: CanvasRenderingContext2D, top: number) => {
        ctx.fillStyle = headerTintHex;
        ctx.fillRect(margin, top, contentWidth, 48);
        ctx.strokeStyle = brand.borderStrongHex;
        ctx.lineWidth = 1.5;
        ctx.font = 'bold 17px Arial, sans-serif';
        let x = margin;
        columnLabels.forEach((label, index) => {
          const lines = wrapText(ctx, label, columnWidths[index] - 14);
          ctx.strokeRect(x, top, columnWidths[index], 48);
          ctx.fillStyle = brand.surfaceHex;
          lines.slice(0, 2).forEach((line, lineIndex) => {
            ctx.fillText(line, x + 8, top + 8 + lineIndex * 20);
          });
          x += columnWidths[index];
        });
        ctx.strokeStyle = brand.primaryHex;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(margin, top + 48);
        ctx.lineTo(margin + contentWidth, top + 48);
        ctx.stroke();
      };

      const createPage = (continued: boolean) => {
        const canvas = document.createElement('canvas');
        canvas.width = pageWidth;
        canvas.height = pageHeight;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Unable to prepare the PDF page.');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, pageWidth, pageHeight);
        context.textBaseline = 'top';
        context.textAlign = 'left';

        let y = drawCanvasFestivalHeader(context, brand, {
          canvasWidth: pageWidth,
          marginX: margin,
          documentKicker: 'OFFICIAL COMPETITION PARTICIPANT LIST',
          stampBadge: competition.code || 'PARTICIPANTS',
          continued,
        });

        if (continued) {
          context.fillStyle = brand.surfaceHex;
          context.font = 'bold 21px Arial, sans-serif';
          const titleLines = wrapText(context, competition.name, contentWidth).slice(0, 2);
          titleLines.forEach((line, index) => context.fillText(line, margin, y + index * 26));
          y += titleLines.length * 26 + 12;
        } else {
          // Web-app style violet-bordered summary card
          const titleLines = wrapText(context, competition.name, contentWidth - 40).slice(0, 3);
          const meta =
            'Code: ' + competition.code +
            '    ·    Category: ' + competition.categoryName +
            '    ·    Type: ' + (competition.type === 'GROUP' ? 'Group' : 'Individual') +
            '    ·    Date: ' + (competition.date || '-') +
            '    ·    Total Entries: ' + entries.length;
          const metaLines = wrapText(context, meta, contentWidth - 40);
          const cardH = 28 + titleLines.length * 32 + 12 + metaLines.length * 24 + 16;

          context.fillStyle = brand.surfaceWashHex;
          context.fillRect(margin, y, contentWidth, cardH);
          context.strokeStyle = brand.borderStrongHex;
          context.lineWidth = 1.5;
          context.strokeRect(margin, y, contentWidth, cardH);
          context.fillStyle = brand.primaryHex;
          context.fillRect(margin, y, 7, cardH);

          context.fillStyle = brand.surfaceHex;
          context.font = 'bold 26px Arial, sans-serif';
          titleLines.forEach((line, index) => context.fillText(line, margin + 22, y + 18 + index * 32));
          context.fillStyle = '#475569';
          context.font = '17px Arial, sans-serif';
          const metaTop = y + 18 + titleLines.length * 32 + 10;
          metaLines.forEach((line, index) => context.fillText(line, margin + 22, metaTop + index * 24));
          y += cardH + 18;
        }
        drawTableHeader(context, y);
        y += 48;
        return { canvas, context, y };
      };

      const pushCurrentPage = (isLastPage: boolean) => {
        renderedPages.push({ canvas: currentCanvas, context: currentContext, isLast: isLastPage });
      };

      const beginPage = (continued: boolean) => {
        const page = createPage(continued);
        currentCanvas = page.canvas;
        currentContext = page.context;
        currentY = page.y;
      };

      beginPage(false);
      const rows = entries.map((entry, index) => {
        const participant = participantsById.get(entry.participantId || entry.groupLeaderId || '');
        const participantName = entry.participantName || participant?.name || '-';
        const displayName = entry.type === 'GROUP' ? participantName + '\nGroup entry - leader' : participantName;
        return [
          String(index + 1),
          entry.chestNumber || participant?.bib || '-',
          displayName,
          entry.teamName ? entry.teamName + (entry.teamCode ? ' (' + entry.teamCode + ')' : '') : '-',
          entry.code || '-',
          entry.status || '-'
        ];
      });

      if (rows.length === 0) {
        const emptyHeight = 56;
        currentContext.fillStyle = '#64748b';
        currentContext.font = '18px Arial, sans-serif';
        currentContext.fillText('No participants registered for this competition.', margin + 12, currentY + 18);
        currentContext.strokeStyle = brand.borderHex;
        currentContext.strokeRect(margin, currentY, contentWidth, emptyHeight);
        currentY += emptyHeight;
      } else {
        rows.forEach((row, rowIndex) => {
          currentContext.font = '16px Arial, sans-serif';
          const cellLines = row.map((value, columnIndex) =>
            wrapText(currentContext, value, columnWidths[columnIndex] - 16)
          );
          const maxLines = Math.max(...cellLines.map((lines) => lines.length));
          const rowHeight = Math.max(42, maxLines * lineHeight + 16);
          if (currentY + rowHeight > pageHeight - 104) {
            pushCurrentPage(false);
            beginPage(true);
          }

          currentContext.fillStyle = rowIndex % 2 === 0 ? '#ffffff' : brand.surfaceWashHex;
          currentContext.fillRect(margin, currentY, contentWidth, rowHeight);
          currentContext.strokeStyle = brand.borderHex;
          currentContext.lineWidth = 1;
          let x = margin;
          cellLines.forEach((lines, columnIndex) => {
            currentContext.strokeRect(x, currentY, columnWidths[columnIndex], rowHeight);
            currentContext.fillStyle = columnIndex === 1 ? brand.primaryHex : brand.surfaceHex;
            currentContext.font = columnIndex <= 1 ? 'bold 16px Arial, sans-serif' : '16px Arial, sans-serif';
            lines.forEach((line, lineIndex) => {
              currentContext.fillText(line, x + 8, currentY + 8 + lineIndex * lineHeight);
            });
            x += columnWidths[columnIndex];
          });
          currentY += rowHeight;
        });
      }

      pushCurrentPage(true);
      const totalPages = renderedPages.length;
      renderedPages.forEach((pageItem, idx) => {
        drawCanvasFestivalFooter(pageItem.context, brand, {
          page: idx + 1,
          totalPages,
          canvasWidth: pageWidth,
          canvasHeight: pageHeight,
          marginX: margin,
          footerY: pageHeight - 44,
          contextLabel: pageItem.isLast
            ? `${competition.code} · Total registered entries: ${entries.length}`
            : `${competition.code} Participant List`,
        });
        const image = pageItem.canvas.toDataURL('image/jpeg', 0.94);
        if (idx > 0) pdf.addPage();
        pdf.addImage(image, 'JPEG', 0, 0, 210, 297, 'participant-page-' + (idx + 1), 'FAST');
      });

      pdf.setProperties({
        title: competition.name + ' - Participant List',
        subject: 'A4 competition participant list',
        creator: brand.festivalName
      });
      const safeName = (competition.code + '-' + competition.name + '-participants')
        .replace(/[^\w-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '') || 'competition-participants';
      pdf.save(safeName + '.pdf');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to generate the participant PDF.');
    }
  };

  // Form State
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [codeAutoMode, setCodeAutoMode] = useState(true);
  const [categoryId, setCategoryId] = useState(categories[0]?.id || '');
  const [type, setType] = useState<CompetitionType>('SOLO');
  const [performanceMode, setPerformanceMode] = useState<CompetitionPerformanceMode | ''>('STAGE');
  const [groupSize, setGroupSize] = useState(2);
  const [configuredDurationInput, setConfiguredDurationInput] = useState('');
  const [inlineSavingDurationId, setInlineSavingDurationId] = useState<string | null>(null);
  const [maxEntriesPerTeam, setMaxEntriesPerTeam] = useState(2);
  const [status, setStatus] = useState<CompetitionStatus>('SCHEDULED');
  const [error, setError] = useState('');

  // Judge assignments are managed through Mark Entry (judgeAssignments collection).
  // Do not display stale legacy names from Competition.assignedJudges.
  const getAssignedJudgeNames = (competitionId: string) => {
    const seen = new Set<string>();
    return markEntries
      .filter(entry => entry.competitionId === competitionId && !entry.revoked && entry.status !== 'REVOKED')
      .map(entry => entry.judgeName?.trim() || '')
      .filter(judgeName => {
        const key = judgeName.toLocaleLowerCase();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  };

  const filteredCompetitions = competitions.filter(comp => {
    const matchesSearch = comp.name.toLowerCase().includes(search.toLowerCase()) ||
                          comp.code.toLowerCase().includes(search.toLowerCase());
    const matchesCat = categoryFilter === 'ALL' || comp.categoryId === categoryFilter;
    const matchesType = typeFilter === 'ALL' || comp.type === typeFilter;
    const matchesPerformance = performanceFilter === 'ALL' || (performanceFilter === 'UNCLASSIFIED' ? !comp.performanceMode : comp.performanceMode === performanceFilter);
    return matchesSearch && matchesCat && matchesType && matchesPerformance;
  });

  const suggestedNextCode = getNextCompetitionCode(competitions);
  const displayedCode = !editingComp && codeAutoMode ? suggestedNextCode : code;
  const liveDuplicateCode = findDuplicateCompetitionCode(competitions, displayedCode, editingComp?.id);

  const handleOpenAdd = () => {
    setEditingComp(null);
    setName('');
    setCode(getNextCompetitionCode(competitions));
    setCodeAutoMode(true);
    setCategoryId(categories[0]?.id || '');
    setType('SOLO');
    setPerformanceMode('STAGE');
    setGroupSize(2);
    setConfiguredDurationInput('');
    setMaxEntriesPerTeam(theme.defaultMaxEntriesPerTeam || 2);
    setStatus('SCHEDULED');
    setError('');
    setModalOpen(true);
  };

  const handleOpenBulkLimit = () => {
    setBulkLimitValue(theme.defaultMaxEntriesPerTeam || 2);
    setBulkLimitScope('ALL');
    setBulkLimitError('');
    setLimitModalOpen(true);
  };

  const handleSaveBulkLimit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkLimitSaving) return;
    setBulkLimitError('');
    let parsedLimit: number;
    try {
      parsedLimit = normalizeMaxEntriesPerTeamInput(bulkLimitValue);
    } catch (err: unknown) {
      setBulkLimitError(err instanceof Error ? err.message : 'Enter a valid limit.');
      return;
    }

    setBulkLimitSaving(true);
    try {
      const result = await applyCompetitionTeamLimit(parsedLimit, bulkLimitScope);
      setLimitModalOpen(false);
      setActionError(null);
      const scopeDesc =
        result.targetType === 'SOLO'
          ? 'individual competitions'
          : result.targetType === 'GROUP'
            ? 'group competitions'
            : 'all competitions';
      setActionSuccess(
        `Applied Max ${result.maxEntriesPerTeam} entr${result.maxEntriesPerTeam === 1 ? 'y' : 'ies'} per team across ${result.updatedCount} ${scopeDesc}.`
      );
    } catch (err: unknown) {
      setBulkLimitError(err instanceof Error ? err.message : 'Failed to update competition limits.');
    } finally {
      setBulkLimitSaving(false);
    }
  };

  const handleOpenEdit = (comp: Competition) => {
    setEditingComp(comp);
    setName(comp.name);
    setCode(comp.code);
    setCodeAutoMode(false);
    setCategoryId(comp.categoryId);
    setType(comp.type);
    setPerformanceMode(comp.performanceMode || '');
    setGroupSize(comp.groupSize || 2);
    setConfiguredDurationInput(
      typeof comp.configuredDurationMinutes === 'number' && comp.configuredDurationMinutes > 0
        ? String(comp.configuredDurationMinutes)
        : ''
    );
    setMaxEntriesPerTeam(comp.maxEntriesPerTeam);
    setStatus(comp.status);
    setError('');
    setModalOpen(true);
  };

  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');

    const normalizedCode = normalizeCompetitionCode(displayedCode);
    const duplicateCode = findDuplicateCompetitionCode(competitions, normalizedCode, editingComp?.id);
    if (duplicateCode) {
      setError(`Competition code "${normalizedCode}" is already used by "${duplicateCode.name}". Use the existing competition or choose a unique code.`);
      return;
    }

    if (!name || !normalizedCode) {
      setError('Please provide competition name and code.');
      return;
    }

    const category = categories.find(c => c.id === categoryId);
    if (!category) {
      setError('Please select a valid category. You must create at least one category before adding competitions.');
      return;
    }
    if (editingComp && type !== editingComp.type && (
      registrations.some(r => r.competitionId === editingComp.id) || results.some(r => r.competitionId === editingComp.id)
    )) {
      setError('Competition format cannot be changed after registrations or results exist.');
      return;
    }
    if (!performanceMode) {
      setError('Select Stage or Off Stage before saving the competition.');
      return;
    }
    if (type === 'GROUP' && (!Number.isInteger(groupSize) || groupSize < 2)) {
      setError('Group members per entry must be at least 2.');
      return;
    }
    const parsedMaxEntriesPerTeam = Number(maxEntriesPerTeam);
    if (!Number.isInteger(parsedMaxEntriesPerTeam) || parsedMaxEntriesPerTeam < 1 || parsedMaxEntriesPerTeam > 50) {
      setError('Max entries per team must be a whole number between 1 and 50.');
      return;
    }
    const cleanDurationText = configuredDurationInput.trim();
    let parsedConfiguredDuration: number | null = null;
    if (cleanDurationText !== '') {
      const n = Number(cleanDurationText);
      if (!Number.isInteger(n) || n < 5 || n > 720) {
        setError('Optional total competition duration must be a whole number between 5 and 720 minutes.');
        return;
      }
      parsedConfiguredDuration = n;
    }
    const compData = {
      name,
      code: normalizedCode,
      categoryId: category.id,
      categoryName: category.name,
      type,
      performanceMode,
      groupSize: type === 'GROUP' ? groupSize : 1,
      configuredDurationMinutes: parsedConfiguredDuration,
      durationMinutes: parsedConfiguredDuration ?? editingComp?.durationMinutes ?? 60,
      maxEntriesPerTeam: parsedMaxEntriesPerTeam,
      assignedJudges: editingComp ? editingComp.assignedJudges : ['Prof. David Miller'],
      status,
      criteria: editingComp ? editingComp.criteria : [
        { id: 'cr-1', name: 'Subject Mastery & Accuracy', maxMarks: 35 },
        { id: 'cr-2', name: 'Artistic Delivery & Articulation', maxMarks: 35 },
        { id: 'cr-3', name: 'Overall Impression & Timing', maxMarks: 30 }
      ]
    };

    setSaving(true);
    try {
      if (editingComp) {
        await updateCompetition(editingComp.id, compData);
      } else {
        await addCompetition({ ...compData, stageId: '', stageName: '', date: '', timeSlot: '' });
      }
      setModalOpen(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save competition.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (confirm(`Are you sure you want to delete competition "${name}"?`)) {
      setActionError(null);
      setDeletingId(id);
      try {
        await deleteCompetition(id);
      } catch (err: unknown) {
        setActionError(err instanceof Error ? err.message : 'Failed to delete competition.');
      } finally {
        setDeletingId(null);
      }
    }
  };

  const getScheduleStatusBadge = (status: Competition['scheduleStatus']) => {
    switch (status || 'SCHEDULED') {
      case 'LIVE':
        return <Badge variant="error" size="sm" dot>LIVE</Badge>;
      case 'COMPLETED':
        return <Badge variant="success" size="sm" dot>COMPLETED</Badge>;
      case 'SCHEDULED':
      default:
        return <Badge variant="default" size="sm" dot>SCHEDULED</Badge>;
    }
  };

  // Publishing an official result completes the competition even when its
  // operational schedule status was not manually moved to COMPLETED.
  const getCompetitionStatusBadge = (competition: Competition) => {
    const hasPublishedResult = results.some(result =>
      result.competitionId === competition.id && result.resultStatus === 'PUBLISHED'
    );
    return getScheduleStatusBadge(
      hasPublishedResult ? 'COMPLETED' : competition.scheduleStatus
    );
  };

  return (
    <AdminLayout>
      <>
      <div className="w-full max-w-[1600px] space-y-6 lg:space-y-8">
        {/* Header */}
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
              Competition Directory
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
              Configure festival artistic, literary, and stage events with judging criteria
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="outline"
              size="md"
              leftIcon={<SlidersHorizontal className="w-4 h-4" />}
              onClick={handleOpenBulkLimit}
            >
              Set Team Limit
            </Button>
            <Button
              variant="primary"
              size="md"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={handleOpenAdd}
            >
              Create Competition
            </Button>
          </div>
        </div>

        {/* Action Success Banner */}
        {actionSuccess && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm text-emerald-800">
            <div className="flex min-w-0 items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="min-w-0 break-words font-medium">{actionSuccess}</span>
            </div>
            <button onClick={() => setActionSuccess(null)} className="shrink-0 text-emerald-700 hover:text-emerald-900 font-bold ml-2">
              ✕
            </button>
          </div>
        )}

        {/* Action Error Banner */}
        {actionError && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-700">
            <div className="flex min-w-0 items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
              <span className="min-w-0 break-words">{actionError}</span>
            </div>
            <button onClick={() => setActionError(null)} className="shrink-0 text-red-500 hover:text-red-700 font-bold ml-2">
              ✕
            </button>
          </div>
        )}

        {/* Filter bar */}
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="relative w-full flex-1 xl:max-w-md">
            <Search className="w-4 h-4 text-[#526070] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search competition code or title..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10"
            />
          </div>

          <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2 xl:flex xl:w-auto xl:flex-wrap">
            <select
              aria-label="Filter by Category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="min-w-0 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-700 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 xl:min-w-[150px]"
            >
              <option value="ALL">All Categories</option>
              {categories.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>

            <select
              aria-label="Filter by Competition Type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="min-w-0 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-700 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 xl:min-w-[150px]"
            >
              <option value="ALL">All Types</option>
              <option value="SOLO">Individual Contests</option>
              <option value="GROUP">Group Contests</option>
            </select>
            <select
              aria-label="Filter by Performance Mode"
              value={performanceFilter}
              onChange={(e) => setPerformanceFilter(e.target.value)}
              className="min-w-0 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-700 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 xl:min-w-[150px]"
            >
              <option value="ALL">All Performance Modes</option>
              <option value="STAGE">Stage</option>
              <option value="OFF_STAGE">Off Stage</option>
              <option value="UNCLASSIFIED">Unclassified</option>
            </select>
          </div>
        </div>

        {/* Competitions Table */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-1 border-b border-slate-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <h3 className="text-base font-semibold text-slate-900">Competitions</h3>
            <span className="text-sm text-slate-500">Showing <span className="font-semibold tabular-nums text-slate-700">{filteredCompetitions.length}</span> of {competitions.length} events</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3.5">Code &amp; Title</th>
                  <th className="px-4 py-3.5">Category</th>
                  <th className="px-4 py-3.5 text-center">Type</th>
                  <th className="px-4 py-3.5 text-center">Performance</th>
                  <th className="px-4 py-3.5 text-center">Group Size</th>
                  <th className="px-4 py-3.5 text-center">Entries</th>
                  <th className="px-4 py-3.5 text-center">Total Time (Opt.)</th>
                  <th className="px-4 py-3.5">Stage Assignment</th>
                  <th className="px-4 py-3.5">Assigned Judges</th>
                  <th className="px-4 py-3.5 text-center">Status</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E1E7EF]">
                {filteredCompetitions.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-6 py-16 text-center text-sm text-slate-500">
                      <div className="flex flex-col items-center justify-center gap-3">
                        <Trophy className="w-8 h-8 text-[#94A3B8]" />
                        <p className="font-semibold text-sm text-[#111111]">
                          {competitions.length === 0 ? 'No competitions configured' : 'No competitions found'}
                        </p>
                        <p className="text-xs text-[#526070]">
                          {competitions.length === 0
                            ? "Use 'Create Competition' to configure competitions."
                            : 'No competitions match your filter criteria.'}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredCompetitions.map((comp) => (
                    <tr key={comp.id} className="transition-colors hover:bg-slate-50/80">
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-xs font-bold text-[#2563EB] bg-blue-50 px-2 py-0.5 rounded border border-blue-100">
                            {comp.code}
                          </span>
                          <span className="font-bold text-[#111111] text-sm">{comp.name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-4 font-medium text-slate-700">
                        {comp.categoryName}
                      </td>
                      <td className="px-4 py-4 text-center">
                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded ${comp.type === 'SOLO' ? 'bg-slate-100 text-slate-800' : 'bg-purple-100 text-purple-800'}`}>
                          {comp.type === 'SOLO' ? 'Individual' : 'Group'}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-center font-medium text-slate-600">{comp.performanceMode === 'STAGE' ? 'Stage' : comp.performanceMode === 'OFF_STAGE' ? 'Off Stage' : 'Unclassified'}</td>
                      <td className="px-4 py-4 text-center font-medium text-slate-700">{comp.type === 'GROUP' ? (comp.groupSize || 'Not set') : '—'}</td>
                      <td className="px-4 py-4 text-center">
                        <div className="font-semibold tabular-nums text-slate-900">
                          {registrationsSyncState === 'ready'
                            ? getCompetitionRegistrations(comp.id).length
                            : comp.entriesCount}
                        </div>
                        <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                          Max {resolveMaxEntriesPerTeam(comp)}/team
                        </div>
                      </td>
                      <td className="px-4 py-4 text-center">
                        <div className="inline-flex flex-col items-center gap-1">
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              min={5}
                              max={720}
                              placeholder="Not set"
                              aria-label={`Optional total duration in minutes for ${comp.name}`}
                              defaultValue={
                                typeof comp.configuredDurationMinutes === 'number' &&
                                comp.configuredDurationMinutes > 0
                                  ? comp.configuredDurationMinutes
                                  : ''
                              }
                              key={`${comp.id}:${comp.configuredDurationMinutes ?? 'unset'}`}
                              disabled={inlineSavingDurationId === comp.id}
                              onBlur={async (e) => {
                                const raw = e.target.value.trim();
                                const nextVal = raw === '' ? null : Number(raw);
                                const prevVal = comp.configuredDurationMinutes ?? null;
                                if (nextVal === prevVal) return;
                                if (
                                  nextVal !== null &&
                                  (!Number.isInteger(nextVal) || nextVal < 5 || nextVal > 720)
                                ) {
                                  setActionError(
                                    `"${comp.name}": Total duration must be 5–720 minutes (or leave blank).`
                                  );
                                  e.target.value = prevVal ? String(prevVal) : '';
                                  return;
                                }
                                setActionError(null);
                                setInlineSavingDurationId(comp.id);
                                try {
                                  await updateCompetition(comp.id, {
                                    configuredDurationMinutes: nextVal,
                                    ...(nextVal !== null ? { durationMinutes: nextVal } : {}),
                                  });
                                } catch (err: unknown) {
                                  setActionError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Could not update duration.'
                                  );
                                  e.target.value = prevVal ? String(prevVal) : '';
                                } finally {
                                  setInlineSavingDurationId(null);
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  (e.target as HTMLInputElement).blur();
                                }
                              }}
                              className={`w-20 rounded-lg border px-2 py-1 text-center text-xs font-semibold tabular-nums outline-none transition ${
                                comp.configuredDurationMinutes
                                  ? 'border-slate-200 bg-white text-slate-800 focus:border-blue-500'
                                  : 'border-amber-200 bg-amber-50/70 text-amber-900 placeholder:text-amber-700/70 focus:border-amber-500'
                              }`}
                            />
                            <span className="text-[11px] font-medium text-slate-500">min</span>
                          </div>
                          {!comp.configuredDurationMinutes && (
                            <span className="text-[10px] font-medium text-amber-700">
                              Optional · Not set
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-4 text-slate-600">
                        <div className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#526070] shrink-0" />
                          <span className="truncate max-w-[150px]">
                            {[...new Set(schedules.filter(slot => slot.competitionId === comp.id).map(slot => slot.stageName).filter(Boolean))].join(', ') || 'Not scheduled'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-slate-600">
                        {getAssignedJudgeNames(comp.id).length > 0 ? getAssignedJudgeNames(comp.id).join(', ') : 'Pending Assignment'}
                      </td>
                      <td className="px-4 py-4 text-center">
                        {getCompetitionStatusBadge(comp)}
                      </td>
                      <td className="px-4 py-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDownloadParticipants(comp)}
                            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-emerald-50 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                            title="Download Participants List (A4)"
                            aria-label={`Download participant list for ${comp.name}`}
                          >
                            <FileDown className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(comp)}
                            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                            title="Edit Competition"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(comp.id, comp.name)}
                            disabled={deletingId === comp.id}
                            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:opacity-50"
                            title="Delete Competition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Add/Edit Modal */}
        <Modal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          title={editingComp ? `Edit Competition (${editingComp.name})` : 'Create New Competition'}
          description="Define event rules, stage location, duration, and maximum registration quotas"
          maxWidth="xl"
          footer={
            <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" size="md" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="md" onClick={handleSave} isLoading={saving} disabled={saving}>
                {editingComp ? 'Update Competition' : 'Save Competition'}
              </Button>
            </div>
          }
        >
          <form onSubmit={handleSave} className="space-y-6">
            {error && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium leading-5 text-red-700">{error}</div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-5">
              <div className="sm:col-span-2">
                <Input
                  label="Competition Name"
                  placeholder="e.g. Extempore Speech (English)"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Input
                  label="Event Code"
                  placeholder="e.g. CMP-01"
                  value={displayedCode}
                  onChange={(e) => {
                    setCodeAutoMode(false);
                    setCode(e.target.value);
                  }}
                  required
                />
                {liveDuplicateCode ? (
                  <p className="text-[11px] font-semibold text-red-600">
                    Already used by &ldquo;{liveDuplicateCode.name}&rdquo;.{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setCode(suggestedNextCode);
                        setCodeAutoMode(!editingComp);
                        setError('');
                      }}
                      className="underline hover:no-underline"
                    >
                      Use {suggestedNextCode}
                    </button>
                  </p>
                ) : !editingComp ? (
                  <p className="text-[11px] text-slate-500">
                    Auto-assigned sequentially ({suggestedNextCode})
                  </p>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5">
              <Select
                label="Category Division"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                options={categories.map(c => ({ value: c.id, label: c.name }))}
              />
              <Select
                label="Competition Format"
                value={type}
                onChange={(e) => setType(e.target.value as CompetitionType)}
                options={[
                  { value: 'SOLO', label: 'Individual Contest' },
                  { value: 'GROUP', label: 'Group Ensemble (Team Item)' }
                ]}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5">
              <Select
                label="Performance Mode"
                value={performanceMode}
                onChange={(e) => setPerformanceMode(e.target.value as CompetitionPerformanceMode)}
                options={[{ value: '', label: 'Select classification' }, { value: 'STAGE', label: 'Stage' }, { value: 'OFF_STAGE', label: 'Off Stage' }]}
              />
              {type === 'GROUP' && (
                <Input label="Members Per Group" type="number" min={2} value={groupSize} onChange={(e) => setGroupSize(Number(e.target.value))} />
              )}
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5">
              <Input
                label="Max Entries / Team"
                type="number"
                min={1}
                max={50}
                value={maxEntriesPerTeam}
                onChange={(e) => setMaxEntriesPerTeam(Number(e.target.value))}
              />
              <div className="self-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs leading-5 text-slate-600">
                {(() => {
                  const perTeam = Number.isInteger(Number(maxEntriesPerTeam)) && Number(maxEntriesPerTeam) >= 1
                    ? Math.floor(Number(maxEntriesPerTeam))
                    : 1;
                  const unitLabel = type === 'GROUP'
                    ? (perTeam === 1 ? 'group entry' : 'group entries')
                    : (perTeam === 1 ? 'participant' : 'participants');
                  const teamCount = teams.length;
                  return (
                    <>
                      <p className="font-semibold text-slate-800">
                        Each team can register up to {perTeam} {unitLabel}.
                      </p>
                      <p className="mt-0.5 text-slate-500">
                        {teamCount > 0
                          ? `With ${teamCount} team${teamCount === 1 ? '' : 's'}, total capacity is ${teamCount * perTeam} entries across the festival.`
                          : `Example: across 6 teams, total capacity is ${6 * perTeam} entries.`}
                      </p>
                    </>
                  );
                })()}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-2">
              <Input
                label="Total Event Duration (Minutes — Optional)"
                type="number"
                min={5}
                max={720}
                placeholder="Optional — e.g. 60 for all entries combined"
                value={configuredDurationInput}
                onChange={(e) => setConfiguredDurationInput(e.target.value)}
              />
              <p className="text-xs leading-5 text-slate-600">
                Enter the total minutes required for all entries in this competition (for example, if 10 entries take ~5 min each, enter <strong>50</strong>). Leave blank if not decided yet — Auto Scheduler will display a warning reminder.
              </p>
            </div>

            <p className="rounded-xl border border-blue-100 bg-blue-50 px-3.5 py-3 text-xs leading-5 text-blue-800">
              Stage venue, competition date and time slot are managed centrally from the Schedule page after the competition is created.
            </p>

            <Select
              label="Evaluation State"
              value={status}
              onChange={(e) => setStatus(e.target.value as CompetitionStatus)}
              options={[
                { value: 'SCHEDULED', label: 'Scheduled (Awaiting start)' },
                { value: 'IN_PROGRESS', label: 'In Progress (Active on Stage)' },
                { value: 'MARKS_ENTERED', label: 'Marks Entered (Ready for Review)' },
                { value: 'PUBLISHED', label: 'Published (Officially Approved)' }
              ]}
            />
          </form>
        </Modal>

        {/* Bulk Set Per-Team Limit Modal */}
        <Modal
          isOpen={limitModalOpen}
          onClose={() => setLimitModalOpen(false)}
          title="Set Per-Team Registration Limit"
          description="Apply one maximum entries-per-team limit across competitions at once."
          maxWidth="md"
          footer={
            <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" size="md" onClick={() => setLimitModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="md" onClick={handleSaveBulkLimit} isLoading={bulkLimitSaving} disabled={bulkLimitSaving}>
                Apply to {competitions.filter(c => doesCompetitionMatchLimitScope(c.type, bulkLimitScope)).length} Competition{competitions.filter(c => doesCompetitionMatchLimitScope(c.type, bulkLimitScope)).length === 1 ? '' : 's'}
              </Button>
            </div>
          }
        >
          <form onSubmit={handleSaveBulkLimit} className="space-y-5">
            {bulkLimitError && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium leading-5 text-red-700">
                {bulkLimitError}
              </div>
            )}

            <div className="space-y-2">
              <span className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Apply To
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {([
                  { value: 'ALL', label: `All (${competitions.length})` },
                  { value: 'SOLO', label: `Individual (${competitions.filter(c => c.type === 'SOLO').length})` },
                  { value: 'GROUP', label: `Group (${competitions.filter(c => c.type === 'GROUP').length})` },
                ] as const).map(option => {
                  const active = bulkLimitScope === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setBulkLimitScope(option.value)}
                      aria-pressed={active}
                      className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition cursor-pointer ${
                        active
                          ? 'border-blue-600 bg-blue-50 text-blue-700 ring-2 ring-blue-100'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <Input
              label="Max Entries / Team"
              type="number"
              min={MIN_ENTRIES_PER_TEAM}
              max={MAX_ENTRIES_PER_TEAM}
              value={bulkLimitValue}
              onChange={(e) => setBulkLimitValue(Number(e.target.value))}
              required
            />

            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-5 text-slate-600 space-y-1">
              {(() => {
                const previewLimit = Number.isInteger(Number(bulkLimitValue)) && Number(bulkLimitValue) >= 1
                  ? Math.floor(Number(bulkLimitValue))
                  : 1;
                const matchingCount = competitions.filter(c => doesCompetitionMatchLimitScope(c.type, bulkLimitScope)).length;
                const teamCount = teams.length;
                return (
                  <>
                    <p className="font-semibold text-slate-800">
                      Each team can register up to {previewLimit} entr{previewLimit === 1 ? 'y' : 'ies'} per competition ({matchingCount} matching event{matchingCount === 1 ? '' : 's'}).
                    </p>
                    <p>
                      {teamCount > 0
                        ? `With ${teamCount} team${teamCount === 1 ? '' : 's'}, each competition allows up to ${teamCount * previewLimit} total entries (${previewLimit} per team).`
                        : `Example: across 6 teams, each competition allows up to ${6 * previewLimit} total entries.`}
                    </p>
                    {bulkLimitScope === 'ALL' && (
                      <p className="text-slate-500">
                        Also updates the default limit for newly created competitions. Existing registrations are preserved.
                      </p>
                    )}
                  </>
                );
              })()}
            </div>
          </form>
        </Modal>
      </div>
      </>
    </AdminLayout>
  );
}