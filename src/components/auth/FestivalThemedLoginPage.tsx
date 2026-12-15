'use client';

import '@/app/public/public.css';
import '@/app/participant/login/participant-login.css';
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Eye, EyeOff, LogIn } from 'lucide-react';
import { useFest } from '@/context/FestContext';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { FestivalLogo, FestivalStatusBadge } from '@/components/domain/FestivalBrand';
import { FestioPlatformBadge } from '@/components/brand/FestioLogo';
import { useStandaloneApp } from '@/components/pwa/useStandaloneApp';
import { collectThemeFontNames, syncFestivalFontLinks } from '@/domain/festivalFonts';
import {
  buildThemeCssVariables,
  isLightSurfaceTheme,
  resolveEffectiveEnabledLocales,
} from '@/domain/publicI18n';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getSupabaseAccessToken, signOutSupabase } from '@/lib/supabase/clientAuth';
import { resolveActiveStaffDestination } from '@/lib/activeSessionRedirect';

export function FestivalThemedLoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    theme,
    localizedTheme,
    themeSyncState,
    activeLocale,
    isRtl,
    portalUrls,
    setCurrentTeamUser,
  } = useFest();
  const isStandalone = useStandaloneApp();
  const standaloneVars = useMemo(() => buildThemeCssVariables(theme), [theme]);
  const enabledLocales = useMemo(() => resolveEffectiveEnabledLocales(theme), [theme]);
  const themeFontsKey = useMemo(() => collectThemeFontNames(theme).join('|'), [theme]);

  useEffect(() => {
    if (isStandalone) {
      syncFestivalFontLinks(enabledLocales, themeFontsKey);
    }
  }, [isStandalone, enabledLocales, themeFontsKey]);

  const [email, setEmail] = useState(() => searchParams.get('email') || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(() =>
    searchParams.get('error') === 'disabled'
      ? 'Access denied: Your account or team contingent is currently disabled by administration.'
      : ''
  );
  const [notice] = useState(() => {
    const onboarding = searchParams.get('onboarding');
    if (onboarding === 'true' || onboarding === 'complete') {
      return 'Your Team Manager account is active. Sign in with your email and password to open your Team Portal.';
    }
    return '';
  });

  const festivalName =
    localizedTheme.festivalName?.trim() ||
    theme.festivalName?.trim() ||
    (themeSyncState === 'loading' ? 'Loading festival…' : 'Festival Portal');
  const institutionName =
    localizedTheme.institutionName?.trim() ||
    theme.institutionName?.trim() ||
    'Official organizer & team portal';
  const festivalYear = localizedTheme.year?.trim() || theme.year?.trim() || '';

  useEffect(() => {
    if (searchParams.get('error')) return;
    let active = true;
    resolveActiveStaffDestination().then((destination) => {
      if (active && destination) {
        router.replace(destination);
      }
    });
    return () => {
      active = false;
    };
  }, [router, searchParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please enter your email and password.');
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError('Authentication service is currently unavailable.');
      return;
    }

    setSubmitting(true);
    try {
      const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (signInError || !signInData.session) {
        const msg = signInError?.message || 'Sign-in failed. Please try again.';
        setError(
          msg.toLowerCase().includes('invalid')
            ? 'Invalid email or password.'
            : msg.toLowerCase().includes('banned') || msg.toLowerCase().includes('disabled')
              ? 'This account has been disabled by administration.'
              : msg
        );
        setSubmitting(false);
        return;
      }

      const initialAccessToken = signInData.session.access_token;

      const verifyRequest = async (token: string) =>
        fetch('/api/auth/staff-login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({}),
        });

      let res = await verifyRequest(initialAccessToken);
      let data = await res.json().catch(() => ({}));

      if (res.ok && data.needsTokenRefresh) {
        const refreshedToken = await getSupabaseAccessToken(true);
        if (refreshedToken) {
          res = await verifyRequest(refreshedToken);
          data = await res.json().catch(() => ({}));
        }
      }

      if (!res.ok || !data.success || typeof data.redirectUrl !== 'string') {
        await signOutSupabase();
        setCurrentTeamUser(null);
        setError(data.error || 'Access denied: Unable to verify authorization.');
        setSubmitting(false);
        return;
      }

      if (data.role === 'TEAM_MANAGER' && data.team) {
        setCurrentTeamUser(data.team);
        try {
          localStorage.setItem('fest_current_team_user_v2', JSON.stringify(data.team));
        } catch {
          // ignore storage error
        }
      } else {
        setCurrentTeamUser(null);
        try {
          localStorage.removeItem('fest_current_team_user_v2');
        } catch {
          // ignore storage error
        }
      }

      router.replace(data.redirectUrl);
      router.refresh();
    } catch (authErr: unknown) {
      await signOutSupabase().catch(() => {});
      setError(authErr instanceof Error ? authErr.message : 'Sign-in failed. Please try again.');
      setSubmitting(false);
    }
  };

  const isLightSurface = isLightSurfaceTheme(theme);

  const loginSection = (
      <section
        className="participant-login"
        data-standalone={isStandalone ? 'true' : undefined}
        data-surface-mode={isLightSurface ? 'light' : 'dark'}
        aria-labelledby="staff-login-title"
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
            <p className="participant-login__kicker">Organizer &amp; Team Portal</p>
            <h1 id="staff-login-title" className="participant-login__title">
              Sign in to your {festivalName}
            </h1>
            <p className="participant-login__subtitle">
              Sign in with your Festival Admin or Team Manager email and password.
            </p>

            {notice && (
              <p role="status" className="participant-login__notice">
                {notice}
              </p>
            )}

            <form className="participant-login__form" onSubmit={handleSubmit}>
              <div className="participant-login__field">
                <label htmlFor="fest-login-email" className="participant-login__label">
                  Email Address
                </label>
                <input
                  id="fest-login-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@festival.com"
                  disabled={submitting}
                  className="participant-login__input"
                />
              </div>

              <div className="participant-login__field">
                <label htmlFor="fest-login-password" className="participant-login__label">
                  Password
                </label>
                <div className="participant-login__pw-wrap">
                  <input
                    id="fest-login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    disabled={submitting}
                    className="participant-login__input participant-login__input--pw"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="participant-login__pw-toggle"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                  </button>
                </div>
              </div>

              {error && (
                <p role="alert" className="participant-login__error">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={!email.trim() || !password || submitting}
                className="participant-login__submit"
              >
                {submitting ? (
                  <span className="participant-login__spinner" aria-hidden="true" />
                ) : (
                  <LogIn aria-hidden="true" size={16} />
                )}
                <span>{submitting ? 'Verifying...' : 'Sign In'}</span>
              </button>

              <p className="participant-login__security-note">
                Authorized festival administrators and team managers are routed automatically to their workspace.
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
    <PublicLayout fullBleed allowDraftAccess>
      {loginSection}
    </PublicLayout>
  );
}
