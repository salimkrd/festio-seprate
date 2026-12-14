'use client';

import React, { useEffect, useState } from 'react';
import { useFest } from '@/context/FestContext';
import { getFestivalStatus, type FestivalStatus } from '@/domain/festivalSettings';

export function FestivalLogo({ size = 36, className = '' }: { size?: number; className?: string }) {
  const { theme, themeSyncState } = useFest();
  const url = theme.logoUrl?.trim() || '';
  const [failed, setFailed] = useState<'proxy' | 'direct' | null>(null);
  useEffect(() => { setFailed(null); }, [url]);
  const initials = theme.festivalName.trim().charAt(0).toUpperCase() || 'F';
  if (themeSyncState === 'loading' && !url) {
    return <span aria-hidden="true" className={'shrink-0 animate-pulse rounded-lg bg-slate-200 ' + className}
      style={{ width: size, height: size }} />;
  }
  if (url && failed !== 'direct') {
    // Same-origin proxy first: avoids hotlink protection and external image restrictions.
    // If this provider does not support the format, retry the saved direct URL.
    const proxyParams = new URLSearchParams({ v: url.slice(-64) });
    const proxySource = '/api/festival/logo?' + proxyParams.toString();
    const source = failed === 'proxy' ? url : proxySource;
    return <img key={url + ':' + (failed || '')} src={source} alt={theme.festivalName + ' logo'}
      onError={() => setFailed(failed === 'proxy' ? 'direct' : 'proxy')} loading="eager"
      className={'shrink-0 object-contain rounded-lg bg-white ' + className}
      style={{ width: size, height: size }} />;
  }
  return <span role="img" aria-label={theme.festivalName + ' logo placeholder'}
    className={'shrink-0 rounded-lg bg-[#2563EB] text-white flex items-center justify-center font-bold ' + className}
    style={{ width: size, height: size, fontSize: Math.max(12, Math.round(size * 0.4)) }}>{initials}</span>;
}

/** Date-based status shared by all portals; recalculated after Indian midnight. */
export function FestivalStatusBadge({ className = '' }: { className?: string }) {
  const { theme, themeSyncState } = useFest();
  const [status, setStatus] = useState<FestivalStatus>({ phase: 'UNCONFIGURED', label: 'DATES NOT SET' });
  useEffect(() => {
    if (themeSyncState !== 'ready') return;
    const refresh = () => setStatus(getFestivalStatus(theme));
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => window.clearInterval(timer);
  }, [themeSyncState, theme.festivalStartDate, theme.festivalEndDate]);
  if (themeSyncState === 'loading') {
    return <span aria-live="polite" className={'inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-blue-700 ' + className}>SYNCING SETTINGS</span>;
  }
  if (themeSyncState === 'error') {
    return <span role="status" className={'inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-amber-800 ' + className}>SETTINGS UNAVAILABLE</span>;
  }
  const live = status.phase === 'LIVE';
  const upcoming = status.phase === 'UPCOMING';
  const style = live ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
    upcoming ? 'bg-blue-50 text-blue-700 border-blue-200' :
    'bg-slate-100 text-slate-600 border-slate-200';
  return <span data-testid="festival-live-status" aria-live="polite"
    className={'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ' + style + ' ' + className}>
    {live && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
    {status.label}
  </span>;
}
