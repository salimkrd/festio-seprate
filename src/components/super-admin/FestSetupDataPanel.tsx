'use client';

import React, { useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { getSupabaseAccessToken } from '@/lib/supabase/clientAuth';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
} from 'lucide-react';
import type { BulkImportPreviewResult, ImportSheetKey } from '@/services/festivalBulkImportService';
import type { FestivalConsoleRecord } from '@/types/fest';

interface FestSetupDataPanelProps {
  festival: FestivalConsoleRecord;
  allFestivals: FestivalConsoleRecord[];
  currentUser: User | null;
  onDataChanged: (message: string) => Promise<void>;
  onFeedback: (feedback: { type: 'success' | 'error'; text: string } | null) => void;
}

const SHEET_LABELS: Record<ImportSheetKey, string> = {
  categories: 'Categories',
  teams: 'Teams',
  competitions: 'Competitions',
  participants: 'Participants',
};

function PreviewSummaryBox({
  preview,
  confirmLabel,
  committing,
  onConfirm,
  onReset,
}: {
  preview: BulkImportPreviewResult;
  confirmLabel: string;
  committing: boolean;
  onConfirm: () => void;
  onReset: () => void;
}) {
  const totalCreate = (Object.keys(preview.summary) as ImportSheetKey[]).reduce(
    (sum, k) => sum + preview.summary[k].toCreate,
    0
  );

  return (
    <div className="rounded-xl border border-[#C7D2FE] bg-[#F8FAFF] p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-[#0F172A]">Dry-Run Preview Summary</span>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
            preview.canCommit
              ? 'bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]'
              : 'bg-[#FFF1F2] text-[#9F1239] border border-[#FECDD3]'
          }`}
        >
          {preview.canCommit ? 'Ready to Import' : `${preview.errors.length} Error(s)`}
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {(Object.keys(SHEET_LABELS) as ImportSheetKey[]).map((key) => {
          const item = preview.summary[key];
          return (
            <div key={key} className="rounded-lg border border-[#DCE4F7] bg-white p-2.5">
              <p className="font-bold text-[#334155]">{SHEET_LABELS[key]}</p>
              <p className="mt-1 text-[11px] text-[#059669] font-semibold">+{item.toCreate} create</p>
              <p className="text-[11px] text-[#64748B]">{item.skippedDuplicates} skipped</p>
              {item.errors > 0 && (
                <p className="text-[11px] text-[#E11D48] font-semibold">{item.errors} error(s)</p>
              )}
            </div>
          );
        })}
      </div>

      {preview.errors.length > 0 && (
        <div className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3 space-y-1 max-h-40 overflow-y-auto">
          <p className="font-bold text-[#9F1239] flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            Fix these errors before committing:
          </p>
          {preview.errors.slice(0, 25).map((err, i) => (
            <p key={i} className="text-[11px] text-[#881337]">
              • [{err.sheet} row {err.rowNumber}] {err.message}
            </p>
          ))}
          {preview.errors.length > 25 && (
            <p className="text-[11px] text-[#881337] font-semibold">
              ...and {preview.errors.length - 25} more error(s).
            </p>
          )}
        </div>
      )}

      {preview.warnings.length > 0 && (
        <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-2.5 space-y-0.5 max-h-28 overflow-y-auto">
          <p className="font-semibold text-[#92400E]">
            Skipped Duplicates ({preview.warnings.length}):
          </p>
          {preview.warnings.slice(0, 8).map((w, i) => (
            <p key={i} className="text-[11px] text-[#78350F]">
              • [{w.sheet} row {w.rowNumber}] {w.message}
            </p>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          disabled={!preview.canCommit || totalCreate === 0 || committing}
          onClick={onConfirm}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white cursor-pointer"
        >
          {committing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
          <span>{committing ? 'Importing...' : `${confirmLabel} (${totalCreate} items)`}</span>
        </button>
        <button
          type="button"
          disabled={committing}
          onClick={onReset}
          className="rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-semibold text-[#475569] cursor-pointer"
        >
          Clear
        </button>
      </div>
    </div>
  );
}

export function FestSetupDataPanel({
  festival,
  allFestivals,
  currentUser,
  onDataChanged,
  onFeedback,
}: FestSetupDataPanelProps) {
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [downloadingExport, setDownloadingExport] = useState(false);

  // Excel Bulk Import state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewingImport, setPreviewingImport] = useState(false);
  const [committingImport, setCommittingImport] = useState(false);
  const [importPreview, setImportPreview] = useState<BulkImportPreviewResult | null>(null);

  const downloadAuthenticatedExcel = async (url: string, fallbackName: string, setBusy: (b: boolean) => void) => {
    if (!currentUser) return;
    onFeedback(null);
    setBusy(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Download failed.');
      }
      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] || fallbackName;
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
    } catch (err) {
      onFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Excel download failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const submitWorkbookRequest = async (mode: 'preview' | 'commit') => {
    if (!selectedFile) throw new Error('Select an .xlsx file first.');
    const token = await getSupabaseAccessToken();
    if (!token) throw new Error('Authentication required.');
    const formData = new FormData();
    formData.append('file', selectedFile);
    formData.append('mode', mode);

    let res: Response;
    try {
      res = await fetch(`/api/super-admin/festivals/${encodeURIComponent(festival.id)}/import`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
        cache: 'no-store',
      });
    } catch (networkErr) {
      const msg = networkErr instanceof Error ? networkErr.message : '';
      if (/failed to fetch|networkerror|load failed/i.test(msg)) {
        throw new Error(
          'Could not connect to the server while uploading the Excel file. Check that the server is running and try again.'
        );
      }
      throw networkErr;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `${mode === 'commit' ? 'Import' : 'Preview'} failed.`);
    return data;
  };

  const handlePreviewExcel = async () => {
    if (!currentUser || !selectedFile || previewingImport) return;
    onFeedback(null);
    setPreviewingImport(true);
    try {
      const data = await submitWorkbookRequest('preview');
      setImportPreview(data as BulkImportPreviewResult);
    } catch (err) {
      onFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not validate Excel file.',
      });
    } finally {
      setPreviewingImport(false);
    }
  };

  const handleCommitExcel = async () => {
    if (!currentUser || !selectedFile || committingImport) return;
    onFeedback(null);
    setCommittingImport(true);
    try {
      const data = await submitWorkbookRequest('commit');
      const c = data.createdCounts || {};
      const ranges = Array.isArray(data.assignedChestRanges) ? data.assignedChestRanges : [];
      const chestInfo = ranges.length > 0
        ? ` (Chest Nos: ${ranges.map((r: { categoryName: string; from: string; to: string }) => `${r.categoryName} ${r.from}–${r.to}`).join(', ')})`
        : '';
      setImportPreview(null);
      setSelectedFile(null);
      await onDataChanged(
        `Imported ${c.categories || 0} categories, ${c.teams || 0} teams, ${c.competitions || 0} competitions, ${c.participants || 0} participants${chestInfo}.`
      );
    } catch (err) {
      onFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Excel import failed.',
      });
    } finally {
      setCommittingImport(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Export & Template */}
      <div className="rounded-2xl border border-[#DCE4F7] bg-white p-5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[#4F46E5]" />
              <span>Export Setup &amp; Import Template (.xlsx)</span>
            </h3>
            <p className="mt-1 text-xs text-[#475569]">
              Download this festival&apos;s Categories, Teams, Competitions &amp; Participants as a clean Excel
              workbook (without marks, results, or manager credentials) to edit or reuse in another fest.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={downloadingExport}
            onClick={() =>
              downloadAuthenticatedExcel(
                `/api/super-admin/festivals/${encodeURIComponent(festival.id)}/export-setup`,
                `festio-setup-${festival.slug}.xlsx`,
                setDownloadingExport
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] hover:bg-[#D1FAE5] disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-[#065F46] cursor-pointer"
          >
            {downloadingExport ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            <span>Export This Fest Setup (.xlsx)</span>
          </button>
          <button
            type="button"
            disabled={downloadingTemplate}
            onClick={() =>
              downloadAuthenticatedExcel(
                `/api/super-admin/festivals/${encodeURIComponent(festival.id)}/import`,
                'festio-setup-import-template.xlsx',
                setDownloadingTemplate
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] hover:bg-[#E0E7FF] disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-[#3730A3] cursor-pointer"
          >
            {downloadingTemplate ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5" />}
            <span>Download Blank Sample Template (.xlsx)</span>
          </button>
        </div>
      </div>

      {/* 2. Bulk Excel Import */}
      <div className="rounded-2xl border border-[#DCE4F7] bg-white p-5 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
            <Upload className="h-4 w-4 text-[#0D9488]" />
            <span>Bulk Import Setup from Excel (.xlsx)</span>
          </h3>
          <p className="mt-1 text-xs text-[#475569]">
            Upload a single workbook with sheets <strong>Categories</strong>, <strong>Teams</strong>,{' '}
            <strong>Competitions</strong>, and <strong>Participants</strong>. Existing duplicates are skipped
            automatically; teams are created in Awaiting Manager status; category-wise Chest Numbers (#1001+, #2001+, #3001+...) are assigned.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={async (e) => {
              const raw = e.target.files?.[0] || null;
              setImportPreview(null);
              onFeedback(null);
              if (!raw) {
                setSelectedFile(null);
                return;
              }
              try {
                // Buffer the file bytes in memory so cloud-sync tools (e.g. OneDrive) changing
                // file timestamps between Preview and Confirm & Import never trigger ERR_UPLOAD_FILE_CHANGED.
                const bytes = await raw.arrayBuffer();
                setSelectedFile(
                  new File([bytes], raw.name, {
                    type: raw.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                  })
                );
              } catch {
                setSelectedFile(raw);
              }
            }}
            className="block w-full sm:w-auto flex-1 text-xs text-[#475569] file:mr-3 file:rounded-xl file:border file:border-[#C7D2FE] file:bg-[#EEF2FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#4338CA]"
          />
          <button
            type="button"
            disabled={!selectedFile || previewingImport}
            onClick={handlePreviewExcel}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            {previewingImport && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{previewingImport ? 'Validating...' : 'Preview Import'}</span>
          </button>
        </div>

        {importPreview && (
          <PreviewSummaryBox
            preview={importPreview}
            confirmLabel="Confirm & Import"
            committing={committingImport}
            onConfirm={handleCommitExcel}
            onReset={() => setImportPreview(null)}
          />
        )}
      </div>
    </div>
  );
}
