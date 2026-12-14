'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldCheck, Mail, Lock, User, KeyRound, Loader2, AlertCircle, CheckCircle2, ArrowLeft } from 'lucide-react';
import { FestioLogo } from '@/components/brand/FestioLogo';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import styles from '@/components/landing/landing.module.css';

export default function SuperAdminSetupPage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [requiresSecret, setRequiresSecret] = useState(false);
  const [displayName, setDisplayName] = useState('Platform Super Admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = 'Super Admin Setup | FESTIO — Festival Management Suite';
    }
  }, []);

  useEffect(() => {
    fetch('/api/super-admin/bootstrap', { cache: 'no-store' })
      .then(res => res.json())
      .then(data => {
        setInitialized(Boolean(data.initialized));
        setRequiresSecret(Boolean(data.requiresSecret));
      })
      .catch(() => {
        setError('Unable to check Super Admin initialization status.');
      })
      .finally(() => setChecking(false));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || initialized) return;
    setError('');
    setSuccess('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/super-admin/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName,
          email,
          password,
          ...(requiresSecret ? { bootstrapSecret } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Super Admin setup failed.');
      }

      const supabase = getSupabaseBrowserClient();
      if (supabase) {
        await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
      }

      setSuccess(`Super Admin "${data.email}" created! Redirecting to /super-admin...`);
      setTimeout(() => {
        router.replace('/super-admin');
        router.refresh();
      }, 600);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete Super Admin setup.');
      setSubmitting(false);
    }
  };

  if (checking) {
    return (
      <div
        className={`${styles.landingRoot} ${styles.heroCanvas} min-h-screen text-[#1E1B4B] flex items-center justify-center gap-2.5 text-sm font-medium`}
      >
        <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5]" />
        <span>Checking Super Admin setup status...</span>
      </div>
    );
  }

  return (
    <div className={`${styles.landingRoot} ${styles.heroCanvas} relative min-h-screen flex flex-col overflow-hidden`}>
      <div className={`${styles.subtleGrid} pointer-events-none absolute inset-0 opacity-60`} aria-hidden="true" />
      <div className={styles.prismRayOne} aria-hidden="true" />
      <div className={styles.prismRayTwo} aria-hidden="true" />

      <span className={`${styles.sparkleDot} h-2.5 w-2.5 bg-[#6366F1]/45 top-20 left-[12%]`} aria-hidden="true" />
      <span
        className={`${styles.sparkleDot} h-2 w-2 bg-[#14B8A6]/55 top-36 right-[14%]`}
        style={{ animationDelay: '1.2s' }}
        aria-hidden="true"
      />
      <span
        className={`${styles.sparkleDot} h-2.5 w-2.5 bg-[#F59E0B]/45 bottom-24 left-[20%]`}
        style={{ animationDelay: '2.1s' }}
        aria-hidden="true"
      />

      <header className="relative z-10 w-full border-b border-[#DCE4F7]/80 bg-[#F8FAFF]/75 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-5 sm:px-8 h-[68px] flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center whitespace-nowrap shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
            aria-label="FESTIO Home"
          >
            <FestioLogo variant="horizontal" size="md" showProductName />
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-[#C7D2FE] bg-white/90 text-xs font-semibold text-[#1E1B4B] hover:bg-[#E0E7FF] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Login</span>
          </Link>
        </div>
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="relative w-full max-w-md rounded-3xl border border-[#C7D2FE] bg-[#F8FAFF]/95 backdrop-blur-md p-7 sm:p-8 shadow-[0_24px_60px_-24px_rgba(79,70,229,0.28)] overflow-hidden">
          <div
            className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-[#4F46E5] via-[#14B8A6] to-[#F59E0B]"
            aria-hidden="true"
          />

          <div className="flex items-center gap-3.5 mb-6 pt-1">
            <div className="h-11 w-11 rounded-2xl bg-gradient-to-br from-[#4F46E5] to-[#2563EB] flex items-center justify-center shadow-[0_10px_22px_-10px_rgba(79,70,229,0.6)] shrink-0">
              <ShieldCheck className="h-5 w-5 text-white" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-[#0F172A]">Super Admin Setup</h1>
              <p className="text-xs text-[#475569]">One-time main platform administrator registration</p>
            </div>
          </div>

          {initialized ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-xs leading-relaxed text-[#92400E]">
                A Super Administrator has already been configured for this installation. Initial setup is permanently locked.
              </div>
              <Link
                href="/login"
                className="flex w-full items-center justify-center h-11 rounded-xl bg-gradient-to-r from-[#4F46E5] to-[#2563EB] hover:from-[#4338CA] hover:to-[#1D4ED8] px-4 text-sm font-semibold text-white shadow-[0_12px_28px_-10px_rgba(79,70,229,0.55)] transition-all"
              >
                Go to Platform Login
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#FECDD3] bg-[#FFF1F2] p-3.5 text-xs text-[#9F1239]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#F43F5E]" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}
              {success && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] p-3.5 text-xs text-[#065F46]">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#0D9488]" aria-hidden="true" />
                  <span>{success}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1.5">Super Admin Name</label>
                <div className="relative">
                  <User className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8] focus:border-[#4F46E5] focus:ring-2 focus:ring-[#4F46E5]/15 focus:outline-none transition-all"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1.5">Main Super Admin Email</label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="superadmin@yourdomain.com"
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8] focus:border-[#4F46E5] focus:ring-2 focus:ring-[#4F46E5]/15 focus:outline-none transition-all"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1.5">Main Password (min 8 chars)</label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create strong main password"
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8] focus:border-[#4F46E5] focus:ring-2 focus:ring-[#4F46E5]/15 focus:outline-none transition-all"
                  />
                </div>
              </div>

              {requiresSecret && (
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1.5">Bootstrap Secret</label>
                  <div className="relative">
                    <KeyRound className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      type="password"
                      required
                      value={bootstrapSecret}
                      onChange={(e) => setBootstrapSecret(e.target.value)}
                      placeholder="SUPER_ADMIN_BOOTSTRAP_SECRET"
                      className="w-full rounded-xl border border-[#CBD5E1] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8] focus:border-[#4F46E5] focus:ring-2 focus:ring-[#4F46E5]/15 focus:outline-none transition-all"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-xl bg-gradient-to-r from-[#4F46E5] to-[#2563EB] hover:from-[#4338CA] hover:to-[#1D4ED8] disabled:opacity-60 px-5 text-sm font-semibold text-white shadow-[0_12px_28px_-10px_rgba(79,70,229,0.55)] transition-all cursor-pointer"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{submitting ? 'Creating Super Admin...' : 'Create Main Super Admin'}</span>
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
