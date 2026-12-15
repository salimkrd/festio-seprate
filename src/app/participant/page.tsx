'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, Award, CalendarDays, CheckCircle2, Clock3, CloudCheck, DoorOpen, IdCard, LoaderCircle, LogOut, Medal, RefreshCw, Trophy, Users2 } from 'lucide-react';
import { ParticipantProfileEditor } from '@/components/domain/ParticipantProfileEditor';
import { DigitalIdCard } from '@/components/domain/DigitalIdCard';
import { ParticipantPhoto } from '@/components/domain/ParticipantPhoto';
import { useFest } from '@/context/FestContext';
import { FestivalLogo, FestivalStatusBadge } from '@/components/domain/FestivalBrand';
import { FestioPlatformBadge } from '@/components/brand/FestioLogo';
import { collectThemeFontNames, syncFestivalFontLinks } from '@/domain/festivalFonts';
import {
  buildThemeCssVariables,
  isLightSurfaceTheme,
  resolveEffectiveEnabledLocales,
} from '@/domain/publicI18n';
import type { Participant } from '@/types/fest';
import './participant-portal.css';

type Profile = Pick<Participant, 'id' | 'bib' | 'name' | 'place' | 'teamId' | 'teamName' | 'teamCode' | 'categoryName' | 'categoryId' | 'classGrade' | 'photoUrl' | 'idStatus' | 'email' | 'phone' | 'remarks'>;
type Entry = {
  registrationId: string; name: string; code: string; type: 'SOLO' | 'GROUP';
  mode: 'STAGE' | 'OFF_STAGE' | null; date: string; timeSlot: string;
  stageName: string; registrationStatus: string; groupName?: string;
  scheduleStatus: 'SCHEDULED' | 'LIVE' | 'COMPLETED';
  codeLetter?: string | null;
  published: boolean; score: number | null; grade: string | null;
  position: number | null; individualPoints: number; groupTeamPoints: number;
};
type PortalData = { profile: Profile; events: Entry[]; summary: {
  competitions: number; soloEvents: number; groupEvents: number; individualPoints: number
} };

export default function ParticipantDashboard() {
  const router = useRouter();
  const { theme, themeSyncState, activeLocale, portalUrls, scopedHeaders } = useFest();
  const [data, setData] = useState<PortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [idOpen, setIdOpen] = useState(false);
  const requestInFlight = useRef(false);
  const hasLoadedOnce = useRef(false);

  const cssVars = useMemo(() => buildThemeCssVariables(theme), [theme]);
  const isLightSurface = useMemo(() => isLightSurfaceTheme(theme), [theme]);
  const enabledLocales = useMemo(() => resolveEffectiveEnabledLocales(theme), [theme]);
  const themeFontsKey = useMemo(() => collectThemeFontNames(theme).join('|'), [theme]);

  useEffect(() => {
    syncFestivalFontLinks(enabledLocales, themeFontsKey);
  }, [enabledLocales, themeFontsKey]);

  const portalThemeStyle = useMemo<React.CSSProperties>(
    () =>
      ({
        ...cssVars,
        fontFamily:
          activeLocale === 'ar'
            ? `${cssVars['--fest-body-font'] || "'Sora', sans-serif"}, 'Noto Sans Arabic'`
            : activeLocale === 'ml'
              ? `${cssVars['--fest-body-font'] || "'Sora', sans-serif"}, 'Noto Sans Malayalam'`
              : cssVars['--fest-body-font'] || "'Sora', sans-serif",
      }) as React.CSSProperties,
    [cssVars, activeLocale]
  );
  const surfaceMode = isLightSurface ? 'light' : 'dark';

  const refresh = useCallback(async () => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    if (hasLoadedOnce.current) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetch('/api/participant/me', {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: scopedHeaders({ Accept: 'application/json' })
      });
      if (res.status === 401) {
        setData(null);
        hasLoadedOnce.current = false;
        setError('');
        router.replace(portalUrls.participantLogin);
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not load dashboard.');
      if (!json.profile || !Array.isArray(json.events) || !json.summary) {
        throw new Error('The participant dashboard returned incomplete data. Please retry.');
      }
      setData(json);
      hasLoadedOnce.current = true;
      setLastSyncedAt(new Date());
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load participant details.');
    } finally {
      requestInFlight.current = false;
    setLoading(false);
    setRefreshing(false);
  }
}, [router, portalUrls.participantLogin, scopedHeaders]);

  useEffect(() => { void refresh(); }, [refresh]);

  // Participant data stays behind the authenticated API. Refresh on focus and
  // periodically so new registrations and published results appear without reload.
  useEffect(() => {
    let lastSyncedMs = Date.now();
    const refreshWhenVisible = (force = false) => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (!force && now - lastSyncedMs < 25_000) return;
      lastSyncedMs = now;
      void refresh();
    };
    const onFocusOrVisible = () => refreshWhenVisible(false);
    const interval = window.setInterval(() => refreshWhenVisible(true), 60_000);
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [refresh]);

  const logout = async () => {
    if (logoutLoading) return;
    setLogoutLoading(true);
    try {
      const response = await fetch('/api/participant/logout', { method: 'POST', credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error('Unable to end the session. Please try again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to end the session.');
      setLogoutLoading(false);
      return;
    }
    setData(null);
    router.replace(portalUrls.participantLogin);
    router.refresh();
  };

  if (loading) return (
    <div className="participant-portal min-h-screen px-4 py-8" data-surface-mode={surfaceMode} style={portalThemeStyle}>
      <div className="mx-auto max-w-6xl animate-pulse space-y-5">
        <div className="participant-portal__card h-[68px]" />
        <div className="participant-portal__card h-44" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map(item => <div key={item} className="participant-portal__card h-28" />)}</div>
        <div className="participant-portal__card h-64" />
        <p className="participant-portal__muted text-center text-xs font-semibold">Loading your Participant Portal…</p>
      </div>
    </div>
  );
  if (!data) return (
    <div className="participant-portal min-h-screen flex items-center justify-center p-5" data-surface-mode={surfaceMode} style={portalThemeStyle}>
      <div className="participant-portal__card p-7 max-w-md w-full space-y-4 text-center">
        <h1 className="font-extrabold text-xl">Participant Portal</h1>
        <p className="text-sm text-rose-500">{error || 'Your session has expired. Please sign in again.'}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => { setLoading(true); void refresh(); }}
            className="participant-portal__btn-outline text-sm font-bold px-4 py-2">Retry</button>
          <Link
            href={portalUrls.participantLogin}
            className="participant-portal__btn-primary text-sm font-bold px-4 py-2"
          >
            Sign In
          </Link>
        </div>
      </div>
    </div>
  );

  const { profile, events, summary } = data;
  const cardParticipant: Participant = {
    ...profile, email: '', phone: '', dob: '', remarks: '',
    registeredEventIds: events.map(e => e.registrationId)
  };
  const summaryCards = [
    { label: 'My Competitions', value: summary.competitions, icon: Trophy },
    { label: 'Individual Competitions', value: summary.soloEvents, icon: Medal },
    { label: 'Group Competitions', value: summary.groupEvents, icon: Users2 },
    { label: 'My Official Points', value: summary.individualPoints, icon: Award }
  ];

  return (
    <div className="participant-portal min-h-screen flex flex-col" data-surface-mode={surfaceMode} style={portalThemeStyle}>
      <header className="participant-portal__header sticky top-0 z-30 shadow-xs backdrop-blur-md">
        <div className="mx-auto flex min-h-[68px] max-w-7xl items-center justify-between gap-2 px-3 sm:min-h-[76px] sm:gap-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <FestivalLogo size={38} />
            <div className="min-w-0">
              <span className="block truncate text-sm font-extrabold sm:text-base"><span className="festival-name">{theme.festivalName || (themeSyncState === 'loading' ? 'Loading festival…' : 'Festival name unavailable')}</span></span>
              <span className="participant-portal__kicker block text-[11px] font-bold uppercase tracking-[0.12em]">Participant Dashboard</span>
            </div>
          </div>
          <div className="hidden shrink-0 sm:block"><FestivalStatusBadge className="participant-portal__status" /></div>
          <button type="button" onClick={() => void logout()} disabled={logoutLoading}
            className="participant-portal__btn-outline inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-bold disabled:cursor-wait disabled:opacity-60 sm:px-3.5">
            {logoutLoading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}<span>{logoutLoading ? 'Signing out…' : 'Logout'}</span>
          </button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 space-y-5 px-3 py-5 sm:space-y-6 sm:px-6 sm:py-7 lg:px-8">
        {error && <div role="alert" className="participant-portal__badge-pending flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-xs leading-5 sm:px-4"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>Could not refresh the latest portal data. Showing the last successfully loaded information. {error}</span></div>}
        <section className="participant-portal__card flex flex-col gap-4 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-5 sm:p-6 lg:p-7">
          <ParticipantPhoto
            photoUrl={profile.photoUrl}
            name={profile.name}
            shape="rounded"
            size="lg"
            className="shrink-0 border border-current/15 shadow-xs"
          />
          <div className="min-w-0 flex-1 basis-56">
            <p className="participant-portal__accent-text text-xs font-bold uppercase tracking-widest">My Participant Profile</p>
            <h1 className="mt-1 break-words text-xl font-extrabold tracking-tight sm:text-2xl">{profile.name}</h1>
            <p className="participant-portal__muted mt-1 break-words text-sm">{profile.teamName} ({profile.teamCode}) · {profile.categoryName}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-semibold sm:text-xs">
              <span className="participant-portal__chip max-w-full break-all px-2.5 py-1.5">ID: {profile.id}</span>
              <span className="participant-portal__chip max-w-full break-words px-2.5 py-1.5">Chest No: {profile.bib}</span>
              <span className="participant-portal__chip max-w-full break-words px-2.5 py-1.5">Place: {profile.place || 'Not added'}</span>
              <span className="participant-portal__chip max-w-full break-words px-2.5 py-1.5">Class: {profile.classGrade || '—'}</span>
            </div>
          </div>
          <div className="grid w-full grid-cols-1 gap-2 sm:ml-auto sm:w-auto sm:min-w-[190px] sm:shrink-0">
            <ParticipantProfileEditor participantId={profile.id} profile={profile} onSaved={refresh} />
            <button type="button" onClick={() => setIdOpen(true)}
              className="participant-portal__btn-primary inline-flex min-h-11 w-full items-center justify-center gap-2 px-4 py-3 text-center text-sm font-bold">
              <IdCard className="h-5 w-5 shrink-0" /> <span className="min-w-0 break-words leading-snug">My Digital ID Card</span>
            </button>
          </div>
        </section>

        <section aria-label="Participant summary" className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2 xl:grid-cols-4 sm:gap-4">
          {summaryCards.map(({ label, value, icon: Icon }) => (
            <div key={label} className="participant-portal__card min-w-0 p-3.5 sm:p-5">
              <div className="participant-portal__icon-tile w-9 h-9 flex items-center justify-center mb-3"><Icon className="w-5 h-5" /></div>
              <p className="text-2xl font-black tabular-nums sm:text-3xl">{value}</p>
              <p className="participant-portal__muted text-xs font-medium mt-1">{label}</p>
            </div>
          ))}
        </section>

        <div className="participant-portal__notice flex items-start gap-3 px-4 py-3.5 sm:px-5 sm:py-4">
          <CheckCircle2 className="participant-portal__accent-text w-5 h-5 shrink-0" />
          <p className="text-xs leading-relaxed">
            Individual points come from <strong>published Individual results only</strong>.
            Group competition awards count toward the team championship and never increase your individual points.
            Unpublished results remain confidential.
          </p>
        </div>

        <section className="participant-portal__card overflow-hidden">
          <div className="participant-portal__card-head flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="min-w-0">
              <h2 className="text-lg font-extrabold">My Competitions &amp; Results</h2>
              <p className="participant-portal__muted text-xs mt-1">Events assigned to your participant record; published grades and awarded points are shown here.</p>
            </div>
            <div className="flex w-full shrink-0 flex-col gap-1.5 sm:w-auto sm:items-end">
              <button type="button" onClick={() => void refresh()} disabled={refreshing}
                className="participant-portal__btn-outline inline-flex min-h-10 w-full items-center justify-center gap-2 px-3.5 py-2 text-xs font-bold disabled:cursor-wait disabled:opacity-60 sm:w-auto">
                {refreshing ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                {refreshing ? 'Refreshing…' : 'Refresh Portal'}
              </button>
              <span className="participant-portal__muted inline-flex items-center gap-1.5 text-[10px]">
                <CloudCheck className="participant-portal__points h-3.5 w-3.5" />
                {lastSyncedAt ? 'Updated at ' + lastSyncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · Auto-sync on' : 'Connecting to your latest data…'}
              </span>
            </div>
          </div>
          {events.length ? (
            <div className="participant-portal__divider">
              {events.map(event => {
                const isCompleted = event.scheduleStatus === 'COMPLETED' || event.published;
                return (
                <article key={event.registrationId} className="flex flex-col gap-3.5 p-4 sm:gap-4 sm:p-5 md:flex-row md:items-center md:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap gap-2 items-center">
                      <span className="participant-portal__accent-text text-xs font-mono font-bold">{event.code}</span>
                      <span className={'text-[10px] font-bold px-2 py-1 rounded-full ' +
                        (event.type === 'SOLO' ? 'participant-portal__badge-accent' : 'participant-portal__badge-secondary')}>
                        {event.type === 'SOLO' ? 'Individual' : 'Group · Team points only'}
                      </span>
                      <span className="participant-portal__chip text-[10px] font-semibold !rounded-full px-2 py-1">
                        {event.mode === 'STAGE' ? 'STAGE' : event.mode === 'OFF_STAGE' ? 'OFF STAGE' : 'UNCLASSIFIED'}
                      </span>
                      <span className={'text-[10px] font-bold rounded-full px-2 py-1 ' + (
                        event.scheduleStatus === 'LIVE' ? 'participant-portal__badge-live' :
                        event.scheduleStatus === 'COMPLETED' ? 'participant-portal__badge-completed' :
                        'participant-portal__chip'
                      )}>
                        {event.scheduleStatus}
                      </span>
                      {isCompleted && event.codeLetter && (
                        <span
                          data-testid="participant-code-letter-badge"
                          className="participant-portal__badge-accent inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold"
                        >
                          <span>Code Letter:</span>
                          <span className="font-mono font-black">{event.codeLetter}</span>
                        </span>
                      )}
                    </div>
                    <h3 className="break-words font-bold mt-2">{event.name}</h3>
                    {event.groupName && <p className="participant-portal__muted text-xs mt-0.5">{event.groupName}</p>}
                    <div className="participant-portal__muted text-xs mt-2 flex flex-wrap gap-x-4 gap-y-1">
                      {event.date && <span className="flex items-center gap-1"><CalendarDays className="participant-portal__accent-text w-3.5 h-3.5 shrink-0" /> {event.date}</span>}
                      {event.timeSlot && <span className="flex items-center gap-1"><Clock3 className="participant-portal__points w-3.5 h-3.5 shrink-0" /> {event.timeSlot}</span>}
                      {event.stageName && <span className="flex items-center gap-1"><DoorOpen className="participant-portal__accent-text w-3.5 h-3.5 shrink-0" /> {event.stageName}</span>}
                    </div>
                  </div>
                  <div className="participant-portal__chip shrink-0 p-3 md:!bg-transparent md:!border-0 md:p-0 md:text-right">
                    {event.published ? (
                      <>
                        <p className="text-sm font-black">Grade {event.grade || '—'}</p>
                        <p className="participant-portal__muted text-xs mt-0.5">
                          {event.position ? 'Position #' + event.position : 'No Prize'}
                        </p>
                        <p className="participant-portal__points text-sm font-bold mt-1">
                          +{event.type === 'SOLO' ? event.individualPoints : event.groupTeamPoints} {event.type === 'SOLO' ? 'individual pts' : 'team pts'}
                        </p>
                      </>
                    ) : (
                      <span className="participant-portal__badge-pending inline-flex max-w-full items-center text-xs font-semibold px-3 py-2 rounded-xl">
                        {event.registrationStatus === 'APPROVED' ? 'Result Not Published' : 'Registration Pending'}
                      </span>
                    )}
                  </div>
                </article>
                );
              })}
            </div>
          ) : (
            <div className="participant-portal__muted px-4 py-12 text-center text-sm sm:py-14">
              No registrations are linked to this Participant ID yet. Contact your Team Manager.
            </div>
          )}
        </section>
        <p className="participant-portal__muted px-3 pb-1 text-center text-[11px] leading-5 sm:text-xs">This is a read-only participant workspace. Competition registration is managed by the authorized Team Manager.</p>
        <div className="print:hidden pb-4 flex justify-center">
          <FestioPlatformBadge tone={surfaceMode} compact />
        </div>
      </main>
      <DigitalIdCard participant={cardParticipant} isOpen={idOpen} onClose={() => setIdOpen(false)} authMode="participant" />
    </div>
  );
}
