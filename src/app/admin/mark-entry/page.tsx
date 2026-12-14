'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AdminLayout } from '@/components/layout/AdminLayout';
import { useFest } from '@/context/FestContext';
import { MarkEntry } from '@/types/fest';
import { getJudgeAssignmentDisplayStatus } from '@/domain/judgeAssignmentStatus';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { CompetitionSearchSelect } from './CompetitionSearchSelect';
import { WhatsAppDispatchModal } from '@/components/domain/WhatsAppDispatchModal';
import { getSupabaseAccessToken } from '@/lib/supabase/clientAuth';
import {
  MessageSquare,
  Search,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileSpreadsheet,
  UserPlus,
  UserMinus,
  ShieldCheck
} from 'lucide-react';

interface AdminJudgeScorecardView {
  assignmentId: string;
  competitionId: string;
  judgeName: string;
  competitionName: string;
  competitionCode: string;
  assignmentStatus: string;
  markStatus: 'NOT_STARTED' | 'DRAFT' | 'SUBMITTED' | 'NO_SCORECARD';
  submittedAt?: string;
  criteria: Array<{ id: string; name: string; maxMarks: number }>;
  maximumMarks: number;
  rows: Array<{
    codeLetter: string;
    codeIndex: number;
    criterionMarks: Record<string, number | null>;
    totalMarks: number | null;
  }>;
}

interface OrphanCleanupResult {
  success: boolean;
  dryRun?: boolean;
  requiresConfirmation?: boolean;
  totalOrphaned?: number;
  removedJudgeAssignments?: number;
  removedMarkEntries?: number;
  orphanedJudgeAssignmentsCount?: number;
  orphanedMarkEntriesCount?: number;
  message?: string;
  orphanedJudgeDetails?: Array<{ id: string; competitionId: string; judgeName: string }>;
  orphanedMarkDetails?: Array<{ id: string; competitionId: string }>;
}

const formatAssignmentCreatedAt = (value?: string) => {
  if (!value) return 'Unavailable';
  const createdAt = new Date(value);
  if (Number.isNaN(createdAt.getTime())) return 'Unavailable';

  return createdAt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
};

export default function MarkEntryPage() {
  const {
    markEntries,
    markEntriesSyncState,
    competitions,
    addOrUpdateJudgeAssignment,
    revokeJudgeAssignment,
    revokeExpiredJudgeAssignments,
    cleanupOrphanedJudgeAssignments
  } = useFest();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedForDispatch, setSelectedForDispatch] = useState<MarkEntry | null>(null);
  const [dispatchCredentials, setDispatchCredentials] = useState<{ oneTimeSecret: string; directUrl: string } | null>(null);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [savingAssignment, setSavingAssignment] = useState(false);
  const [autoRevokeExpiredOnAssign, setAutoRevokeExpiredOnAssign] = useState(true);
  const [assignmentToRemove, setAssignmentToRemove] = useState<MarkEntry | null>(null);
  const [removingAssignment, setRemovingAssignment] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const [removeFeedback, setRemoveFeedback] = useState('');
  const [removeFeedbackIsWarning, setRemoveFeedbackIsWarning] = useState(false);
  const [revokeExpiredModalOpen, setRevokeExpiredModalOpen] = useState(false);
  const [revokingExpired, setRevokingExpired] = useState(false);
  const [revokeExpiredError, setRevokeExpiredError] = useState('');
  const [scorecardAssignment, setScorecardAssignment] = useState<MarkEntry | null>(null);
  const [scorecardLoading, setScorecardLoading] = useState(false);
  const [scorecardError, setScorecardError] = useState('');
  const [scorecardData, setScorecardData] = useState<AdminJudgeScorecardView | null>(null);

  // Admin-authorized Dry-Run & Confirmed Orphan Inspection State
  const [inspectModalOpen, setInspectModalOpen] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [purging, setPurging] = useState(false);
  const [inspectResult, setInspectResult] = useState<OrphanCleanupResult | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [statusAsOf, setStatusAsOf] = useState<number | null>(null);

  // Expiry is derived from the authoritative expiresAt timestamp. Refresh periodically
  // so an open Mark Entry page updates automatically when an assignment expires.
  useEffect(() => {
    const refreshStatusClock = () => setStatusAsOf(Date.now());
    refreshStatusClock();
    const intervalId = window.setInterval(refreshStatusClock, 30_000);
    return () => window.clearInterval(intervalId);
  }, []);

  const handleInspectDryRun = async () => {
    setInspecting(true);
    setInspectError(null);
    setInspectResult(null);
    setInspectModalOpen(true);
    try {
      const res = await cleanupOrphanedJudgeAssignments({ dryRun: true });
      setInspectResult(res);
    } catch (err: unknown) {
      setInspectError(err instanceof Error ? err.message : 'Failed to inspect orphaned records.');
    } finally {
      setInspecting(false);
    }
  };

  const handleConfirmPurge = async () => {
    setPurging(true);
    setInspectError(null);
    try {
      const res = await cleanupOrphanedJudgeAssignments({ confirm: true });
      setInspectResult(res);
    } catch (err: unknown) {
      setInspectError(err instanceof Error ? err.message : 'Failed to clean up orphaned records.');
    } finally {
      setPurging(false);
    }
  };

  // Filter mark entries to strictly show only those belonging to existing Firestore competitions
  const validMarkEntries = React.useMemo(() => {
    if (competitions.length === 0) return [];
    const activeCompIds = new Set(competitions.map(c => c.id));
    return markEntries.filter(m => activeCompIds.has(m.competitionId));
  }, [markEntries, competitions]);

  const displayEntries = useMemo(() => validMarkEntries.map(entry => ({
    ...entry,
    status: statusAsOf === null
      ? entry.status
      : getJudgeAssignmentDisplayStatus(entry, statusAsOf)
  })), [validMarkEntries, statusAsOf]);

  // Assignment Form State
  const [competitionId, setCompetitionId] = useState(competitions[0]?.id || '');
  const [judgeName, setJudgeName] = useState('');
  const [judgePhone, setJudgePhone] = useState('+91 9847');
  const [error, setError] = useState('');

  const filteredEntries = displayEntries.filter(m => {
    const matchesSearch = m.competitionName.toLowerCase().includes(search.toLowerCase()) ||
                          m.competitionCode.toLowerCase().includes(search.toLowerCase()) ||
                          m.judgeName.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'ALL' || m.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const notStartedCount = displayEntries.filter(m => m.status === 'NOT_STARTED').length;
  const inProgressCount = displayEntries.filter(m => m.status === 'IN_PROGRESS').length;
  const submittedCount = displayEntries.filter(m => m.status === 'SUBMITTED').length;
  const expiredEntries = displayEntries.filter(m => m.status === 'EXPIRED');
  const expiredCount = expiredEntries.length;
  const revokedCount = displayEntries.filter(m => m.status === 'REVOKED' || m.revoked).length;
  const selectedCompExpiredCount = displayEntries.filter(
    m => m.competitionId === competitionId && m.status === 'EXPIRED'
  ).length;

  const handleOpenAssign = () => {
    setCompetitionId(competitions[0]?.id || '');
    setJudgeName('');
    setJudgePhone('+91 9847');
    setAutoRevokeExpiredOnAssign(true);
    setError('');
    setAssignModalOpen(true);
  };

  const handleSaveAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!judgeName || !judgePhone) {
      setError('Please provide judge name and WhatsApp phone number.');
      return;
    }

    setSavingAssignment(true);
    setError('');
    try {
      const credentials = await addOrUpdateJudgeAssignment({
        competitionId,
        judgeName,
        judgePhone,
        autoRevokeExpired: autoRevokeExpiredOnAssign
      });
      const competition = competitions.find(item => item.id === competitionId);
      setSelectedForDispatch({
        id: credentials.assignmentId,
        competitionId,
        competitionName: competition?.name || '',
        competitionCode: competition?.code || '',
        categoryName: competition?.categoryName || 'General',
        type: competition?.type || 'SOLO',
        judgeName,
        judgePhone,
        accessCode: credentials.accessCode,
        secretHash: '',
        salt: '',
        revoked: false,
        status: 'NOT_STARTED',
        scores: []
      });
      setDispatchCredentials({
        oneTimeSecret: credentials.oneTimeSecret,
        directUrl: credentials.directUrl
      });
      if ((credentials.autoRevokedExpiredCount || 0) > 0) {
        setRemoveFeedbackIsWarning(false);
        setRemoveFeedback(
          `Assigned ${judgeName} to ${competition?.name || 'the competition'} and automatically revoked ${credentials.autoRevokedExpiredCount} expired unsubmitted judge link(s).`
        );
      }
      setAssignModalOpen(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not create the judge assignment.');
    } finally {
      setSavingAssignment(false);
    }
  };

  const handleOpenScorecard = async (entry: MarkEntry) => {
    setScorecardAssignment(entry);
    setScorecardData(null);
    setScorecardError('');
    setScorecardLoading(true);

    try {
      const token = await getSupabaseAccessToken();
      if (!token) {
        throw new Error('Sign in as an administrator to view judge marks.');
      }
      const response = await fetch(
        `/api/admin/judge-assignments/${encodeURIComponent(entry.id)}/scorecard`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          credentials: 'same-origin'
        }
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.scorecard) {
        throw new Error(payload.error || 'Could not load this judge scorecard.');
      }
      setScorecardData(payload.scorecard as AdminJudgeScorecardView);
    } catch (err: unknown) {
      setScorecardError(err instanceof Error ? err.message : 'Could not load this judge scorecard.');
    } finally {
      setScorecardLoading(false);
    }
  };

  const handleCloseScorecard = () => {
    if (scorecardLoading) return;
    setScorecardAssignment(null);
    setScorecardData(null);
    setScorecardError('');
  };

  const handleConfirmRemoveAssignment = async () => {
    if (!assignmentToRemove) return;

    setRemovingAssignment(true);
    setRemoveError('');
    setRemoveFeedback('');
    setRemoveFeedbackIsWarning(false);
    try {
      const result = await revokeJudgeAssignment(assignmentToRemove.id);
      const judgeName = assignmentToRemove.judgeName;
      const competitionName = assignmentToRemove.competitionName;
      setAssignmentToRemove(null);

      if (result.resultRefreshWarning) {
        setRemoveFeedbackIsWarning(true);
        setRemoveFeedback(
          `${judgeName}'s access was revoked from ${competitionName}, but result readiness refresh was blocked: ${result.resultRefreshWarning}`
        );
      } else {
        setRemoveFeedback(
          `${judgeName} was removed from ${competitionName}. Remaining active judges will determine when the result becomes ready.`
        );
      }
    } catch (err: unknown) {
      setRemoveError(err instanceof Error ? err.message : 'Could not remove this judge assignment.');
    } finally {
      setRemovingAssignment(false);
    }
  };

  const handleConfirmRevokeExpired = async () => {
    setRevokingExpired(true);
    setRevokeExpiredError('');
    setRemoveFeedback('');
    setRemoveFeedbackIsWarning(false);
    try {
      const result = await revokeExpiredJudgeAssignments();
      setRevokeExpiredModalOpen(false);

      const parts: string[] = [];
      if (result.revokedCount > 0) {
        parts.push(
          `Revoked ${result.revokedCount} expired judge link(s) across ${result.affectedCompetitions.length} competition(s).`
        );
      } else {
        parts.push('No expired judge links were revoked.');
      }

      if (result.skippedCompetitions.length > 0) {
        const skippedSummary = result.skippedCompetitions
          .slice(0, 3)
          .map(item => `${item.competitionName} (${item.reason})`)
          .join('; ');
        parts.push(`Skipped ${result.skippedCount} link(s): ${skippedSummary}`);
      }

      if (result.resultRefreshWarnings.length > 0) {
        parts.push(
          `Result refresh warning: ${result.resultRefreshWarnings.map(w => w.warning).join('; ')}`
        );
      }

      setRemoveFeedbackIsWarning(
        result.skippedCompetitions.length > 0 || result.resultRefreshWarnings.length > 0
      );
      setRemoveFeedback(parts.join(' '));
    } catch (err: unknown) {
      setRevokeExpiredError(err instanceof Error ? err.message : 'Could not revoke expired judge links.');
    } finally {
      setRevokingExpired(false);
    }
  };

  const getStatusBadge = (st: MarkEntry['status']) => {
    switch (st) {
      case 'SUBMITTED':
        return <Badge variant="success" size="sm" dot>SUBMITTED</Badge>;
      case 'IN_PROGRESS':
        return <Badge variant="warning" size="sm" dot>IN PROGRESS</Badge>;
      case 'EXPIRED':
        return <Badge variant="error" size="sm" dot>EXPIRED</Badge>;
      case 'REVOKED':
        return <Badge variant="error" size="sm" dot>REVOKED</Badge>;
      case 'NOT_STARTED':
      default:
        return <Badge variant="default" size="sm" dot>NOT STARTED</Badge>;
    }
  };

  return (
    <AdminLayout>
      <div className="w-full min-w-0 max-w-7xl space-y-5 sm:space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-4 border-b border-[#E1E7EF] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#111111] tracking-tight">
              Mark Entry &amp; Jury Dispatch
            </h1>
            <p className="mt-1.5 max-w-3xl text-xs leading-5 text-[#64748B] sm:text-sm">
              Issue secure evaluation links to stage judges via WhatsApp and monitor live score submission status
            </p>
          </div>
          <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:justify-end">
            {expiredCount > 0 && (
              <Button
                variant="outline"
                size="md"
                className="w-full border-amber-300 text-amber-800 hover:bg-amber-50 sm:w-auto"
                leftIcon={<AlertCircle className="w-4 h-4 text-amber-600" />}
                onClick={() => {
                  setRevokeExpiredError('');
                  setRevokeExpiredModalOpen(true);
                }}
              >
                Revoke Expired ({expiredCount})
              </Button>
            )}
            <Button
              variant="outline"
              size="md"
              className="w-full sm:w-auto"
              leftIcon={<ShieldCheck className="w-4 h-4 text-emerald-600" />}
              onClick={handleInspectDryRun}
            >
              Inspect Orphan Records
            </Button>
            <Button
              variant="primary"
              size="md"
              className="w-full sm:w-auto"
              disabled={competitions.length === 0}
              leftIcon={<UserPlus className="w-4 h-4" />}
              onClick={handleOpenAssign}
            >
              Assign Judge &amp; Generate Link
            </Button>
          </div>
        </div>

        {/* Evaluation overview */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <div className="flex min-w-0 items-center justify-between rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm sm:p-4"><div className="min-w-0"><span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] sm:text-xs">Assigned judges</span><h3 className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">{validMarkEntries.length}</h3></div><div className="ml-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 sm:h-10 sm:w-10"><FileSpreadsheet className="h-5 w-5" /></div></div>
          <div className="flex min-w-0 items-center justify-between rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm sm:p-4"><div className="min-w-0"><span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] sm:text-xs">Awaiting</span><h3 className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">{notStartedCount}</h3></div><div className="ml-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 sm:h-10 sm:w-10"><Clock className="h-5 w-5" /></div></div>
          <div className="flex min-w-0 items-center justify-between rounded-xl border border-amber-200 bg-white p-3.5 shadow-sm sm:p-4"><div className="min-w-0"><span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 sm:text-xs">In progress</span><h3 className="mt-1 text-2xl font-bold tabular-nums text-amber-700">{inProgressCount}</h3></div><div className="ml-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 sm:h-10 sm:w-10"><Clock className="h-5 w-5" /></div></div>
          <div className="flex min-w-0 items-center justify-between rounded-xl border border-emerald-200 bg-white p-3.5 shadow-sm sm:p-4"><div className="min-w-0"><span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 sm:text-xs">Submitted</span><h3 className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">{submittedCount}</h3></div><div className="ml-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 sm:h-10 sm:w-10"><CheckCircle2 className="h-5 w-5" /></div></div>
        </div>

        {/* Search & Filter Bar */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm sm:p-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative w-full md:max-w-lg md:flex-1">
            <Search className="w-4 h-4 text-[#526070] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search event code, competition or judge..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] py-2.5 pl-9 pr-4 text-sm text-[#0F172A] outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <div className="flex w-full flex-col gap-2 sm:flex-row md:w-auto">
            <select
              aria-label="Filter by Evaluation Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-11 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm font-semibold text-[#0F172A] outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-100 sm:w-auto"
            >
              <option value="ALL">All Evaluation States</option>
              <option value="NOT_STARTED">Not Started</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="SUBMITTED">Submitted</option>
              <option value="EXPIRED">Expired</option>
              <option value="REVOKED">Revoked</option>
            </select>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748B] sm:ml-1">{expiredCount > 0 && <span>{expiredCount} expired</span>}{revokedCount > 0 && <span>{revokedCount} revoked</span>}</div>
          </div>
          </div>
        </div>

        {/* Evaluation Table */}
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
          <div className="flex flex-col gap-2 border-b border-[#E2E8F0] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div><h3 className="text-sm font-bold text-[#0F172A] sm:text-base">Stage Evaluation Roster</h3><p className="mt-0.5 text-xs text-[#64748B]">Judge assignments and live submission progress</p></div>
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${markEntriesSyncState === 'ready' ? 'bg-emerald-50 text-emerald-700' : markEntriesSyncState === 'error' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}><span className={`h-1.5 w-1.5 rounded-full ${markEntriesSyncState === 'ready' ? 'bg-emerald-500' : markEntriesSyncState === 'error' ? 'bg-red-500' : 'bg-amber-500'}`} />{markEntriesSyncState === 'ready' ? 'Live sync' : markEntriesSyncState === 'error' ? 'Sync issue' : markEntriesSyncState === 'idle' ? 'Offline' : 'Connecting'}</span>
              <span className="text-xs tabular-nums text-[#64748B]">{filteredEntries.length} / {validMarkEntries.length}</span>
            </div>
          </div>
          {markEntriesSyncState === 'error' && <div role="alert" className="border-b border-red-100 bg-red-50 px-4 py-3 text-xs text-red-800 sm:px-5">Live judge assignment updates could not be loaded. Check the administrator session and Firestore permissions, then reload the page.</div>}
          {markEntriesSyncState === 'loading' && <div className="flex items-center gap-3 border-b border-blue-100 bg-blue-50/70 px-4 py-3 text-xs text-blue-800 sm:px-5"><Clock className="h-4 w-4 animate-spin" />Connecting to the live judge assignment feed…</div>}
          {removeFeedback && <div role="status" className={`border-b px-4 py-3 text-xs leading-5 sm:px-5 ${removeFeedbackIsWarning ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-100 bg-emerald-50 text-emerald-800'}`}>{removeFeedback}</div>}
          <div className="divide-y divide-[#E2E8F0] lg:hidden">
            {filteredEntries.length === 0 ? <div className="px-4 py-10 text-center"><FileSpreadsheet className="mx-auto mb-2 h-8 w-8 text-slate-300" /><p className="text-sm font-semibold text-[#0F172A]">{markEntriesSyncState === 'loading' ? 'Loading assignments…' : 'No mark entries found'}</p><p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-[#64748B]">{competitions.length === 0 ? 'Create a competition before assigning a judge.' : 'No judge assignments match the current search or status filter.'}</p></div> : filteredEntries.map(entry => (
              <article key={entry.id} className="space-y-3 p-4">
                <div className="flex min-w-0 items-start justify-between gap-3"><div className="min-w-0"><span className="inline-flex rounded-md border border-blue-100 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-700">{entry.competitionCode}</span><h4 className="mt-1.5 break-words text-sm font-bold leading-5 text-[#0F172A]">{entry.competitionName}</h4><p className="mt-1 text-xs text-[#64748B]">{entry.categoryName} · {entry.type === 'SOLO' ? 'Individual' : 'Group'}</p></div><div className="shrink-0">{getStatusBadge(entry.status)}</div></div>
                <div className="rounded-lg bg-slate-50 px-3 py-2.5"><p className="text-sm font-semibold text-[#0F172A]">{entry.judgeName}</p><p className="mt-0.5 text-xs text-[#64748B]">{entry.judgePhone}</p><p className="mt-1 text-[11px] text-[#64748B]">Link created: {formatAssignmentCreatedAt(entry.issuedAt)}</p>{entry.submittedAt && <p className="mt-1 text-[11px] text-emerald-700">Submitted: {entry.submittedAt}</p>}</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Button variant="outline" size="sm" className="w-full" leftIcon={<MessageSquare className="h-3.5 w-3.5 text-emerald-600" />} onClick={() => { setDispatchCredentials(null); setSelectedForDispatch(entry); }}>Dispatch details</Button>
                  <Button variant="secondary" size="sm" className="w-full" leftIcon={<FileSpreadsheet className="h-3.5 w-3.5" />} onClick={() => void handleOpenScorecard(entry)}>Open Sheet</Button>
                  {entry.revoked || entry.status === 'REVOKED' ? (
                    <span className="inline-flex min-h-9 items-center justify-center rounded-lg bg-slate-100 px-3 text-xs font-semibold text-slate-500">Assignment removed</span>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full border-red-200 text-red-700 hover:bg-red-50"
                      leftIcon={<UserMinus className="h-3.5 w-3.5" />}
                      disabled={entry.status === 'SUBMITTED'}
                      onClick={() => { setRemoveError(''); setRemoveFeedback(''); setAssignmentToRemove(entry); }}
                    >
                      {entry.status === 'SUBMITTED' ? 'Submitted · Locked' : 'Remove Judge'}
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </div>
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#E1E7EF] bg-[#F8FAFC] text-[#526070] font-bold uppercase text-[11px]">
                  <th className="px-5 py-3">Competition Name &amp; Code</th>
                  <th className="py-3 px-6">Category / Type</th>
                  <th className="py-3 px-6">Assigned Judges</th>
                  <th className="px-5 py-3 text-center">Mark Entry Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E1E7EF]">
                {filteredEntries.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-xs text-[#526070]">
                      <div className="flex flex-col items-center justify-center space-y-2">
                        <FileSpreadsheet className="w-8 h-8 text-[#94A3B8]" />
                        <p className="font-semibold text-sm text-[#111111]">No mark entries found</p>
                        <p className="text-xs text-[#526070]">
                          {competitions.length === 0
                            ? 'No competitions exist in the festival database. Create competitions before assigning judges.'
                            : 'No active competition judge assignments match your filter criteria.'}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredEntries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-xs font-bold text-[#2563EB] bg-blue-50 px-2 py-0.5 rounded border border-blue-100">
                            {entry.competitionCode}
                          </span>
                          <div>
                            <span className="font-bold text-[#111111] text-sm block">{entry.competitionName}</span>
                            {entry.submittedAt && (
                              <span className="text-[11px] text-[#526070]">Submitted: {entry.submittedAt}</span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-4 font-semibold text-[#111111]">
                        {entry.categoryName} · {entry.type === 'SOLO' ? 'Individual' : 'Group'}
                      </td>
                      <td className="py-4 px-6">
                        <span className="font-semibold text-[#111111] block">{entry.judgeName}</span>
                        <span className="text-[11px] text-[#526070]">{entry.judgePhone}</span>
                        <span className="mt-1 block text-[11px] font-normal text-[#64748B]">Link created: {formatAssignmentCreatedAt(entry.issuedAt)}</span>
                      </td>
                      <td className="px-5 py-4 text-center">
                        {getStatusBadge(entry.status)}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {/* WhatsApp Dispatch Button */}
                          <Button
                            variant="outline"
                            size="sm"
                            leftIcon={<MessageSquare className="w-3.5 h-3.5 text-emerald-600" />}
                            onClick={() => {
                              setDispatchCredentials(null);
                              setSelectedForDispatch(entry);
                            }}
                          >
                            Dispatch Details
                          </Button>

                          {/* Open as Judge Simulator link */}
                          <Button
                            variant="secondary"
                            size="sm"
                            leftIcon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                            onClick={() => void handleOpenScorecard(entry)}
                          >
                            Open Sheet
                          </Button>
                          {entry.revoked || entry.status === 'REVOKED' ? (
                            <span className="rounded-md bg-slate-100 px-2.5 py-2 text-[11px] font-semibold text-slate-500">Removed</span>
                          ) : (
                            <Button
                              variant="outline"
                              size="sm"
                              className="border-red-200 text-red-700 hover:bg-red-50"
                              leftIcon={<UserMinus className="w-3.5 h-3.5" />}
                              disabled={entry.status === 'SUBMITTED'}
                              onClick={() => { setRemoveError(''); setRemoveFeedback(''); setAssignmentToRemove(entry); }}
                            >
                              {entry.status === 'SUBMITTED' ? 'Submitted · Locked' : 'Remove Judge'}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Admin-only Judge Scorecard Modal */}
        <Modal
          isOpen={!!scorecardAssignment}
          onClose={handleCloseScorecard}
          title="Judge Scorecard"
          description="Read-only marks recorded by this judge for each anonymous Green Room Code Letter."
          maxWidth="xl"
        >
          <div className="space-y-4">
            {scorecardAssignment && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-950">{scorecardAssignment.judgeName}</p>
                    <p className="mt-1 text-xs text-slate-600">{scorecardAssignment.competitionName} · {scorecardAssignment.competitionCode}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={scorecardData?.markStatus === 'SUBMITTED' ? 'success' : scorecardData?.markStatus === 'DRAFT' ? 'warning' : 'default'} size="sm">
                      {scorecardData?.markStatus ? scorecardData.markStatus.replace('_', ' ') : scorecardAssignment.status.replace('_', ' ')}
                    </Badge>
                    {scorecardData?.submittedAt && <span className="text-[11px] text-slate-500">Submitted: {scorecardData.submittedAt}</span>}
                  </div>
                </div>
              </div>
            )}

            {scorecardLoading && (
              <div className="flex min-h-36 flex-col items-center justify-center gap-3 text-center">
                <Clock className="h-7 w-7 animate-spin text-blue-600" />
                <p className="text-sm font-semibold text-slate-800">Loading judge marks…</p>
              </div>
            )}

            {!scorecardLoading && scorecardError && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs leading-5 text-red-800">
                {scorecardError}
              </div>
            )}

            {!scorecardLoading && !scorecardError && scorecardData && (
              <>
                {scorecardData.rows.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-8 text-center">
                    <FileSpreadsheet className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                    <p className="text-sm font-semibold text-slate-900">
                      {scorecardData.markStatus === 'NOT_STARTED' ? 'Judge has not started marking' : 'No saved marks available'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">No Code Letter marks have been saved for this assignment yet.</p>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Anonymous scorecard</p>
                        <p className="mt-1 text-[11px] text-slate-500">{scorecardData.rows.length} Code Letter(s) · Maximum {scorecardData.maximumMarks} marks</p>
                      </div>
                      <Badge variant="default" size="sm">Read only</Badge>
                    </div>

                    <div className="space-y-2 md:hidden">
                      {scorecardData.rows.map(row => (
                        <article key={row.codeLetter} className="rounded-xl border border-slate-200 bg-white p-3">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5">
                              <span className="inline-flex h-9 min-w-9 items-center justify-center rounded-lg bg-slate-950 px-2 font-mono text-sm font-black text-white">{row.codeLetter}</span>
                              <div><p className="text-sm font-bold text-slate-950">Code {row.codeLetter}</p><p className="text-[10px] text-slate-500">Stage entry #{row.codeIndex + 1}</p></div>
                            </div>
                            <div className="text-right"><p className="text-[10px] font-bold uppercase text-slate-500">Total</p><p className="text-lg font-black tabular-nums text-slate-950">{row.totalMarks === null ? '—' : row.totalMarks}</p></div>
                          </div>
                          {scorecardData.criteria.length > 0 && Object.keys(row.criterionMarks).length > 0 && (
                            <div className="mt-3 grid grid-cols-1 gap-2 border-t border-slate-100 pt-3 min-[380px]:grid-cols-2">
                              {scorecardData.criteria.map(criterion => (
                                <div key={criterion.id} className="rounded-lg bg-slate-50 p-2">
                                  <p className="text-[10px] font-semibold text-slate-500">{criterion.name}</p>
                                  <p className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">{row.criterionMarks[criterion.id] === null || row.criterionMarks[criterion.id] === undefined ? '—' : row.criterionMarks[criterion.id]} <span className="text-[10px] font-medium text-slate-400">/ {criterion.maxMarks}</span></p>
                                </div>
                              ))}
                            </div>
                          )}
                        </article>
                      ))}
                    </div>

                    <div className="hidden overflow-x-auto rounded-xl border border-slate-200 md:block">
                      <table className="w-full min-w-[640px] text-left text-xs">
                        <thead><tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          <th className="px-4 py-3">Code Letter</th>
                          {scorecardData.criteria.length > 0 && scorecardData.rows.some(row => Object.keys(row.criterionMarks).length > 0) && scorecardData.criteria.map(criterion => (
                            <th key={criterion.id} className="px-4 py-3 text-center">{criterion.name} <span className="normal-case font-medium">(/ {criterion.maxMarks})</span></th>
                          ))}
                          <th className="px-4 py-3 text-right">Total <span className="normal-case font-medium">(/ {scorecardData.maximumMarks})</span></th>
                        </tr></thead>
                        <tbody className="divide-y divide-slate-100">
                          {scorecardData.rows.map(row => (
                            <tr key={row.codeLetter}>
                              <td className="px-4 py-3"><div className="flex items-center gap-2"><span className="inline-flex h-8 min-w-8 items-center justify-center rounded-lg bg-slate-950 px-2 font-mono text-sm font-black text-white">{row.codeLetter}</span><span className="text-[10px] text-slate-500">#{row.codeIndex + 1}</span></div></td>
                              {scorecardData.criteria.length > 0 && scorecardData.rows.some(item => Object.keys(item.criterionMarks).length > 0) && scorecardData.criteria.map(criterion => (
                                <td key={criterion.id} className="px-4 py-3 text-center font-semibold tabular-nums text-slate-800">{row.criterionMarks[criterion.id] === null || row.criterionMarks[criterion.id] === undefined ? '—' : row.criterionMarks[criterion.id]}</td>
                              ))}
                              <td className="px-4 py-3 text-right font-black tabular-nums text-slate-950">{row.totalMarks === null ? '—' : row.totalMarks}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-[10px] leading-4 text-slate-500">Only anonymous Code Letters and marks are shown. Participant names, registration IDs and personal details are not displayed.</p>
                  </>
                )}
              </>
            )}
          </div>
        </Modal>

        {/* Remove Judge Assignment Confirmation Modal */}
        <Modal
          isOpen={!!assignmentToRemove}
          onClose={() => {
            if (!removingAssignment) {
              setAssignmentToRemove(null);
              setRemoveError('');
            }
          }}
          title="Remove Judge Assignment?"
          description="Confirm that this judge was assigned to the wrong competition or should no longer evaluate it."
          maxWidth="md"
          footer={
            <div className="flex w-full flex-col-reverse gap-2 min-[400px]:flex-row min-[400px]:flex-wrap min-[400px]:items-center min-[400px]:justify-end">
              <Button
                variant="outline"
                size="sm"
                className="w-full min-[400px]:w-auto"
                disabled={removingAssignment}
                onClick={() => {
                  setAssignmentToRemove(null);
                  setRemoveError('');
                }}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="bg-red-600 text-white hover:bg-red-700"
                leftIcon={<UserMinus className="h-3.5 w-3.5" />}
                onClick={handleConfirmRemoveAssignment}
                disabled={removingAssignment || !assignmentToRemove || assignmentToRemove.status === 'SUBMITTED'}
                isLoading={removingAssignment}
              >
                {removingAssignment ? 'Removing...' : 'Confirm Remove Judge'}
              </Button>
            </div>
          }
        >
          {assignmentToRemove && (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-sm font-bold text-slate-900">{assignmentToRemove.judgeName}</p>
                <p className="mt-1 text-xs text-slate-600">{assignmentToRemove.competitionName} · {assignmentToRemove.competitionCode}</p>
                <p className="mt-1 text-xs text-slate-500">Current status: {assignmentToRemove.status.replace('_', ' ')}</p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                Removing this judge immediately revokes their access and excludes this assignment from the competition&apos;s active judge count and future result calculation. The assignment record and any draft marks are retained for audit history. At least one active judge must remain assigned, and all remaining active judges must submit before the result can become ready.
              </div>
              {assignmentToRemove.status === 'SUBMITTED' && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  This judge has submitted final marks. Submitted scorecards are immutable and cannot be removed.
                </div>
              )}
              {removeError && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-800">
                  {removeError}
                </div>
              )}
            </div>
          )}
        </Modal>

        {/* WhatsApp Dispatch Drawer Modal */}
        <WhatsAppDispatchModal
          markEntry={selectedForDispatch}
          isOpen={!!selectedForDispatch}
          oneTimeSecret={dispatchCredentials?.oneTimeSecret}
          directUrl={dispatchCredentials?.directUrl}
          onClose={() => setSelectedForDispatch(null)}
        />

        {/* Assign Judge Modal */}
        <Modal
          isOpen={assignModalOpen}
          onClose={() => setAssignModalOpen(false)}
          title="Assign Judge &amp; Provision Token"
          description="Nominate an adjudicator for a stage contest and generate an exclusive evaluation PIN"
          maxWidth="md"
          footer={
            <div className="flex w-full flex-col-reverse gap-2 min-[400px]:flex-row min-[400px]:flex-wrap min-[400px]:items-center min-[400px]:justify-end">
              <Button variant="outline" size="sm" className="w-full min-[400px]:w-auto" onClick={() => setAssignModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" className="w-full min-[400px]:w-auto" onClick={() => (document.getElementById('mark-entry-assignment-form') as HTMLFormElement | null)?.requestSubmit()} disabled={savingAssignment || !competitionId} isLoading={savingAssignment}>
                {savingAssignment ? 'Generating...' : 'Generate Credentials'}
              </Button>
            </div>
          }
        >
          <form id="mark-entry-assignment-form" onSubmit={handleSaveAssignment} className="space-y-4">
            {competitions.length === 0 && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">No competitions are available. Add a competition before assigning a judge.</p>}
            {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">{error}</p>}

            <CompetitionSearchSelect
              competitions={competitions}
              value={competitionId}
              onChange={setCompetitionId}
            />

            <Input
              label="Judge Full Name"
              placeholder="e.g. Prof. David Miller"
              value={judgeName}
              onChange={(e) => setJudgeName(e.target.value)}
              required
            />

            <Input
              label="Judge WhatsApp Phone Number"
              placeholder="+91 98473 00000"
              value={judgePhone}
              onChange={(e) => setJudgePhone(e.target.value)}
              helperText="Credentials and evaluation link will be dispatched to this WhatsApp contact"
              required
            />

            {selectedCompExpiredCount > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                This competition currently has <strong>{selectedCompExpiredCount}</strong> expired unsubmitted judge link(s). Keeping auto-revoke enabled clears the expired blocker so the new judge&apos;s submitted marks can proceed to Results.
              </div>
            )}

            <label className="flex items-start gap-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#334155] cursor-pointer">
              <input
                type="checkbox"
                checked={autoRevokeExpiredOnAssign}
                onChange={(e) => setAutoRevokeExpiredOnAssign(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>
                <span className="font-semibold text-[#0F172A] block">
                  Automatically revoke expired unsubmitted links for this competition
                </span>
                <span className="text-[11px] text-[#64748B]">
                  Submitted scorecards are never affected.
                </span>
              </span>
            </label>
          </form>
        </Modal>

        {/* Bulk Revoke Expired Judge Links Confirmation Modal */}
        <Modal
          isOpen={revokeExpiredModalOpen}
          onClose={() => {
            if (!revokingExpired) {
              setRevokeExpiredModalOpen(false);
              setRevokeExpiredError('');
            }
          }}
          title="Revoke All Expired Judge Links?"
          description="Clear expired unsubmitted links so submitted judges' marks can finalize to Results."
          maxWidth="md"
          footer={
            <div className="flex w-full flex-col-reverse gap-2 min-[400px]:flex-row min-[400px]:flex-wrap min-[400px]:items-center min-[400px]:justify-end">
              <Button
                variant="outline"
                size="sm"
                className="w-full min-[400px]:w-auto"
                disabled={revokingExpired}
                onClick={() => {
                  setRevokeExpiredModalOpen(false);
                  setRevokeExpiredError('');
                }}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="w-full min-[400px]:w-auto bg-amber-600 text-white hover:bg-amber-700"
                leftIcon={<UserMinus className="h-3.5 w-3.5" />}
                onClick={handleConfirmRevokeExpired}
                disabled={revokingExpired || expiredCount === 0}
                isLoading={revokingExpired}
              >
                {revokingExpired ? 'Revoking...' : `Confirm Revoke Expired (${expiredCount})`}
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
              All expired unsubmitted links whose competitions still have at least one active or submitted judge will be revoked, and affected results will be refreshed automatically. Submitted scorecards are never touched. Competitions with no remaining active or submitted judge will be skipped until a replacement judge is assigned.
            </div>
            {expiredEntries.length > 0 && (
              <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                {expiredEntries.slice(0, 8).map(item => (
                  <div key={item.id} className="flex items-center justify-between gap-2 border-b border-slate-200 pb-1.5 text-xs last:border-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{item.judgeName}</p>
                      <p className="text-[11px] text-slate-500 truncate">{item.competitionName}</p>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] font-bold text-slate-600">{item.competitionCode}</span>
                  </div>
                ))}
                {expiredEntries.length > 8 && (
                  <p className="text-[11px] italic text-slate-500">...and {expiredEntries.length - 8} more expired link(s)</p>
                )}
              </div>
            )}
            {revokeExpiredError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-800">
                {revokeExpiredError}
              </div>
            )}
          </div>
        </Modal>

        {/* Admin-Authorized Dry-Run & Confirmed Orphan Inspection Modal */}
        <Modal
          isOpen={inspectModalOpen}
          onClose={() => setInspectModalOpen(false)}
          title="Database Integrity &amp; Orphan Inspection"
          description="Admin-authorized preview and cleanup of orphaned judge assignments and score records"
          maxWidth="lg"
          footer={
            <div className="flex w-full flex-col-reverse gap-2 min-[400px]:flex-row min-[400px]:flex-wrap min-[400px]:items-center min-[400px]:justify-end">
              <Button variant="outline" size="sm" className="w-full min-[400px]:w-auto" onClick={() => setInspectModalOpen(false)}>
                Close
              </Button>
              {inspectResult?.dryRun && (inspectResult?.totalOrphaned || 0) > 0 && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleConfirmPurge}
                  disabled={purging}
                  className="bg-red-600 hover:bg-red-700 text-white"
                >
                  {purging ? 'Purging Records...' : `Confirm & Purge ${inspectResult.totalOrphaned} Orphans`}
                </Button>
              )}
            </div>
          }
        >
          <div className="space-y-4">
            {inspecting && (
              <div className="py-8 flex flex-col items-center justify-center text-center space-y-3">
                <Clock className="w-8 h-8 text-blue-600 animate-spin" />
                <p className="text-sm font-medium text-[#111111]">Scanning database records...</p>
                <p className="text-xs text-[#526070]">Comparing judge assignments and mark entries against active competitions.</p>
              </div>
            )}

            {inspectError && (
              <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl flex items-start gap-2 text-xs">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{inspectError}</span>
              </div>
            )}

            {!inspecting && inspectResult && (
              <div className="space-y-4">
                {inspectResult.dryRun ? (
                  (inspectResult.totalOrphaned || 0) === 0 ? (
                    <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="text-sm font-bold text-emerald-900">Database Clean &amp; Fully Synchronized</h4>
                        <p className="text-xs text-emerald-700 mt-1">
                          Dry-run verification completed successfully. All judge assignments and mark entries map to valid active competitions. No orphaned records exist.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3">
                        <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <h4 className="text-sm font-bold text-amber-900">
                            Dry-Run Preview: {inspectResult.totalOrphaned} Orphaned Records Detected
                          </h4>
                          <p className="text-xs text-amber-700 mt-1">
                            Found {inspectResult.orphanedJudgeAssignmentsCount || 0} judge assignment(s) and {inspectResult.orphanedMarkEntriesCount || 0} mark entry/entries referencing deleted competitions. No records have been modified.
                          </p>
                        </div>
                      </div>

                      {inspectResult.orphanedJudgeDetails && inspectResult.orphanedJudgeDetails.length > 0 && (
                        <div className="border border-[#E1E7EF] rounded-xl p-3 bg-neutral-50 max-h-48 overflow-y-auto space-y-2">
                          <p className="text-xs font-bold text-[#111111]">Detected Orphaned Assignments:</p>
                          {inspectResult.orphanedJudgeDetails.slice(0, 10).map((item) => (
                            <div key={item.id} className="text-xs text-[#526070] flex justify-between border-b border-[#E1E7EF] pb-1 last:border-0">
                              <span className="font-medium text-[#111111]">{item.judgeName}</span>
                              <span className="font-mono text-[10px] text-neutral-500">Comp ID: {item.competitionId}</span>
                            </div>
                          ))}
                          {inspectResult.orphanedJudgeDetails.length > 10 && (
                            <p className="text-[11px] text-[#526070] italic">...and {inspectResult.orphanedJudgeDetails.length - 10} more</p>
                          )}
                        </div>
                      )}

                      <div className="p-3 bg-red-50 border border-red-100 rounded-lg text-xs text-red-800">
                        <strong>Explicit Confirmation Required:</strong> Deletion is permanent and removes these unlinked records to prevent stale submissions.
                      </div>
                    </div>
                  )
                ) : (
                  <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-sm font-bold text-emerald-900">Cleanup Successfully Executed</h4>
                      <p className="text-xs text-emerald-700 mt-1">
                        Permanently removed {inspectResult.removedJudgeAssignments || 0} judge assignment(s) and {inspectResult.removedMarkEntries || 0} mark entry/entries. Database integrity restored.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </Modal>
      </div>
    </AdminLayout>
  );
}
