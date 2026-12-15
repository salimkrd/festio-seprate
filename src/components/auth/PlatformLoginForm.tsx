'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Loader2,
  ArrowLeft,
  LogIn,
} from 'lucide-react';
import { useFest } from '@/context/FestContext';
import { FestioLogo } from '@/components/brand/FestioLogo';
import { WhatsAppEnquiryButton } from '@/components/brand/WhatsAppEnquiryButton';
import { useStandaloneApp } from '@/components/pwa/useStandaloneApp';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getSupabaseAccessToken, signOutSupabase } from '@/lib/supabase/clientAuth';
import { resolveActiveStaffDestination } from '@/lib/activeSessionRedirect';
import styles from '@/components/landing/landing.module.css';

export function PlatformLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setCurrentTeamUser, theme, localizedTheme } = useFest();
  const isStandalone = useStandaloneApp();

  const [email, setEmail] = useState(() => searchParams.get('email') || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [needsSuperAdminSetup, setNeedsSuperAdminSetup] = useState(false);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      const brandLabel = localizedTheme.festivalName.trim() || theme.siteTitle?.trim() || 'FESTIO';
      document.title = `Sign In | ${brandLabel}`;
    }
  }, [localizedTheme.festivalName, theme.siteTitle]);

  useEffect(() => {
    let active = true;
    fetch('/api/super-admin/bootstrap', { cache: 'no-store' })
      .then(res => res.json())
      .then(data => {
        if (active && data && data.initialized === false) {
          setNeedsSuperAdminSetup(true);
        }
      })
      .catch(() => {
        // ignore check failure on offline login screen
      });
    return () => {
      active = false;
    };
  }, []);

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

  useEffect(() => {
    const emailParam = searchParams.get('email');
    const onboardingParam = searchParams.get('onboarding');
    const errorParam = searchParams.get('error');

    if (emailParam && !email) {
      setEmail(emailParam);
    }
    if (onboardingParam === 'true' || onboardingParam === 'complete') {
      setNotice('Your Team Manager account is active. Sign in with your email and password to open your Team Portal.');
    }
    if (errorParam === 'disabled') {
      setError('Access denied: Your account or team contingent is currently disabled by administration.');
    }
  }, [searchParams, email]);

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
      const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (signInErr || !signInData.session?.access_token) {
        const msg = signInErr?.message || 'Sign-in failed. Please try again.';
        if (msg.toLowerCase().includes('invalid login credentials')) {
          setError('Invalid email or password.');
        } else if (msg.toLowerCase().includes('disabled') || msg.toLowerCase().includes('banned')) {
          setError('This account has been disabled by administration.');
        } else {
          setError(msg);
        }
        setSubmitting(false);
        return;
      }

      const verifyRequest = async (token: string) =>
        fetch('/api/auth/staff-login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({}),
        });

      let res = await verifyRequest(signInData.session.access_token);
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
      await signOutSupabase();
      setError(authErr instanceof Error ? authErr.message : 'Sign-in failed. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <div className={`${styles.landingRoot} ${styles.heroCanvas} relative min-h-screen flex flex-col overflow-hidden`}>
      {/* Subtle grid & volumetric prism rays matching landing page */}
      <div className={`${styles.subtleGrid} pointer-events-none absolute inset-0 opacity-60`} aria-hidden="true" />
      <div className={styles.prismRayOne} aria-hidden="true" />
      <div className={styles.prismRayTwo} aria-hidden="true" />

      {/* Ambient drifting colorful sparkles */}
      <span
        className={`${styles.sparkleDot} h-2.5 w-2.5 bg-[#6366F1]/45 top-20 left-[10%]`}
        aria-hidden="true"
      />
      <span
        className={`${styles.sparkleDot} h-2 w-2 bg-[#14B8A6]/55 top-40 right-[14%]`}
        style={{ animationDelay: '1.3s' }}
        aria-hidden="true"
      />
      <span
        className={`${styles.sparkleDot} h-3 w-3 bg-[#F59E0B]/45 bottom-24 left-[18%]`}
        style={{ animationDelay: '2.4s' }}
        aria-hidden="true"
      />
      <span
        className={`${styles.sparkleDot} h-2 w-2 bg-[#EC4899]/40 bottom-32 right-[18%]`}
        style={{ animationDelay: '0.8s' }}
        aria-hidden="true"
      />

      {/* Minimal top header (browser website only; omitted in installed standalone app) */}
      {!isStandalone && (
        <header className="relative z-10 w-full border-b border-[#DCE4F7]/80 bg-[#F8FAFF]/75 backdrop-blur-md">
          <div className="mx-auto max-w-6xl px-3.5 sm:px-8 h-[68px] flex items-center justify-between gap-2 sm:gap-4">
            <Link
              href="/"
              className="inline-flex items-center min-w-0 overflow-hidden rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
              aria-label="FESTIO Home"
            >
              <FestioLogo variant="horizontal" size="md" showProductName />
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 h-9 px-3 sm:px-3.5 rounded-xl border border-[#C7D2FE] bg-white/90 text-xs font-semibold text-[#1E1B4B] hover:bg-[#E0E7FF] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back</span>
            </Link>
          </div>
        </header>
      )}

      {/* Focused Login Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="relative w-full max-w-md rounded-3xl border border-[#C7D2FE] bg-[#F8FAFF]/95 backdrop-blur-md p-7 sm:p-8 shadow-[0_24px_60px_-24px_rgba(79,70,229,0.28)] overflow-hidden">
          <div
            className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-[#4F46E5] via-[#14B8A6] to-[#F59E0B]"
            aria-hidden="true"
          />

          {isStandalone && (
            <div className="mb-4 pt-1 flex items-center justify-between gap-3">
              <FestioLogo variant="horizontal" size="sm" showProductName />
            </div>
          )}

          <div className="flex items-center justify-between gap-3 mb-5 pt-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E0E7FF] border border-[#C7D2FE] px-3 py-1 text-[11px] font-semibold text-[#3730A3]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#4F46E5]" aria-hidden="true" />
              <span>Unified Portal Login</span>
            </span>
          </div>

          <div className="mb-6">
            <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
              Festival Platform{' '}
              <span className="bg-gradient-to-r from-[#4F46E5] via-[#2563EB] to-[#0D9488] bg-clip-text text-transparent">
                Sign In
              </span>
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-[#475569]">
              Sign in with your email and password to access your portal.
            </p>
          </div>

          {needsSuperAdminSetup && (
            <div className="mb-4 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-xs text-[#92400E] space-y-2">
              <p className="font-bold text-[#92400E]">
                No Super Admin account is configured in this database yet.
              </p>
              <p className="text-[11px] text-[#B45309]">
                Initial setup is required (or the local emulator restarted with an empty database). Create your Super Admin login first:
              </p>
              <Link
                href="/super-admin/setup"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F59E0B] hover:bg-[#D97706] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors"
              >
                <span>Set Up Super Admin Account</span>
              </Link>
            </div>
          )}

          {notice && (
            <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] p-3.5 text-xs text-[#065F46]">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#0D9488]" aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-[#FECDD3] bg-[#FFF1F2] p-3.5 text-xs text-[#9F1239]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#F43F5E]" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="platform-login-email" className="block text-xs font-semibold text-[#1E293B] mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="platform-login-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@festival.com"
                  className="w-full rounded-xl border border-[#CBD5E1] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8] focus:border-[#4F46E5] focus:ring-2 focus:ring-[#4F46E5]/15 focus:outline-none transition-all"
                  disabled={submitting}
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="platform-login-password" className="block text-xs font-semibold text-[#1E293B] mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="platform-login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-[#CBD5E1] bg-white pl-10 pr-10 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8] focus:border-[#4F46E5] focus:ring-2 focus:ring-[#4F46E5]/15 focus:outline-none transition-all"
                  disabled={submitting}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(prev => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#4F46E5] transition-colors"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-xl bg-gradient-to-r from-[#4F46E5] to-[#2563EB] hover:from-[#4338CA] hover:to-[#1D4ED8] disabled:opacity-60 px-5 text-sm font-semibold text-white shadow-[0_12px_28px_-10px_rgba(79,70,229,0.55)] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] focus-visible:ring-offset-2"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
              <span>{submitting ? 'Verifying...' : 'Sign In'}</span>
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#DCE4F7] space-y-2.5">
            <p className="text-xs text-[#475569] text-center">
              Need a new festival portal or login assistance?
            </p>
            <WhatsAppEnquiryButton
              variant="subtle"
              label="WhatsApp Enquiry"
              className="w-full h-10 rounded-xl"
            />
          </div>
        </div>
      </main>
    </div>
  );
}
