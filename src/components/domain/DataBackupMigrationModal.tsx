'use client';

import React, { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import {
  BackupMigrationService,
  DryRunMigrationReport,
} from '@/services/backupMigrationService';
import { useFest } from '@/context/FestContext';
import { getSupabaseAccessToken } from '@/lib/supabase/clientAuth';
import {
  Download,
  Database,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ShieldCheck,
  FileJson,
  Upload,
} from 'lucide-react';

interface DataBackupMigrationModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DataBackupMigrationModal: React.FC<DataBackupMigrationModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { festivalSlug, festivalId, scopedHeaders } = useFest();

  const [cloudExporting, setCloudExporting] = useState(false);
  const [cloudRestoring, setCloudRestoring] = useState(false);
  const [restoreConfirmId, setRestoreConfirmId] = useState('');
  const [restoreFilePayload, setRestoreFilePayload] = useState<unknown | null>(null);
  const [restoreFileName, setRestoreFileName] = useState('');

  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [report, setReport] = useState<DryRunMigrationReport | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [migrationSuccess, setMigrationSuccess] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleDownloadCloudBackup = async () => {
    if (cloudExporting) return;
    const token = await getSupabaseAccessToken();
    if (!token) {
      setError('Sign in as Festival Admin to export cloud backups.');
      return;
    }
    setCloudExporting(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/backup', {
        headers: scopedHeaders({ Authorization: `Bearer ${token}` }),
        cache: 'no-store',
      });
      const pkg = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(pkg.error || 'Could not export festival backup.');

      const jsonStr = JSON.stringify(pkg, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `festival-backup-${festivalSlug || festivalId}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      const totalDocs = Object.values(pkg.counts || {}).reduce((acc: number, v) => acc + Number(v || 0), 0);
      setDownloadNotice(`Exported isolated festival cloud backup (${totalDocs} documents).`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to export cloud backup.');
    } finally {
      setCloudExporting(false);
    }
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setMigrationSuccess(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      setRestoreFilePayload(parsed);
      setRestoreFileName(file.name);
    } catch {
      setError('Invalid JSON backup file.');
      setRestoreFilePayload(null);
      setRestoreFileName('');
    }
  };

  const handleExecuteCloudRestore = async () => {
    if (!restoreFilePayload || cloudRestoring) return;
    const token = await getSupabaseAccessToken();
    if (!token) {
      setError('Sign in as Festival Admin to restore backups.');
      return;
    }
    setCloudRestoring(true);
    setError(null);
    setMigrationSuccess(null);
    try {
      const res = await fetch('/api/admin/backup', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify({
          action: 'RESTORE',
          confirmFestivalId: restoreConfirmId.trim(),
          backup: restoreFilePayload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Restore failed.');

      const total = Object.values(data.restoredCounts || {}).reduce((acc: number, v) => acc + Number(v || 0), 0);
      setMigrationSuccess(`Restored ${total} records strictly into festival "${festivalId}".`);
      setRestoreFilePayload(null);
      setRestoreFileName('');
      setRestoreConfirmId('');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Cloud restore failed.');
    } finally {
      setCloudRestoring(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Festival Cloud Backup & Restore"
      maxWidth="lg"
    >
      <div className="space-y-5">
        {downloadNotice && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{downloadNotice}</span>
          </div>
        )}

        {migrationSuccess && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{migrationSuccess}</span>
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Scoped Firestore Export */}
        <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-2xl space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Database className="w-4 h-4 text-blue-600" />
                <span>Scoped Festival Cloud Backup ({festivalSlug || festivalId})</span>
              </h4>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Exports all isolated categories, teams, participants, results, points ledger, scoring profiles, and theme settings for this festival only.
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              isLoading={cloudExporting}
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={handleDownloadCloudBackup}
            >
              Export Cloud JSON
            </Button>
          </div>

          <div className="border-t border-blue-200/70 pt-3 space-y-2.5">
            <p className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5 text-blue-600" />
              <span>Restore from Scoped JSON Backup</span>
            </p>
            <input
              type="file"
              accept="application/json,.json"
              onChange={handleSelectRestoreFile}
              className="block w-full text-xs text-slate-700 bg-white border border-slate-300 rounded-lg p-2"
            />
            {restoreFilePayload !== null && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  value={restoreConfirmId}
                  onChange={e => setRestoreConfirmId(e.target.value)}
                  placeholder={`Type "${festivalId}" to confirm`}
                  className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono flex-1 min-w-[200px]"
                />
                <Button
                  variant="outline"
                  size="sm"
                  isLoading={cloudRestoring}
                  disabled={restoreConfirmId.trim() !== festivalId}
                  onClick={handleExecuteCloudRestore}
                >
                  Restore ({restoreFileName})
                </Button>
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
};
