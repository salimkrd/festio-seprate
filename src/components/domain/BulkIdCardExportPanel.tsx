'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckSquare,
  FileDown,
  IdCard,
  LoaderCircle,
  Printer,
  Scissors,
  Search,
  Square,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { IdCardBadge } from '@/components/domain/IdCardBadge';
import {
  BULK_ID_CARD_LAYOUT_OPTIONS,
  doesParticipantMatchSelectedCategories,
  filterAndSortParticipantsForIdExport,
  getBulkIdCardLayout,
  paginateIdCardItems,
  type BulkIdCardLayoutId,
  type BulkIdCardSortMode,
} from '@/domain/bulkIdCardPrint';
import { isOpenCategoryPolicy, resolveCategoryEligibilityPolicy } from '@/domain/eligibility';
import { resolveIdCardPalette } from '@/domain/idCardDesign';
import { countParticipantRegisteredCompetitions } from '@/domain/registrationCounts';
import { prepareBulkIdCards, type PreparedBulkIdCardItem } from '@/lib/bulkIdCardPreparation';
import { exportBulkIdCardsPdf } from '@/utils/canvasExport';
import type { Category, Participant, PublicThemeSettings, Registration } from '@/types/fest';

interface BulkIdCardExportPanelProps {
  participants: readonly Participant[];
  participantsSyncState: string;
  categories: readonly Category[];
  registrations: readonly Registration[];
  theme: PublicThemeSettings;
  safeFestivalName: string;
  scopedHeaders: (headers?: Record<string, string>) => Record<string, string>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function BulkIdCardExportPanel({
  participants,
  participantsSyncState,
  categories,
  registrations,
  theme,
  safeFestivalName,
  scopedHeaders,
  onNotify,
}: BulkIdCardExportPanelProps) {
  const enrollmentCategories = useMemo(
    () =>
      categories.filter(
        (cat) => !isOpenCategoryPolicy(resolveCategoryEligibilityPolicy(cat))
      ),
    [categories]
  );

  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const categoryInitDone = useRef(false);

  useEffect(() => {
    if (categoryInitDone.current || enrollmentCategories.length === 0) return;
    categoryInitDone.current = true;
    setSelectedCategoryIds(enrollmentCategories.map((c) => c.id));
  }, [enrollmentCategories]);

  const [teamFilter, setTeamFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<BulkIdCardSortMode>('CHEST_ASC');
  const [cardsPerPage, setCardsPerPage] = useState<BulkIdCardLayoutId>(6);
  const [showCropMarks, setShowCropMarks] = useState(true);

  const [busyAction, setBusyAction] = useState<'PRINT' | 'PDF' | null>(null);
  const [progressText, setProgressText] = useState('');
  const [preparedPrintItems, setPreparedPrintItems] = useState<PreparedBulkIdCardItem[]>([]);

  const layout = useMemo(() => getBulkIdCardLayout(cardsPerPage), [cardsPerPage]);
  const palette = useMemo(() => resolveIdCardPalette(theme), [theme]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const cat of enrollmentCategories) {
      counts.set(
        cat.id,
        participants.filter((p) => doesParticipantMatchSelectedCategories(p, [cat])).length
      );
    }
    return counts;
  }, [enrollmentCategories, participants]);

  const teamOptions = useMemo(
    () =>
      Array.from(new Set(participants.map((p) => p.teamName).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [participants]
  );

  const filteredParticipants = useMemo(
    () =>
      filterAndSortParticipantsForIdExport(participants, {
        selectedCategoryIds,
        allCategories: enrollmentCategories,
        teamFilter,
        search,
        sortBy,
      }),
    [participants, selectedCategoryIds, enrollmentCategories, teamFilter, search, sortBy]
  );

  const printableParticipants = useMemo(
    () => filteredParticipants.filter((p) => Boolean(p.bib?.trim())),
    [filteredParticipants]
  );
  const missingBibCount = filteredParticipants.length - printableParticipants.length;

  const estimatedPages =
    printableParticipants.length > 0
      ? Math.ceil(printableParticipants.length / layout.id)
      : 0;

  const previewFirstPage = useMemo(
    () => printableParticipants.slice(0, layout.id),
    [printableParticipants, layout.id]
  );

  const printPages = useMemo(
    () => paginateIdCardItems(preparedPrintItems, layout.id),
    [preparedPrintItems, layout.id]
  );

  const preparedKey = useMemo(
    () => preparedPrintItems.map((item) => item.participant.id).join('|'),
    [preparedPrintItems]
  );
  const targetKey = useMemo(
    () => printableParticipants.map((p) => p.id).join('|'),
    [printableParticipants]
  );

  const toggleCategory = (catId: string) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const ensureReady = (): boolean => {
    if (participantsSyncState !== 'ready') {
      onNotify('Participants are still synchronizing. Please wait a moment and retry.', 'error');
      return false;
    }
    if (selectedCategoryIds.length === 0) {
      onNotify('Select at least one category before exporting ID cards.', 'error');
      return false;
    }
    if (printableParticipants.length === 0) {
      onNotify('No participants with assigned Chest Numbers match the selected filters.', 'error');
      return false;
    }
    return true;
  };

  const getPreparedItems = async (): Promise<PreparedBulkIdCardItem[]> => {
    if (preparedPrintItems.length > 0 && preparedKey === targetKey) {
      return preparedPrintItems;
    }
    const result = await prepareBulkIdCards({
      participants: printableParticipants,
      scopedHeaders,
      onProgress: (phase, done, total) => {
        if (phase === 'QR') {
          setProgressText(`Signing QR badges (${done}/${total})…`);
        } else {
          setProgressText(`Loading participant photos (${done}/${total})…`);
        }
      },
    });
    if (result.items.length === 0) {
      throw new Error('No participants had valid Chest Numbers for QR badge generation.');
    }
    setPreparedPrintItems(result.items);
    return result.items;
  };

  const handlePrintA4Sheets = async () => {
    if (!ensureReady() || busyAction) return;
    setBusyAction('PRINT');
    setProgressText('Preparing A4 ID card sheets…');
    try {
      await getPreparedItems();
      setProgressText('Opening print dialog…');
      await new Promise((resolve) => window.setTimeout(resolve, 90));
      const cleanup = () => document.body.classList.remove('print-id-cards-mode');
      document.body.classList.add('print-id-cards-mode');
      window.addEventListener('afterprint', cleanup, { once: true });
      window.print();
    } catch (err) {
      document.body.classList.remove('print-id-cards-mode');
      onNotify(
        err instanceof Error ? err.message : 'Unable to prepare ID card print sheets.',
        'error'
      );
    } finally {
      setBusyAction(null);
      setProgressText('');
    }
  };

  const handleDownloadPdf = async () => {
    if (!ensureReady() || busyAction) return;
    setBusyAction('PDF');
    setProgressText('Preparing signed QR badges…');
    try {
      const items = await getPreparedItems();
      await exportBulkIdCardsPdf(items, {
        layout,
        festivalName: theme.festivalName,
        institutionName: theme.institutionName,
        festivalNameFont: theme.festivalNameFont,
        theme,
        palette,
        showCropMarks,
        filename: `${safeFestivalName}_Participant_ID_Cards_${layout.id}perA4.pdf`,
        onProgress: (done, total) => {
          setProgressText(`Rendering A4 PDF cards (${done}/${total})…`);
        },
      });
      onNotify(
        `Downloaded ${items.length} ID cards across ${Math.ceil(items.length / layout.id)} A4 page(s) (${layout.shortLabel}).`
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to generate A4 ID Cards PDF.',
        'error'
      );
    } finally {
      setBusyAction(null);
      setProgressText('');
    }
  };

  const allSelected =
    enrollmentCategories.length > 0 &&
    enrollmentCategories.every((c) => selectedCategoryIds.includes(c.id));

  const sheetStartMarginNote = `${layout.cols} × ${layout.rows} grid · ${layout.orientation === 'landscape' ? 'A4 Landscape' : 'A4 Portrait'} · ~${Math.round(layout.cardWidthMm)} × ${Math.round(layout.cardHeightMm)} mm/card`;

  return (
    <>
      <section className="space-y-4">
        {/* Header & Primary Export Actions */}
        <div className="flex flex-col gap-3 rounded-xl border border-[#E1E7EF] bg-white p-4 shadow-sm md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#111827]">
              Bulk Participant ID Cards (with Signed QR Code)
            </h2>
            <p className="mt-1 max-w-2xl text-[11px] leading-5 text-[#64748B]">
              Select categories, choose how many ID cards fit per A4 page, and print directly or export a print-shop ready A4 PDF. Each card includes a verified Chest Number QR badge.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<FileDown className="h-4 w-4 text-red-600" />}
              onClick={() => void handleDownloadPdf()}
              isLoading={busyAction === 'PDF'}
              disabled={Boolean(busyAction) || printableParticipants.length === 0 || participantsSyncState !== 'ready'}
            >
              Download A4 PDF
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Printer className="h-4 w-4" />}
              onClick={() => void handlePrintA4Sheets()}
              isLoading={busyAction === 'PRINT'}
              disabled={Boolean(busyAction) || printableParticipants.length === 0 || participantsSyncState !== 'ready'}
            >
              Print A4 Sheets
            </Button>
          </div>
        </div>

        {busyAction && progressText && (
          <div
            role="status"
            className="flex items-center gap-2.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs font-semibold text-blue-800"
          >
            <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-blue-600" />
            <span>{progressText}</span>
          </div>
        )}

        {missingBibCount > 0 && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <strong>{missingBibCount}</strong> participant(s) have no Chest Number assigned yet and will be skipped from QR ID export.
            </span>
          </div>
        )}

        {/* Controls Grid: Categories + A4 Layout + Filters */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Category Multi-Select */}
          <div className="rounded-xl border border-[#E1E7EF] bg-white p-4 shadow-sm lg:col-span-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="text-xs font-bold text-[#111827]">1. Select Categories</h3>
                <p className="text-[10px] text-[#64748B]">Choose which categories to print ID cards for</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedCategoryIds(
                      allSelected ? [] : enrollmentCategories.map((c) => c.id)
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-[#DCE3EC] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-bold text-[#334155] hover:bg-blue-50 hover:text-blue-700"
                >
                  {allSelected ? <CheckSquare className="h-3.5 w-3.5 text-blue-600" /> : <Square className="h-3.5 w-3.5" />}
                  <span>{allSelected ? 'Clear all' : 'Select all'}</span>
                </button>
              </div>
            </div>

            {enrollmentCategories.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[#DCE3EC] px-3 py-4 text-center text-xs text-[#64748B]">
                No participant enrollment categories found.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {enrollmentCategories.map((cat) => {
                  const checked = selectedCategoryIds.includes(cat.id);
                  const count = categoryCounts.get(cat.id) || 0;
                  return (
                    <label
                      key={cat.id}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-blue-300 bg-blue-50/70 text-blue-950 font-semibold'
                          : 'border-[#DCE3EC] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCategory(cat.id)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="truncate">{cat.name}</span>
                      <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[10px] font-bold tabular-nums text-[#475569] border border-[#E1E7EF]">
                        {count}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* A4 Layout & Filters */}
          <div className="rounded-xl border border-[#E1E7EF] bg-white p-4 shadow-sm lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-[#111827]">2. Cards Per A4 Sheet</h3>
                <p className="text-[10px] text-[#64748B]">{sheetStartMarginNote}</p>
              </div>
              <label className="inline-flex items-center gap-2 rounded-lg border border-[#DCE3EC] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#334155] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showCropMarks}
                  onChange={(e) => setShowCropMarks(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <Scissors className="h-3.5 w-3.5 text-[#64748B]" />
                <span>Cut / Crop Marks</span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {BULK_ID_CARD_LAYOUT_OPTIONS.map((opt) => {
                const active = opt.id === cardsPerPage;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCardsPerPage(opt.id)}
                    className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                      active
                        ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/30'
                        : 'border-[#DCE3EC] bg-white hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-bold ${active ? 'text-blue-900' : 'text-[#111827]'}`}>
                        {opt.label}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono font-bold text-slate-700">
                        {opt.cols}×{opt.rows}
                      </span>
                    </div>
                    <span className="mt-1 block text-[11px] text-[#64748B]">{opt.subtitle}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 pt-1">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                <input
                  type="search"
                  placeholder="Search name or chest no…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#DCE3EC] bg-[#F8FAFC] pl-9 pr-3 text-xs text-[#111827] outline-none focus:border-blue-400 focus:bg-white"
                />
              </div>
              <select
                aria-label="Filter by team"
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
                className="h-9 rounded-lg border border-[#DCE3EC] bg-[#F8FAFC] px-3 text-xs font-semibold text-[#334155]"
              >
                <option value="ALL">All teams / houses</option>
                {teamOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <select
                aria-label="Sort order"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as BulkIdCardSortMode)}
                className="h-9 rounded-lg border border-[#DCE3EC] bg-[#F8FAFC] px-3 text-xs font-semibold text-[#334155]"
              >
                <option value="CHEST_ASC">Sort: Chest No. (Ascending)</option>
                <option value="TEAM_CHEST">Sort: Team, then Chest No.</option>
                <option value="NAME_ASC">Sort: Name (A–Z)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Summary & Sheet 1 Preview */}
        <div className="rounded-xl border border-[#E1E7EF] bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E1E7EF] pb-3 mb-4">
            <div className="flex items-center gap-2">
              <IdCard className="h-4 w-4 text-blue-600" />
              <div>
                <h3 className="text-xs font-bold text-[#111827]">
                  A4 Sheet Preview (Page 1 of {estimatedPages || 1})
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  {printableParticipants.length} ready card(s) across{' '}
                  <strong>{estimatedPages}</strong> A4 {layout.orientation} sheet(s) · Signed QR badges are embedded on Print / PDF export
                </p>
              </div>
            </div>
            <span className="rounded-full border border-[#DCE3EC] bg-[#F8FAFC] px-3 py-1 text-[11px] font-bold text-[#334155]">
              {layout.shortLabel}
            </span>
          </div>

          {previewFirstPage.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#DCE3EC] py-12 text-center text-xs text-[#64748B]">
              Select one or more categories with participants to preview the A4 ID card sheet.
            </div>
          ) : (
            <div className="overflow-x-auto pb-2">
              <div
                className="mx-auto rounded-lg border border-slate-300 bg-slate-100/70 p-4 shadow-inner"
                style={{
                  maxWidth: layout.orientation === 'landscape' ? '920px' : '680px',
                }}
              >
                <div
                  className="grid bg-white p-3 shadow-sm"
                  style={{
                    gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`,
                    gap: '10px',
                  }}
                >
                  {previewFirstPage.map((participant) => {
                    const prepared = preparedPrintItems.find(
                      (item) => item.participant.id === participant.id
                    );
                    const regCount =
                      prepared?.registeredCompetitionsCount ??
                      countParticipantRegisteredCompetitions(registrations, participant.id);
                    return (
                      <div
                        key={participant.id}
                        className={
                          showCropMarks
                            ? 'border border-dashed border-slate-300 p-0.5'
                            : 'border border-transparent'
                        }
                      >
                        <IdCardBadge
                          participant={participant}
                          festivalName={theme.festivalName}
                          institutionName={theme.institutionName}
                          festivalNameFont={theme.festivalNameFont}
                          registeredCompetitionsCount={regCount}
                          qrDataUrl={prepared?.qrDataUrl}
                          photoDataUri={prepared?.photoDataUri}
                          idSuffix={`-prev-${participant.id}`}
                          theme={theme}
                          palette={palette}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Hidden A4 Print-Only Container */}
      <div id="bulk-id-cards-print" className="bulk-id-cards-print" aria-hidden="true">
        {printPages.map((pageItems, pageIndex) => (
          <div
            key={`a4-page-${pageIndex}`}
            className="bulk-id-a4-sheet"
            style={{
              width: `${layout.pageWidthMm}mm`,
              height: `${layout.pageHeightMm}mm`,
              padding: `${layout.marginMm}mm`,
            }}
          >
            <div
              className="bulk-id-a4-grid"
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${layout.cols}, ${layout.cardWidthMm}mm)`,
                gridAutoRows: `${layout.cardHeightMm}mm`,
                gap: `${layout.gapMm}mm`,
                justifyContent: 'center',
                alignContent: 'center',
                width: '100%',
                height: '100%',
              }}
            >
              {pageItems.map((item) => (
                <div
                  key={item.participant.id}
                  className={
                    showCropMarks
                      ? 'bulk-id-card-cell bulk-id-card-cell--crop'
                      : 'bulk-id-card-cell'
                  }
                  style={{
                    width: `${layout.cardWidthMm}mm`,
                    height: `${layout.cardHeightMm}mm`,
                  }}
                >
                  <IdCardBadge
                    participant={item.participant}
                    festivalName={theme.festivalName}
                    institutionName={theme.institutionName}
                    festivalNameFont={theme.festivalNameFont}
                    registeredCompetitionsCount={item.registeredCompetitionsCount}
                    qrDataUrl={item.qrDataUrl}
                    photoDataUri={item.photoDataUri}
                    idSuffix={`-prt-${item.participant.id}`}
                    theme={theme}
                    palette={palette}
                  />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <style
        dangerouslySetInnerHTML={{
          __html: `
            .bulk-id-cards-print { display: none; }
            @page admin-id-cards-sheet {
              size: A4 ${layout.orientation};
              margin: 0;
            }
            @media print {
              body.print-id-cards-mode #bulk-id-cards-print {
                page: admin-id-cards-sheet;
                display: block !important;
                width: 100% !important;
                margin: 0 !important;
                padding: 0 !important;
                background: #FFFFFF !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              .bulk-id-a4-sheet {
                box-sizing: border-box !important;
                page-break-after: always;
                break-after: page;
                overflow: hidden !important;
                background: #FFFFFF !important;
              }
              .bulk-id-a4-sheet:last-child {
                page-break-after: auto;
                break-after: auto;
              }
              .bulk-id-card-cell {
                box-sizing: border-box !important;
                overflow: hidden !important;
              }
              .bulk-id-card-cell--crop {
                outline: 0.4pt dashed #94A3B8;
                outline-offset: 0.5mm;
              }
            }
          `,
        }}
      />
    </>
  );
}
