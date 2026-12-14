'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ExternalLink,
  ShieldCheck,
  LogOut,
  Loader2,
  Globe,
  Settings,
  AlertCircle,
  CheckCircle2,
  Users,
  Download,
  Palette,
  Search,
  SlidersHorizontal,
  History,
} from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getSupabaseAccessToken, signOutSupabase } from '@/lib/supabase/clientAuth';
import { FestioLogo } from '@/components/brand/FestioLogo';
import { ManageFestDrawer } from '@/components/super-admin/ManageFestDrawer';
import { AuditLogsDrawer } from '@/components/super-admin/AuditLogsDrawer';
import styles from '@/components/landing/landing.module.css';
import type { FestivalConsoleRecord } from '@/types/fest';

export default function SuperAdminPage() {
  const router = useRouter();
  const [authChecking, setAuthChecking] = useState(true);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [festivals, setFestivals] = useState<FestivalConsoleRecord[]>([]);
  const [primaryFestival, setPrimaryFestival] = useState<FestivalConsoleRecord | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DRAFT' | 'ARCHIVED'>('ALL');
  const [managingFestId, setManagingFestId] = useState<string | null>(null);
  const [auditLogsOpen, setAuditLogsOpen] = useState(false);
  const [togglingBuilderFestId, setTogglingBuilderFestId] = useState<string | null>(null);

  const loadFestivals = useCallback(async () => {
    setLoadingList(true);
    setError('');
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch('/api/super-admin/festivals', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not load festival configuration.');
      }
      setFestivals(Array.isArray(data.festivals) ? data.festivals : []);
      setPrimaryFestival(data.primaryFestival || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch festival.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = 'Super Admin Console | FESTIO — Festival Management Suite';
    }
  }, []);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      router.replace('/login');
      return;
    }

    let active = true;
    const verifySuperAdmin = async (user: User | null) => {
      if (!active) return;
      if (!user) {
        try {
          const bootRes = await fetch('/api/super-admin/bootstrap', { cache: 'no-store' });
          const bootData = await bootRes.json().catch(() => ({}));
          if (bootRes.ok && bootData.initialized === false) {
            setAuthChecking(false);
            router.replace('/super-admin/setup');
            return;
          }
        } catch {
          // fall through to /login
        }
        setAuthChecking(false);
        router.replace('/login');
        return;
      }

      try {
        const token = await getSupabaseAccessToken();
        if (!token) {
          await signOutSupabase();
          router.replace('/login');
          return;
        }
        const verifyRes = await fetch('/api/auth/staff-login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({}),
        });
        const verifyData = await verifyRes.json().catch(() => ({}));
        if (!verifyRes.ok || !verifyData.success || verifyData.role !== 'SUPER_ADMIN') {
          await signOutSupabase();
          router.replace('/login');
          return;
        }
        if (!active) return;
        setCurrentUser(user);
        setAuthChecking(false);
        await loadFestivals();
      } catch {
        await signOutSupabase();
        router.replace('/login');
      }
    };

    void supabase.auth.getUser().then(({ data }) => void verifySuperAdmin(data.user ?? null));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      void verifySuperAdmin(session?.user ?? null);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [router, loadFestivals]);

  const handleStatusChange = async (festivalId: string, status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED') => {
    if (!currentUser) return;
    setError('');
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch(`/api/super-admin/festivals/${encodeURIComponent(festivalId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not update status.');
      await loadFestivals();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  const handleToggleThemeBuilderAccess = async (fest: FestivalConsoleRecord) => {
    if (!currentUser || togglingBuilderFestId) return;
    const nextEnabled = !fest.themeBuilderEnabled;
    setError('');
    setSuccessMsg('');
    setTogglingBuilderFestId(fest.id);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch(`/api/super-admin/festivals/${encodeURIComponent(fest.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ themeBuilderEnabled: nextEnabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not update Theme Builder access.');
      setFestivals(prev =>
        prev.map(f => (f.id === fest.id ? { ...f, themeBuilderEnabled: nextEnabled } : f))
      );
      setPrimaryFestival(prev =>
        prev && prev.id === fest.id ? { ...prev, themeBuilderEnabled: nextEnabled } : prev
      );
      setSuccessMsg(
        `Fest Admin Theme Builder ${nextEnabled ? 'enabled' : 'disabled'} for "${fest.name}".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update Theme Builder access.');
    } finally {
      setTogglingBuilderFestId(null);
    }
  };

  const handleDownloadBackup = async (targetFestival?: FestivalConsoleRecord) => {
    if (!currentUser) return;
    setError('');
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const query = targetFestival ? `?festivalId=${encodeURIComponent(targetFestival.id)}` : '';
      const res = await fetch(`/api/super-admin/backup${query}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const pkg = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(pkg.error || 'Backup export failed.');
      const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = targetFestival
        ? `festival-backup-${targetFestival.slug}-${new Date().toISOString().slice(0, 10)}.json`
        : `platform-registry-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setSuccessMsg(
        targetFestival
          ? `Downloaded full backup for "${targetFestival.name}".`
          : 'Downloaded platform backup.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup export failed.');
    }
  };

  if (authChecking) {
    return (
      <div
        className={`${styles.landingRoot} ${styles.heroCanvas} min-h-screen text-[#1E1B4B] flex items-center justify-center gap-2.5 text-sm font-medium`}
      >
        <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5]" />
        <span>Verifying Super Admin access...</span>
      </div>
    );
  }

  return (
    <div className={`${styles.landingRoot} ${styles.heroCanvas} relative min-h-screen text-[#0F172A] overflow-x-hidden`}>
      {/* Subtle background grid & light accents matching landing page */}
      <div className={`${styles.subtleGrid} pointer-events-none absolute inset-0 opacity-50`} aria-hidden="true" />
      <div className={styles.prismRayOne} aria-hidden="true" />
      <div className={styles.prismRayTwo} aria-hidden="true" />

      <header className="sticky top-0 z-30 border-b border-[#C7D2FE] bg-[#F8FAFF]/90 backdrop-blur-md shadow-[0_6px_24px_-12px_rgba(79,70,229,0.2)]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <Link
              href="/"
              className="inline-flex items-center shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
              aria-label="FESTIO Home"
            >
              <FestioLogo variant="icon" size="md" />
            </Link>
            <span className="h-7 w-px bg-[#CBD5E1] hidden sm:block" aria-hidden="true" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#0F172A]">
                  Super Admin Console
                </h1>
                <span className="hidden md:inline-flex items-center gap-1 rounded-full bg-[#E0E7FF] border border-[#C7D2FE] px-2.5 py-0.5 text-[11px] font-semibold text-[#3730A3]">
                  <ShieldCheck className="h-3 w-3 text-[#4F46E5]" aria-hidden="true" />
                  Chief Administrator
                </span>
              </div>
              <p className="text-xs text-[#475569]">
                Chief Administrator · Single-Festival Control
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAuditLogsOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 rounded-xl border border-[#C7D2FE] bg-white hover:bg-[#E0E7FF] px-3 text-xs font-semibold text-[#1E1B4B] transition-colors cursor-pointer"
            >
              <History className="h-3.5 w-3.5 text-[#7C3AED]" />
              <span>Audit Logs</span>
            </button>
            <button
              type="button"
              onClick={() => handleDownloadBackup()}
              className="inline-flex items-center gap-1.5 h-9 rounded-xl border border-[#C7D2FE] bg-white hover:bg-[#E0E7FF] px-3 text-xs font-semibold text-[#1E1B4B] transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-[#4F46E5]" />
              <span>Platform Backup</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutSupabase().then(() => router.replace('/login'))}
              className="inline-flex items-center gap-1.5 h-9 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] hover:bg-[#FFE4E6] px-3 text-xs font-semibold text-[#9F1239] transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 py-8 space-y-6">
        {(() => {
          const allFests: FestivalConsoleRecord[] = [
            ...(primaryFestival && !festivals.some(f => f.isLegacyRoot || f.id === 'default')
              ? [primaryFestival]
              : []),
            ...festivals,
          ];
          const activeCount = allFests.filter(f => f.status === 'ACTIVE').length;
          const draftOrArchivedCount = allFests.filter(f => f.status !== 'ACTIVE').length;
          const totalTeams = allFests.reduce((sum, f) => sum + (f.stats?.teams || 0), 0);
          const totalParticipants = allFests.reduce((sum, f) => sum + (f.stats?.participants || 0), 0);
          const totalCompetitions = allFests.reduce((sum, f) => sum + (f.stats?.competitions || 0), 0);
          const totalPublished = allFests.reduce((sum, f) => sum + (f.stats?.publishedResults || 0), 0);

          return (
            <section className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
              <div className="rounded-2xl border border-[#C7D2FE] bg-[#F5F7FF]/95 p-4 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.28)]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#4338CA]">Chief Administrator</p>
                <p className="mt-1.5 truncate text-xs sm:text-sm font-bold text-[#0F172A]">
                  {currentUser?.email || 'Super Admin'}
                </p>
                <Link
                  href="/login"
                  className="mt-1 inline-block text-[11px] font-mono font-semibold text-[#4F46E5] hover:underline"
                >
                  Login URL: /login
                </Link>
              </div>
              <div className="rounded-2xl border border-[#A7F3D0] bg-[#ECFDF8]/95 p-4 shadow-[0_12px_28px_-20px_rgba(13,148,136,0.25)]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">Festivals</p>
                <p className="mt-1 text-xl font-bold text-[#065F46] tabular-nums">
                  {activeCount} <span className="text-xs font-semibold text-[#0F766E]">Active</span>
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-[#047857]">
                  {draftOrArchivedCount} Draft / Archived
                </p>
              </div>
              <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB]/95 p-4 shadow-[0_12px_28px_-20px_rgba(245,158,11,0.25)]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#B45309]">Teams &amp; Participants</p>
                <p className="mt-1 text-xl font-bold text-[#92400E] tabular-nums">
                  {totalParticipants}
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-[#B45309]">
                  Across {totalTeams} Teams
                </p>
              </div>
              <div className="rounded-2xl border border-[#DDD6FE] bg-[#F5F3FF]/95 p-4 shadow-[0_12px_28px_-20px_rgba(124,58,237,0.25)]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#6D28D9]">Events &amp; Results</p>
                <p className="mt-1 text-xl font-bold text-[#5B21B6] tabular-nums">
                  {totalCompetitions}
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-[#6D28D9]">
                  {totalPublished} Published Results
                </p>
              </div>
            </section>
          );
        })()}

        {error && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-[#FECDD3] bg-[#FFF1F2] p-4 text-xs text-[#9F1239] shadow-xs">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#F43F5E]" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] p-4 text-xs text-[#065F46] shadow-xs">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#0D9488]" />
              <span className="font-medium">{successMsg}</span>
            </div>
          </div>
        )}

        <section className="space-y-4">
          {(() => {
            const visibleFestivals: FestivalConsoleRecord[] = [
              ...(primaryFestival && !festivals.some(f => f.isLegacyRoot || f.id === 'default')
                ? [primaryFestival]
                : []),
              ...festivals,
            ];

            const normalizedSearch = searchQuery.trim().toLowerCase();
            const filteredFestivals = visibleFestivals.filter((fest) => {
              if (statusFilter !== 'ALL' && fest.status !== statusFilter) return false;
              if (!normalizedSearch) return true;
              const hay = [
                fest.name,
                fest.slug,
                fest.year,
                fest.adminEmail,
                fest.profile?.institutionName,
              ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
              return hay.includes(normalizedSearch);
            });

            const managingFest = managingFestId
              ? visibleFestivals.find((f) => f.id === managingFestId) || null
              : null;

            return (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-sm font-bold text-[#0F172A]">
                      Festivals
                    </h2>
                    <span className="inline-flex items-center justify-center rounded-full bg-[#E0E7FF] border border-[#C7D2FE] px-2.5 py-0.5 text-xs font-bold text-[#3730A3] tabular-nums">
                      {filteredFestivals.length}
                      {filteredFestivals.length !== visibleFestivals.length
                        ? ` / ${visibleFestivals.length}`
                        : ''}
                    </span>
                    {loadingList && <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5]" />}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search name, slug, admin..."
                        className="h-9 w-52 sm:w-60 rounded-xl border border-[#C7D2FE] bg-white pl-8 pr-3 text-xs text-[#0F172A] placeholder-[#94A3B8] focus:border-[#4F46E5] focus:outline-none"
                      />
                    </div>
                    <div className="inline-flex items-center rounded-xl border border-[#C7D2FE] bg-white p-0.5">
                      {(['ALL', 'ACTIVE', 'DRAFT', 'ARCHIVED'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setStatusFilter(st)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                            statusFilter === st
                              ? 'bg-[#4F46E5] text-white'
                              : 'text-[#475569] hover:text-[#0F172A]'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {visibleFestivals.length === 0 && !loadingList ? (
                  <div className="rounded-3xl border border-dashed border-[#C7D2FE] bg-[#F8FAFF]/90 p-10 text-center shadow-xs">
                    <p className="text-sm font-semibold text-[#0F172A]">Primary festival not initialized yet.</p>
                    <p className="mt-1 text-xs text-[#475569]">
                      Check your Supabase primary festival record or refresh the console.
                    </p>
                  </div>
                ) : filteredFestivals.length === 0 ? (
                  <div className="rounded-3xl border border-dashed border-[#C7D2FE] bg-[#F8FAFF]/90 p-8 text-center shadow-xs">
                    <p className="text-sm font-semibold text-[#0F172A]">No festivals match your filter.</p>
                    <p className="mt-1 text-xs text-[#475569]">
                      Try clearing the search query or switching status filter to ALL.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filteredFestivals.map((fest) => {
                      const isPrimaryRoot = true;
                      const publicHref = '/public';
                      const loginHref = '/login';
                      const adminHref = '/admin';
                      const adminDisabled = Boolean(fest.adminInfo?.disabled);
                      const adminEmail = fest.adminInfo?.email || fest.adminEmail;
                      return (
                        <div
                          key={fest.id}
                          className="rounded-3xl border border-[#C7D2FE] bg-[#F8FAFF]/95 backdrop-blur-xs p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-[0_14px_34px_-22px_rgba(79,70,229,0.22)] hover:border-[#818CF8] transition-all"
                        >
                          <div className="space-y-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-base font-bold text-[#0F172A] truncate">{fest.name}</h3>
                                  {isPrimaryRoot && (
                                    <span className="rounded-full bg-[#E0E7FF] border border-[#C7D2FE] px-2.5 py-0.5 text-[10px] font-bold text-[#3730A3]">
                                      Primary Festival
                                    </span>
                                  )}
                                </div>
                                {fest.profile?.institutionName && fest.profile.institutionName !== fest.name && (
                                  <p className="text-xs font-medium text-[#334155] mt-0.5 truncate">
                                    {fest.profile.institutionName}
                                  </p>
                                )}
                                <p className="text-xs text-[#475569] mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <span>
                                    URL:{' '}
                                    <code className="rounded bg-[#EEF2FF] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#4338CA]">
                                      {publicHref}
                                    </code>
                                  </span>
                                  <span>
                                    · Login:{' '}
                                    <Link
                                      href={loginHref}
                                      className="rounded bg-[#ECFDF5] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#065F46] hover:underline"
                                    >
                                      {loginHref}
                                    </Link>
                                  </span>
                                  <span>
                                    · Year: <span className="font-semibold text-[#1E293B]">{fest.year}</span>
                                  </span>
                                </p>
                              </div>
                              <span
                                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                                  fest.status === 'ACTIVE'
                                    ? 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]'
                                    : fest.status === 'DRAFT'
                                      ? 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]'
                                      : 'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]'
                                }`}
                              >
                                {fest.status}
                              </span>
                            </div>

                            {/* Live Mini-Stats Row */}
                            <div className="grid grid-cols-4 gap-2 rounded-2xl border border-[#DCE4F7] bg-white/90 px-3 py-2.5 text-center">
                              <div>
                                <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">Teams</p>
                                <p className="text-sm font-bold text-[#0F172A] tabular-nums">{fest.stats?.teams ?? 0}</p>
                              </div>
                              <div>
                                <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">Students</p>
                                <p className="text-sm font-bold text-[#0F172A] tabular-nums">{fest.stats?.participants ?? 0}</p>
                              </div>
                              <div>
                                <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">Events</p>
                                <p className="text-sm font-bold text-[#0F172A] tabular-nums">{fest.stats?.competitions ?? 0}</p>
                              </div>
                              <div>
                                <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">Results</p>
                                <p className="text-sm font-bold text-[#065F46] tabular-nums">
                                  {fest.stats?.publishedResults ?? 0}/{fest.stats?.results ?? 0}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              {adminEmail ? (
                                <p className="inline-flex items-center gap-1.5 text-[#475569] min-w-0">
                                  <Users className="h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />
                                  <span className="truncate">Admin: {adminEmail}</span>
                                  <span
                                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                      adminDisabled
                                        ? 'bg-[#FFF1F2] text-[#9F1239]'
                                        : 'bg-[#ECFDF5] text-[#065F46]'
                                    }`}
                                  >
                                    {adminDisabled ? 'SUSPENDED' : 'ACTIVE'}
                                  </span>
                                </p>
                              ) : (
                                <p className="inline-flex items-center gap-1.5 text-[#B45309] font-medium">
                                  <Users className="h-3.5 w-3.5 shrink-0" />
                                  <span>No Festival Admin assigned</span>
                                </p>
                              )}
                              {typeof fest.adminInfo?.teamManagerCount === 'number' && (
                                <span className="text-[11px] font-medium text-[#64748B]">
                                  {fest.adminInfo.teamManagerCount} Team Mgrs
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-3.5 border-t border-[#DCE4F7]">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setManagingFestId(fest.id)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#4F46E5] to-[#2563EB] hover:from-[#4338CA] hover:to-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-all cursor-pointer"
                              >
                                <SlidersHorizontal className="h-3.5 w-3.5" />
                                <span>Manage Fest</span>
                              </button>
                              <Link
                                href={publicHref}
                                className="inline-flex items-center gap-1 rounded-xl border border-[#C7D2FE] bg-white hover:bg-[#E0E7FF] px-2.5 py-1.5 text-xs font-semibold text-[#1E1B4B] transition-colors"
                              >
                                <Globe className="h-3.5 w-3.5 text-[#4F46E5]" />
                                <span>Public Site</span>
                                <ExternalLink className="h-3 w-3 opacity-70" />
                              </Link>
                              <Link
                                href={adminHref}
                                className="inline-flex items-center gap-1 rounded-xl bg-[#EEF2FF] border border-[#818CF8]/50 hover:bg-[#E0E7FF] px-2.5 py-1.5 text-xs font-semibold text-[#3730A3] transition-colors"
                              >
                                <Settings className="h-3.5 w-3.5 text-[#4F46E5]" />
                                <span>Control Admin</span>
                              </Link>
                              <Link
                                href={`/super-admin/festivals/${encodeURIComponent(fest.id)}/theme-builder`}
                                className="inline-flex items-center gap-1 rounded-xl bg-[#FFFBEB] border border-[#FCD34D] hover:bg-[#FEF3C7] px-2.5 py-1.5 text-xs font-semibold text-[#B45309] transition-colors"
                              >
                                <Palette className="h-3.5 w-3.5 text-[#D97706]" />
                                <span>Theme Builder</span>
                              </Link>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={Boolean(fest.themeBuilderEnabled)}
                                aria-label={`Fest Admin Theme Builder access for ${fest.name}`}
                                disabled={togglingBuilderFestId === fest.id}
                                onClick={() => handleToggleThemeBuilderAccess(fest)}
                                title={
                                  fest.themeBuilderEnabled
                                    ? 'Fest Admin can access Theme Builder. Click to disable.'
                                    : 'Fest Admin cannot access Theme Builder. Click to enable.'
                                }
                                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                                  fest.themeBuilderEnabled
                                    ? 'border-[#34D399] bg-[#ECFDF5] text-[#065F46] hover:bg-[#D1FAE5]'
                                    : 'border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F1F5F9]'
                                }`}
                              >
                                {togglingBuilderFestId === fest.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <span
                                    aria-hidden="true"
                                    className={`inline-flex h-3.5 w-6 items-center rounded-full p-0.5 transition-colors ${
                                      fest.themeBuilderEnabled ? 'bg-[#10B981] justify-end' : 'bg-[#CBD5E1] justify-start'
                                    }`}
                                  >
                                    <span className="h-2.5 w-2.5 rounded-full bg-white shadow-xs" />
                                  </span>
                                )}
                                <span>
                                  Admin Builder: {fest.themeBuilderEnabled ? 'ON' : 'OFF'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadBackup(fest)}
                                className="inline-flex items-center gap-1 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] hover:bg-[#D1FAE5] px-2.5 py-1.5 text-xs font-semibold text-[#065F46] transition-colors cursor-pointer"
                              >
                                <Download className="h-3.5 w-3.5 text-[#0D9488]" />
                                <span>Backup</span>
                              </button>
                            </div>

                            <select
                              aria-label={`Status for ${fest.name}`}
                              value={fest.status}
                              onChange={(e) =>
                                handleStatusChange(fest.id, e.target.value as 'ACTIVE' | 'DRAFT' | 'ARCHIVED')
                              }
                              className="rounded-xl border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
                            >
                              <option value="ACTIVE">ACTIVE</option>
                              <option value="DRAFT">DRAFT</option>
                              <option value="ARCHIVED">ARCHIVED</option>
                            </select>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {managingFest && (
                  <ManageFestDrawer
                    key={managingFest.id}
                    festival={managingFest}
                    allFestivals={visibleFestivals}
                    currentUser={currentUser}
                    onClose={() => setManagingFestId(null)}
                    onUpdated={async (msg) => {
                      if (msg) setSuccessMsg(msg);
                      if (currentUser) await loadFestivals();
                    }}
                    onDeleted={async (msg) => {
                      setManagingFestId(null);
                      setSuccessMsg(msg);
                      if (currentUser) await loadFestivals();
                    }}
                    onDownloadBackup={handleDownloadBackup}
                  />
                )}

                {auditLogsOpen && (
                  <AuditLogsDrawer
                    open={auditLogsOpen}
                    currentUser={currentUser}
                    onClose={() => setAuditLogsOpen(false)}
                  />
                )}
              </>
            );
          })()}
        </section>
      </main>
    </div>
  );
}
