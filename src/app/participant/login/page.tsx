'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, LogIn } from 'lucide-react';
import { useFest } from '@/context/FestContext';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { PublicPageDisabledState } from '@/components/layout/PublicPageDisabledState';
import { FestivalLogo, FestivalStatusBadge } from '@/components/domain/FestivalBrand';
import { FestioPlatformBadge } from '@/components/brand/FestioLogo';
import { useStandaloneApp } from '@/components/pwa/useStandaloneApp';
import { collectThemeFontNames, syncFestivalFontLinks } from '@/domain/festivalFonts';
import {
  buildThemeCssVariables,
  isLightSurfaceTheme,
  isPublicPageVisible,
  resolveEffectiveEnabledLocales,
} from '@/domain/publicI18n';
import { resolveActiveParticipantDestination } from '@/lib/activeSessionRedirect';
import '@/app/public/public.css';
import './participant-login.css';

export default function ParticipantLoginPage() {
  const router = useRouter();
  const { theme, localizedTheme, themeSyncState, activeLocale, isRtl, portalUrls, scopedHeaders } = useFest();
  const isStandalone = useStandaloneApp();
  const [bib, setBib] = useState('');
  const [dob, setDob] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const standaloneVars = useMemo(() => buildThemeCssVariables(theme), [theme]);
  const enabledLocales = useMemo(() => resolveEffectiveEnabledLocales(theme), [theme]);
  const themeFontsKey = useMemo(() => collectThemeFontNames(theme).join('|'), [theme]);

  useEffect(() => {
    if (isStandalone) {
      syncFestivalFontLinks(enabledLocales, themeFontsKey);
    }
  }, [isStandalone, enabledLocales, themeFontsKey]);

  useEffect(() => {
    let active = true;
    resolveActiveParticipantDestination(scopedHeaders()).then((isAuthenticated) => {
      if (active && isAuthenticated) {
        router.replace(portalUrls.participantPortal);
      }
    });
    return () => {
      active = false;
    };
  }, [router, portalUrls.participantPortal, scopedHeaders]);

  const festivalName =
    localizedTheme.festivalName?.trim() ||
    theme.festivalName?.trim() ||
    (themeSyncState === 'loading' ? 'Loading festival…' : 'Festival Portal');
  const institutionName =
    localizedTheme.institutionName?.trim() ||
    theme.institutionName?.trim() ||
    'Official participant portal';
  const festivalYear = localizedTheme.year?.trim() || theme.year?.trim() || '';

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/participant/login', {
        method: 'POST',
        headers: scopedHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({ bib: bib.trim(), dob }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Sign in failed.');
      router.replace(portalUrls.participantPortal);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const isLightSurface = isLightSurfaceTheme(theme);

  if (!isPublicPageVisible(theme, 'participantLogin')) {
    if (isStandalone) {
      return (
        <main
          dir={isRtl ? 'rtl' : 'ltr'}
          lang={activeLocale}
          style={standaloneVars as React.CSSProperties}
        >
          <section
            className="participant-login"
            data-standalone="true"
            data-surface-mode={isLightSurface ? 'light' : 'dark'}
            aria-labelledby="participant-login-disabled-title"
          >
            <div className="participant-login__card">
              <div className="participant-login__body">
                <p className="participant-login__kicker">Participant Portal</p>
                <h1 id="participant-login-disabled-title" className="participant-login__title">
                  Participant Portal Login Unavailable
                </h1>
                <p className="participant-login__subtitle">
                  Participant sign-in is currently turned off by the festival administrator.
                </p>
              </div>
            </div>
          </section>
        </main>
      );
    }
    return (
      <PublicLayout>
        <PublicPageDisabledState
          title="Participant Portal Login Unavailable"
          description="Participant sign-in is currently turned off by the festival administrator."
        />
      </PublicLayout>
    );
  }

  const loginSection = (
      <section
        className="participant-login"
        data-standalone={isStandalone ? 'true' : undefined}
        data-surface-mode={isLightSurface ? 'light' : 'dark'}
        aria-labelledby="participant-login-title"
      >
        <div className="participant-login__card">
          <div className="participant-login__card-top">
            <div className="participant-login__brand-group">
              <FestivalLogo size={40} className="participant-login__festival-logo" />
              <div className="participant-login__brand-text">
                <p className="participant-login__brand-title festival-name">{festivalName}</p>
                <p className="participant-login__brand-sub">
                  {[institutionName, festivalYear].filter(Boolean).join(' · ')}
                </p>
              </div>
            </div>
            <FestivalStatusBadge className="participant-login__status" />
          </div>

          <div className="participant-login__body">
            <p className="participant-login__kicker">Participant Portal</p>
            <h1 id="participant-login-title" className="participant-login__title">
              Sign in to your {festivalName}
            </h1>
            <p className="participant-login__subtitle">
              Use the chest number on your badge and your date of birth.
            </p>

            <form className="participant-login__form" onSubmit={handleLogin}>
              <div className="participant-login__field">
                <label htmlFor="participant-bib" className="participant-login__label">
                  Chest Number
                </label>
                <input
                  id="participant-bib"
                  name="bib"
                  type="text"
                  required
                  inputMode="numeric"
                  autoComplete="username"
                  maxLength={10}
                  value={bib}
                  onChange={(e) => setBib(e.target.value)}
                  placeholder="e.g. 1042 or #1042"
                  className="participant-login__input"
                />
                <p className="participant-login__field-help">
                  Both 1042 and #1042 work.
                </p>
              </div>

              <div className="participant-login__field">
                <label htmlFor="participant-dob" className="participant-login__label">
                  Date of Birth
                </label>
                <input
                  id="participant-dob"
                  name="dob"
                  type="date"
                  required
                  autoComplete="bday"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="participant-login__input"
                />
              </div>

              {error && (
                <p role="alert" className="participant-login__error">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={!bib.trim() || !dob || submitting}
                className="participant-login__submit"
              >
                {submitting ? (
                  <span className="participant-login__spinner" aria-hidden="true" />
                ) : (
                  <LogIn aria-hidden="true" size={16} />
                )}
                <span>{submitting ? 'Signing In…' : 'Sign In'}</span>
              </button>

              <p className="participant-login__security-note">
                Your details stay private and only display records belonging to your badge. Contact your Team Manager if your details need correction.
              </p>
            </form>
          </div>
        </div>

        {!isStandalone && (
          <Link href={portalUrls.publicHome} className="participant-login__back-link">
            <ArrowLeft aria-hidden="true" size={14} />
            <span>Back to the festival</span>
          </Link>
        )}

        <div className="relative z-10 mt-5 flex justify-center">
          <FestioPlatformBadge tone={isLightSurface ? 'light' : 'dark'} compact />
        </div>
      </section>
  );

  if (isStandalone) {
    return (
      <main
        dir={isRtl ? 'rtl' : 'ltr'}
        lang={activeLocale}
        style={standaloneVars as React.CSSProperties}
      >
        {loginSection}
      </main>
    );
  }

  return (
    <PublicLayout fullBleed>
      {loginSection}
    </PublicLayout>
  );
}
