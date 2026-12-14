'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { User } from '@supabase/supabase-js';
import { getSupabaseAccessToken } from '@/lib/supabase/clientAuth';
import { SINGLE_FEST_PORTAL_URLS } from '@/lib/festival/scope';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  Palette,
  Power,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { FestSetupDataPanel } from '@/components/super-admin/FestSetupDataPanel';
import { FestErpConnectorPanel } from '@/components/super-admin/FestErpConnectorPanel';
import type {
  FestivalConsoleRecord,
  FestivalLocale,
  FestivalStaffMemberSummary,
} from '@/types/fest';

type DrawerTab = 'overview' | 'setup' | 'erp' | 'details' | 'admin' | 'lifecycle';

interface ManageFestDrawerProps {
  festival: FestivalConsoleRecord | null;
  allFestivals?: FestivalConsoleRecord[];
  currentUser: User | null;
  onClose: () => void;
  onUpdated: (message?: string) => Promise<void>;
  onDeleted: (message: string) => Promise<void>;
  onDownloadBackup: (festival: FestivalConsoleRecord) => Promise<void>;
}

interface ParsedBackupPreview {
  schemaVersion?: number;
  festivalId?: string;
  festivalSlug?: string;
  exportedAt?: string;
  counts?: Record<string, number>;
  raw: unknown;
}

export function ManageFestDrawer({
  festival,
  allFestivals = [],
  currentUser,
  onClose,
  onUpdated,
  onDeleted,
  onDownloadBackup,
}: ManageFestDrawerProps) {
  const [activeTab, setActiveTab] = useState<DrawerTab>('overview');
  const [detailLoading, setDetailLoading] = useState(Boolean(festival && currentUser));
  const [detailFest, setDetailFest] = useState<FestivalConsoleRecord | null>(festival);
  const [staffList, setStaffList] = useState<FestivalStaffMemberSummary[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Tab 2: Edit Festival Details
  const [editName, setEditName] = useState(festival?.name || '');
  const [editYear, setEditYear] = useState(festival?.year || '');
  const [editInstitution, setEditInstitution] = useState(
    festival?.profile?.institutionName || festival?.name || ''
  );
  const [editTimezone, setEditTimezone] = useState(festival?.profile?.timezone || 'Asia/Kolkata');
  const [editDefaultLocale, setEditDefaultLocale] = useState<FestivalLocale>(
    festival?.profile?.defaultLocale || 'en'
  );
  const [editEnabledLocales, setEditEnabledLocales] = useState<FestivalLocale[]>(
    festival?.profile?.enabledLocales?.length ? festival.profile.enabledLocales : ['en', 'ml', 'ar']
  );
  const [savingDetails, setSavingDetails] = useState(false);

  // Tab 3: Admin Control
  const [adminActionBusy, setAdminActionBusy] = useState(false);
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  // Tab 4: Restore & 2-Step Delete
  const [statusBusy, setStatusBusy] = useState(false);
  const [backupPreview, setBackupPreview] = useState<ParsedBackupPreview | null>(null);
  const [restoreConfirmId, setRestoreConfirmId] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [deleteStep, setDeleteStep] = useState<0 | 1 | 2>(0);
  const [deleteConfirmSlug, setDeleteConfirmSlug] = useState('');
  const [deleting, setDeleting] = useState(false);

  const activeFest = detailFest || festival;

  useEffect(() => {
    if (!festival || !currentUser) return;
    let mounted = true;
    getSupabaseAccessToken()
      .then((token) =>
        fetch(`/api/super-admin/festivals/${encodeURIComponent(festival.id)}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        })
      )
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not load festival details.');
        if (!mounted) return;
        if (data.festival) {
          setDetailFest(data.festival);
          setEditName(data.festival.name || '');
          setEditYear(data.festival.year || '');
          setEditInstitution(data.festival.profile?.institutionName || data.festival.name || '');
          setEditTimezone(data.festival.profile?.timezone || 'Asia/Kolkata');
          setEditDefaultLocale(data.festival.profile?.defaultLocale || 'en');
          setEditEnabledLocales(
            data.festival.profile?.enabledLocales?.length
              ? data.festival.profile.enabledLocales
              : ['en', 'ml', 'ar']
          );
        }
        setStaffList(Array.isArray(data.staff) ? data.staff : []);
      })
      .catch((err) => {
        if (mounted) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Failed to load festival details.',
          });
        }
      })
      .finally(() => {
        if (mounted) setDetailLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [festival, currentUser]);

  const portalLinks = useMemo(() => {
    if (!activeFest) return [];
    const urls = SINGLE_FEST_PORTAL_URLS;
    return [
      { key: 'public', label: 'Public Website', href: urls.publicHome },
      { key: 'admin', label: 'Festival Admin', href: urls.adminDashboard },
      { key: 'theme', label: 'Theme Builder', href: `/super-admin/festivals/${encodeURIComponent(activeFest.id)}/theme-builder` },
      { key: 'login', label: 'Unified Login', href: '/login' },
      { key: 'team', label: 'Team Portal', href: urls.teamPortal },
      { key: 'greenroom', label: 'Green Room', href: urls.greenRoomPortal },
      { key: 'judge', label: 'Judge Login', href: urls.judgeLogin },
      { key: 'participant', label: 'Participant Portal', href: urls.participantLogin },
    ];
  }, [activeFest]);

  if (!activeFest) return null;

  const isPrimaryRoot = Boolean(activeFest.isLegacyRoot || activeFest.id === 'default');
  const adminDisabled = Boolean(activeFest.adminInfo?.disabled);
  const hasAdmin = Boolean(activeFest.adminInfo?.email);

  const reloadDetail = async () => {
    if (!currentUser) return;
    const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
    const res = await fetch(`/api/super-admin/festivals/${encodeURIComponent(activeFest.id)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.festival) {
      setDetailFest(data.festival);
      setStaffList(Array.isArray(data.staff) ? data.staff : []);
    }
  };

  const handleCopy = (key: string, path: string) => {
    const fullUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${path}` : path;
    navigator.clipboard?.writeText(fullUrl).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || savingDetails) return;
    setFeedback(null);
    setSavingDetails(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch(`/api/super-admin/festivals/${encodeURIComponent(activeFest.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: editName,
          year: editYear,
          institutionName: editInstitution,
          timezone: editTimezone,
          defaultLocale: editDefaultLocale,
          enabledLocales: editEnabledLocales,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not update festival details.');
      await reloadDetail();
      await onUpdated(`Updated settings for "${editName}".`);
      setFeedback({ type: 'success', text: 'Festival details updated successfully.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update festival details.',
      });
    } finally {
      setSavingDetails(false);
    }
  };

  const handleToggleLocale = (loc: FestivalLocale) => {
    setEditEnabledLocales((prev) => {
      if (prev.includes(loc)) {
        if (prev.length === 1 || loc === editDefaultLocale) return prev;
        return prev.filter((item) => item !== loc);
      }
      return [...prev, loc];
    });
  };

  const handleToggleAdminStatus = async () => {
    if (!currentUser || adminActionBusy) return;
    setFeedback(null);
    setAdminActionBusy(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch(
        `/api/super-admin/festivals/${encodeURIComponent(activeFest.id)}/admin`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            action: 'TOGGLE_STATUS',
            disabled: !adminDisabled,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not update admin access.');
      await reloadDetail();
      await onUpdated(
        !adminDisabled
          ? `Suspended Festival Admin for "${activeFest.name}".`
          : `Re-enabled Festival Admin for "${activeFest.name}".`
      );
      setFeedback({
        type: 'success',
        text: !adminDisabled
          ? 'Festival Admin login has been suspended.'
          : 'Festival Admin login has been re-enabled.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Admin status change failed.',
      });
    } finally {
      setAdminActionBusy(false);
    }
  };

  const handleResetAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || adminActionBusy) return;
    setFeedback(null);
    setAdminActionBusy(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch(
        `/api/super-admin/festivals/${encodeURIComponent(activeFest.id)}/admin`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            action: 'RESET_PASSWORD',
            password: resetPasswordVal,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not reset admin password.');
      setResetPasswordVal('');
      setFeedback({
        type: 'success',
        text: `Password updated for ${data.adminEmail || 'Festival Admin'}. Active sessions were revoked.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Password reset failed.',
      });
    } finally {
      setAdminActionBusy(false);
    }
  };

  const handleAssignOrReplaceAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || adminActionBusy) return;
    setFeedback(null);
    setAdminActionBusy(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch(
        `/api/super-admin/festivals/${encodeURIComponent(activeFest.id)}/admin`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            action: 'CREATE_OR_REPLACE',
            email: newAdminEmail,
            password: newAdminPassword,
            displayName: newAdminName || `${activeFest.name} Admin`,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not assign Festival Admin.');
      setNewAdminName('');
      setNewAdminEmail('');
      setNewAdminPassword('');
      await reloadDetail();
      await onUpdated(`Assigned new Festival Admin (${data.adminEmail}) for "${activeFest.name}".`);
      setFeedback({
        type: 'success',
        text: `Assigned Festival Admin: ${data.adminEmail}`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Admin assignment failed.',
      });
    } finally {
      setAdminActionBusy(false);
    }
  };

  const handleStatusChangeInsideDrawer = async (
    nextStatus: 'ACTIVE' | 'DRAFT' | 'ARCHIVED'
  ) => {
    if (!currentUser || statusBusy || isPrimaryRoot) return;
    setFeedback(null);
    setStatusBusy(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch(`/api/super-admin/festivals/${encodeURIComponent(activeFest.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not update festival status.');
      await reloadDetail();
      await onUpdated(`Changed "${activeFest.name}" status to ${nextStatus}.`);
      setFeedback({ type: 'success', text: `Festival status changed to ${nextStatus}.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Status update failed.',
      });
    } finally {
      setStatusBusy(false);
    }
  };

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setFeedback(null);
    if (!file) {
      setBackupPreview(null);
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ParsedBackupPreview & { collections?: unknown };
      if (!parsed || typeof parsed !== 'object' || !parsed.collections) {
        throw new Error('Selected file is not a valid FESTIO festival backup JSON.');
      }
      setBackupPreview({
        schemaVersion: parsed.schemaVersion,
        festivalId: parsed.festivalId,
        festivalSlug: parsed.festivalSlug,
        exportedAt: parsed.exportedAt,
        counts: parsed.counts,
        raw: parsed,
      });
    } catch (err) {
      setBackupPreview(null);
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not parse backup JSON file.',
      });
    }
  };

  const handleRestoreBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !backupPreview || restoring) return;
    setFeedback(null);
    setRestoring(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch('/api/super-admin/restore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          festivalId: activeFest.id,
          confirmFestivalId: restoreConfirmId.trim(),
          backup: backupPreview.raw,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Backup restore failed.');
      setBackupPreview(null);
      setRestoreConfirmId('');
      await reloadDetail();
      await onUpdated(`Restored backup into "${activeFest.name}".`);
      setFeedback({ type: 'success', text: 'Festival backup restored successfully.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Backup restore failed.',
      });
    } finally {
      setRestoring(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!currentUser || deleting || isPrimaryRoot || activeFest.status === 'ACTIVE') return;
    setFeedback(null);
    setDeleting(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch(`/api/super-admin/festivals/${encodeURIComponent(activeFest.id)}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ confirmSlug: deleteConfirmSlug.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not delete festival.');
      await onDeleted(`Deleted festival "${activeFest.name}" (/${activeFest.slug}).`);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete festival.',
      });
      setDeleting(false);
    }
  };

  const stats = activeFest.stats;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/40 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Manage ${activeFest.name}`}
    >
      <div className="relative flex h-full w-full max-w-2xl flex-col border-l border-[#C7D2FE] bg-[#F8FAFF] text-[#0F172A] shadow-2xl">
        <div
          className="h-1.5 w-full bg-gradient-to-r from-[#4F46E5] via-[#14B8A6] to-[#F59E0B]"
          aria-hidden="true"
        />

        {/* Drawer Header */}
        <header className="border-b border-[#DCE4F7] bg-white/90 px-5 sm:px-6 py-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-[#0F172A] truncate">{activeFest.name}</h2>
              {isPrimaryRoot && (
                <span className="rounded-full bg-[#E0E7FF] border border-[#C7D2FE] px-2.5 py-0.5 text-[10px] font-bold text-[#3730A3]">
                  Primary Festival
                </span>
              )}
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                  activeFest.status === 'ACTIVE'
                    ? 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]'
                    : activeFest.status === 'DRAFT'
                      ? 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]'
                      : 'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]'
                }`}
              >
                {activeFest.status}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#475569]">
              ID: <code className="font-mono text-[#4338CA]">{activeFest.id}</code> · Slug:{' '}
              <code className="font-mono text-[#0F766E]">
                {isPrimaryRoot ? '/public' : `/${activeFest.slug}`}
              </code>{' '}
              · Year: {activeFest.year}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Manage Fest drawer"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#C7D2FE] bg-white text-[#475569] hover:bg-[#E0E7FF] hover:text-[#0F172A] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Tab Bar */}
        <nav className="border-b border-[#DCE4F7] bg-[#EEF2FF]/70 px-5 sm:px-6 flex items-center gap-1.5 overflow-x-auto">
          {(
            [
              { id: 'overview', label: 'Overview & Links' },
              { id: 'setup', label: 'Import / Export' },
              { id: 'erp', label: 'ERP Sync' },
              { id: 'details', label: 'Details & Config' },
              { id: 'admin', label: 'Admin & Staff' },
              { id: 'lifecycle', label: 'Lifecycle & Backup' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setFeedback(null);
              }}
              className={`px-3.5 py-3 text-xs font-bold whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                activeTab === tab.id
                  ? 'border-[#4F46E5] text-[#4F46E5]'
                  : 'border-transparent text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
          {detailLoading && <Loader2 className="ml-auto h-4 w-4 animate-spin text-[#4F46E5]" />}
        </nav>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {feedback && (
            <div
              className={`flex items-start gap-2.5 rounded-2xl border p-3.5 text-xs ${
                feedback.type === 'success'
                  ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                  : 'border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239]'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#0D9488]" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#F43F5E]" />
              )}
              <span className="font-medium">{feedback.text}</span>
            </div>
          )}

          {/* TAB 1: OVERVIEW & PORTAL DIRECTORY */}
          {activeTab === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Teams', value: stats?.teams ?? 0, tone: 'bg-[#F5F7FF] border-[#C7D2FE] text-[#3730A3]' },
                  { label: 'Participants', value: stats?.participants ?? 0, tone: 'bg-[#ECFDF8] border-[#A7F3D0] text-[#065F46]' },
                  { label: 'Competitions', value: stats?.competitions ?? 0, tone: 'bg-[#F5F3FF] border-[#DDD6FE] text-[#5B21B6]' },
                  { label: 'Published', value: `${stats?.publishedResults ?? 0}/${stats?.results ?? 0}`, tone: 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]' },
                  { label: 'Categories', value: stats?.categories ?? 0, tone: 'bg-white border-[#DCE4F7] text-[#1E293B]' },
                  { label: 'Registrations', value: stats?.registrations ?? 0, tone: 'bg-white border-[#DCE4F7] text-[#1E293B]' },
                  { label: 'Judges', value: stats?.judges ?? 0, tone: 'bg-white border-[#DCE4F7] text-[#1E293B]' },
                  { label: 'Staff / TMs', value: activeFest.adminInfo?.staffCount ?? 0, tone: 'bg-white border-[#DCE4F7] text-[#1E293B]' },
                ].map((item) => (
                  <div key={item.label} className={`rounded-2xl border p-3.5 ${item.tone}`}>
                    <p className="text-[11px] font-bold uppercase tracking-wider opacity-80">{item.label}</p>
                    <p className="mt-1 text-xl font-bold tabular-nums">{item.value}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-[#DCE4F7] bg-white p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#0F172A]">Configuration Snapshot</span>
                  <span className="rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#4338CA]">
                    {activeFest.profile?.scoringProfileName || 'Sahithyolsav Standard'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[#475569]">
                  <p>
                    Institution:{' '}
                    <strong className="text-[#0F172A]">
                      {activeFest.profile?.institutionName || activeFest.name}
                    </strong>
                  </p>
                  <p>
                    Timezone:{' '}
                    <strong className="text-[#0F172A]">
                      {activeFest.profile?.timezone || 'Asia/Kolkata'}
                    </strong>
                  </p>
                  <p>
                    Default Language:{' '}
                    <strong className="text-[#0F172A] uppercase">
                      {activeFest.profile?.defaultLocale || 'en'}
                    </strong>
                  </p>
                  <p>
                    Languages:{' '}
                    <strong className="text-[#0F172A] uppercase">
                      {(activeFest.profile?.enabledLocales || ['en', 'ml', 'ar']).join(', ')}
                    </strong>
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-[#DCE4F7] bg-white p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#3730A3]">
                    Festival Portal Links
                  </h3>
                  <button
                    type="button"
                    onClick={() => reloadDetail()}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#4F46E5] hover:text-[#3730A3] cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {portalLinks.map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#DCE4F7] bg-[#F8FAFF] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#0F172A]">{item.label}</p>
                        <p className="truncate font-mono text-[11px] text-[#475569]">{item.href}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopy(item.key, item.href)}
                          title={`Copy ${item.label} URL`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#C7D2FE] bg-white text-[#475569] hover:text-[#4F46E5] cursor-pointer"
                        >
                          {copiedKey === item.key ? (
                            <Check className="h-3.5 w-3.5 text-[#0D9488]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <Link
                          href={item.href}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#C7D2FE] bg-white text-[#4F46E5] hover:bg-[#E0E7FF]"
                          title={`Open ${item.label}`}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: DETAILS & CONFIGURATION */}
          {activeTab === 'details' && (
            <form
              onSubmit={handleSaveDetails}
              className="rounded-2xl border border-[#C7D2FE] bg-white p-5 space-y-4 shadow-xs"
            >
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">Festival Identity &amp; Locale Settings</h3>
                <p className="text-xs text-[#475569]">
                  Updates festival registry metadata and synced public branding profile without altering marks or results.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1.5">Festival Name</label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1.5">Year</label>
                  <input
                    type="text"
                    required
                    pattern="\d{4}"
                    value={editYear}
                    onChange={(e) => setEditYear(e.target.value)}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1.5">Institution / Client Name</label>
                  <input
                    type="text"
                    value={editInstitution}
                    onChange={(e) => setEditInstitution(e.target.value)}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1.5">Timezone</label>
                  <input
                    type="text"
                    value={editTimezone}
                    onChange={(e) => setEditTimezone(e.target.value)}
                    placeholder="Asia/Kolkata"
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1.5">Default Language</label>
                  <select
                    value={editDefaultLocale}
                    onChange={(e) => {
                      const next = e.target.value as FestivalLocale;
                      setEditDefaultLocale(next);
                      setEditEnabledLocales((prev) => (prev.includes(next) ? prev : [next, ...prev]));
                    }}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
                  >
                    <option value="en">English (en)</option>
                    <option value="ml">Malayalam (ml)</option>
                    <option value="ar">Arabic (ar)</option>
                  </select>
                </div>
              </div>

              <div>
                <span className="block text-xs font-semibold text-[#1E293B] mb-2">Enabled Public Languages</span>
                <div className="flex flex-wrap gap-2">
                  {(['en', 'ml', 'ar'] as const).map((loc) => {
                    const active = editEnabledLocales.includes(loc);
                    return (
                      <button
                        key={loc}
                        type="button"
                        onClick={() => handleToggleLocale(loc)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold uppercase cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#EEF2FF] border-[#4F46E5] text-[#3730A3]'
                            : 'bg-white border-[#CBD5E1] text-[#64748B]'
                        }`}
                      >
                        {loc}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#DCE4F7]">
                <Link
                  href={`/super-admin/festivals/${encodeURIComponent(activeFest.id)}/theme-builder`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#FCD34D] bg-[#FFFBEB] hover:bg-[#FEF3C7] px-3.5 py-2 text-xs font-semibold text-[#B45309]"
                >
                  <Palette className="h-3.5 w-3.5" />
                  <span>Open Theme Builder</span>
                </Link>
                <button
                  type="submit"
                  disabled={savingDetails}
                  className="inline-flex items-center gap-2 h-10 rounded-xl bg-gradient-to-r from-[#4F46E5] to-[#2563EB] hover:from-[#4338CA] hover:to-[#1D4ED8] disabled:opacity-60 px-5 text-xs font-semibold text-white cursor-pointer"
                >
                  {savingDetails && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{savingDetails ? 'Saving...' : 'Save Changes'}</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: ADMIN & STAFF CONTROL */}
          {activeTab === 'admin' && (
            <div className="space-y-5">
              {/* Current Admin Card */}
              <div className="rounded-2xl border border-[#C7D2FE] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A]">Festival Admin Account</h3>
                    {hasAdmin ? (
                      <div className="mt-1 space-y-0.5 text-xs text-[#475569]">
                        <p className="font-semibold text-[#0F172A]">{activeFest.adminInfo?.email}</p>
                        {activeFest.adminInfo?.displayName && <p>{activeFest.adminInfo.displayName}</p>}
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-[#B45309] font-medium">
                        No Festival Admin is currently assigned to this festival.
                      </p>
                    )}
                  </div>

                  {hasAdmin && (
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                          adminDisabled
                            ? 'bg-[#FFF1F2] text-[#9F1239] border-[#FECDD3]'
                            : 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]'
                        }`}
                      >
                        {adminDisabled ? 'SUSPENDED' : 'ACTIVE'}
                      </span>
                      <button
                        type="button"
                        disabled={adminActionBusy}
                        onClick={handleToggleAdminStatus}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors disabled:opacity-60 ${
                          adminDisabled
                            ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46] hover:bg-[#D1FAE5]'
                            : 'border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239] hover:bg-[#FFE4E6]'
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" />
                        <span>{adminDisabled ? 'Re-enable Admin' : 'Suspend Admin'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {hasAdmin && (
                  <form
                    onSubmit={handleResetAdminPassword}
                    className="pt-3 border-t border-[#DCE4F7] flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
                  >
                    <div className="flex-1">
                      <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                        Reset Festival Admin Password
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={resetPasswordVal}
                        onChange={(e) => setResetPasswordVal(e.target.value)}
                        placeholder="New password (min 8 chars)"
                        className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={adminActionBusy}
                      className="inline-flex items-center justify-center gap-1.5 h-10 rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] hover:bg-[#E0E7FF] px-4 text-xs font-semibold text-[#3730A3] cursor-pointer disabled:opacity-60"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>Update Password</span>
                    </button>
                  </form>
                )}
              </div>

              {/* Assign or Replace Admin */}
              <form
                onSubmit={handleAssignOrReplaceAdmin}
                className="rounded-2xl border border-[#DCE4F7] bg-white p-5 space-y-3"
              >
                <div className="flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-[#4F46E5]" />
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    {hasAdmin ? 'Replace Festival Admin Login' : 'Assign New Festival Admin'}
                  </h3>
                </div>
                <p className="text-xs text-[#475569]">
                  {hasAdmin
                    ? 'Creates a new Festival Admin account for this fest and disables the previous Admin login.'
                    : 'Provisions a dedicated Festival Admin account scoped to this festival.'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={newAdminName}
                    onChange={(e) => setNewAdminName(e.target.value)}
                    placeholder="Admin Name"
                    className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
                  />
                  <input
                    type="email"
                    required
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    placeholder="admin@festival.com"
                    className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newAdminPassword}
                    onChange={(e) => setNewAdminPassword(e.target.value)}
                    placeholder="Password (min 8 chars)"
                    className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={adminActionBusy}
                    className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-gradient-to-r from-[#4F46E5] to-[#2563EB] hover:from-[#4338CA] hover:to-[#1D4ED8] px-4 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                  >
                    {adminActionBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{hasAdmin ? 'Replace Admin Account' : 'Create Admin Account'}</span>
                  </button>
                </div>
              </form>

              {/* Staff Roster */}
              <div className="rounded-2xl border border-[#DCE4F7] bg-white p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#3730A3]">
                    Festival Staff &amp; Team Managers ({staffList.length})
                  </h3>
                </div>
                {staffList.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No staff accounts found for this festival yet.</p>
                ) : (
                  <div className="divide-y divide-[#EEF2FF]">
                    {staffList.map((member) => (
                      <div key={member.uid} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#0F172A] truncate">{member.email}</p>
                          <p className="text-[#64748B] truncate">
                            {member.displayName || member.role}
                            {member.teamName ? ` · Team: ${member.teamName}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="rounded-full bg-[#EEF2FF] px-2 py-0.5 text-[10px] font-bold text-[#3730A3]">
                            {member.role}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              member.disabled
                                ? 'bg-[#FFF1F2] text-[#9F1239]'
                                : 'bg-[#ECFDF5] text-[#065F46]'
                            }`}
                          >
                            {member.disabled ? 'DISABLED' : member.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: LIFECYCLE, BACKUP, RESTORE & 2-STEP DELETE */}
          {activeTab === 'lifecycle' && (
            <div className="space-y-5">
              {/* Status Control */}
              <div className="rounded-2xl border border-[#C7D2FE] bg-white p-5 space-y-3">
                <h3 className="text-sm font-bold text-[#0F172A]">Festival Lifecycle Status</h3>
                <p className="text-xs text-[#475569] leading-relaxed">
                  <strong>ACTIVE:</strong> Public site &amp; all portals live.{' '}
                  <strong>DRAFT:</strong> Public site shows a Coming Soon page while admins prepare.{' '}
                  <strong>ARCHIVED:</strong> Public site stays read-only and staff logins are locked.
                </p>
                {isPrimaryRoot ? (
                  <p className="rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] px-3.5 py-2.5 text-xs font-semibold text-[#3730A3]">
                    Primary Root Festival always remains ACTIVE to preserve canonical production routes.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {(['ACTIVE', 'DRAFT', 'ARCHIVED'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={statusBusy || activeFest.status === st}
                        onClick={() => handleStatusChangeInsideDrawer(st)}
                        className={`rounded-xl border px-4 py-2 text-xs font-bold cursor-pointer transition-colors disabled:opacity-60 ${
                          activeFest.status === st
                            ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                            : 'border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#EEF2FF]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Backup & Restore */}
              <div className="rounded-2xl border border-[#A7F3D0] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A]">Scoped Backup &amp; Restore</h3>
                    <p className="text-xs text-[#475569]">
                      Export or restore all collections isolated to this festival without affecting other festivals.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDownloadBackup(activeFest)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] hover:bg-[#D1FAE5] px-3.5 py-2 text-xs font-semibold text-[#065F46] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download Backup JSON</span>
                  </button>
                </div>

                <form onSubmit={handleRestoreBackup} className="pt-3 border-t border-[#ECFDF5] space-y-3">
                  <label className="block text-xs font-semibold text-[#1E293B]">
                    Restore from Backup JSON
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 rounded-xl border border-[#CBD5E1] bg-[#F8FAFF] hover:bg-[#EEF2FF] px-3.5 py-2 text-xs font-semibold text-[#1E293B] cursor-pointer">
                      <Upload className="h-3.5 w-3.5 text-[#4F46E5]" />
                      <span>Select Backup File (.json)</span>
                      <input
                        type="file"
                        accept=".json,application/json"
                        onChange={handleBackupFileSelected}
                        className="sr-only"
                      />
                    </label>
                    {backupPreview && (
                      <span className="text-xs font-medium text-[#065F46]">
                        Loaded backup for <code>{backupPreview.festivalId || 'unknown'}</code>
                        {backupPreview.exportedAt ? ` (${backupPreview.exportedAt.slice(0, 10)})` : ''}
                      </span>
                    )}
                  </div>

                  {backupPreview && (
                    <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 space-y-3 text-xs">
                      <p className="font-semibold text-[#92400E]">
                        Restoring overwrites documents matching IDs in this festival. Type exact Festival ID{' '}
                        <code className="font-mono font-bold">{activeFest.id}</code> to confirm:
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <input
                          type="text"
                          required
                          value={restoreConfirmId}
                          onChange={(e) => setRestoreConfirmId(e.target.value)}
                          placeholder={activeFest.id}
                          className="flex-1 rounded-xl border border-[#FCD34D] bg-white px-3 py-2 text-xs font-mono text-[#0F172A] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={restoring || restoreConfirmId.trim() !== activeFest.id}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#D97706] hover:bg-[#B45309] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                        >
                          {restoring && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          <span>{restoring ? 'Restoring...' : 'Restore Backup'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </form>
              </div>

              {/* Danger Zone: 2-Step Confirmation Delete */}
              <div className="rounded-2xl border border-[#FECDD3] bg-[#FFF1F2]/70 p-5 space-y-3">
                <div className="flex items-center gap-2 text-[#9F1239]">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <h3 className="text-sm font-bold">Danger Zone — Delete Festival</h3>
                </div>

                {isPrimaryRoot ? (
                  <p className="text-xs text-[#9F1239]">
                    Primary Root Festival (<code>default</code>) is permanently protected and cannot be deleted.
                  </p>
                ) : activeFest.status === 'ACTIVE' ? (
                  <p className="text-xs text-[#9F1239]">
                    An <strong>ACTIVE</strong> festival cannot be deleted. Switch status to{' '}
                    <strong>DRAFT</strong> or <strong>ARCHIVED</strong> first.
                  </p>
                ) : deleteStep === 0 ? (
                  <div className="space-y-3">
                    <p className="text-xs text-[#881337]">
                      Permanently removes this {activeFest.status} festival, all its scoped collections,
                      slug reservation (<code>/{activeFest.slug}</code>), and scoped staff/team accounts.
                    </p>
                    <button
                      type="button"
                      onClick={() => setDeleteStep(1)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#FDA4AF] bg-white hover:bg-[#FFE4E6] px-3.5 py-2 text-xs font-bold text-[#BE123C] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete Festival...</span>
                    </button>
                  </div>
                ) : deleteStep === 1 ? (
                  <div className="rounded-xl border border-[#FDA4AF] bg-white p-4 space-y-3 text-xs">
                    <div className="flex items-start gap-2 text-[#9F1239]">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Confirmation Step 1 of 2 — Are you sure?</p>
                        <p className="mt-1 text-[#475569]">
                          You are about to permanently delete <strong>{activeFest.name}</strong> (
                          <code>/{activeFest.slug}</code>), including {stats?.teams ?? 0} teams,{' '}
                          {stats?.participants ?? 0} participants, and {stats?.results ?? 0} results.
                          This cannot be undone. Take a backup first if needed.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setDeleteStep(2)}
                        className="rounded-xl bg-[#E11D48] hover:bg-[#BE123C] px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                      >
                        Yes, Proceed to Final Confirmation
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteStep(0)}
                        className="rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-semibold text-[#475569] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#E11D48] bg-white p-4 space-y-3 text-xs">
                    <p className="font-bold text-[#9F1239]">
                      Confirmation Step 2 of 2 — Type the festival slug{' '}
                      <code className="rounded bg-[#FFF1F2] px-1.5 py-0.5 font-mono">
                        {activeFest.slug}
                      </code>{' '}
                      to permanently delete:
                    </p>
                    <input
                      type="text"
                      value={deleteConfirmSlug}
                      onChange={(e) => setDeleteConfirmSlug(e.target.value)}
                      placeholder={activeFest.slug}
                      className="w-full rounded-xl border border-[#FDA4AF] bg-white px-3 py-2 font-mono text-xs text-[#0F172A] focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={
                          deleting ||
                          deleteConfirmSlug.trim().toLowerCase() !== activeFest.slug.toLowerCase()
                        }
                        onClick={handleConfirmDelete}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#BE123C] hover:bg-[#9F1239] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white cursor-pointer"
                      >
                        {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        <span>{deleting ? 'Deleting...' : 'Permanently Delete Festival'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => {
                          setDeleteStep(0);
                          setDeleteConfirmSlug('');
                        }}
                        className="rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-semibold text-[#475569] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: IMPORT, EXPORT & CLONE */}
          {activeTab === 'setup' && (
            <FestSetupDataPanel
              festival={activeFest}
              allFestivals={allFestivals}
              currentUser={currentUser}
              onFeedback={setFeedback}
              onDataChanged={async (msg) => {
                await reloadDetail();
                await onUpdated(msg);
                setFeedback({ type: 'success', text: msg });
              }}
            />
          )}

          {/* TAB: INSTITUTION ERP SYNC */}
          {activeTab === 'erp' && (
            <FestErpConnectorPanel
              festival={activeFest}
              currentUser={currentUser}
              onFeedback={setFeedback}
              onDataChanged={async (msg) => {
                await reloadDetail();
                await onUpdated(msg);
                setFeedback({ type: 'success', text: msg });
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
