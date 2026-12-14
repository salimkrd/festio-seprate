'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  LayoutDashboard,
  Users,
  ClipboardCheck,
  Award,
  LogOut,
  Trophy,
  FileDown,
} from 'lucide-react';
import { useFest } from '@/context/FestContext';
import { FestivalLogo, FestivalStatusBadge } from '@/components/domain/FestivalBrand';
import { FestioPlatformBadge } from '@/components/brand/FestioLogo';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getSupabaseAccessToken, signOutSupabase } from '@/lib/supabase/clientAuth';
import type { User } from '@supabase/supabase-js';
import { resolveFestivalLoginUrl } from '@/lib/authRoutes';

interface TeamLayoutProps {
  children: React.ReactNode;
}

export const TeamLayout: React.FC<TeamLayoutProps> = ({ children }) => {
  const pathname = usePathname();
  const router = useRouter();
  const { currentTeamUser, teams, setCurrentTeamUser, theme, themeSyncState, portalUrls } = useFest();
  const [authChecking, setAuthChecking] = React.useState(true);
  const [verifiedRole, setVerifiedRole] = React.useState<string | null>(null);
  const loginRedirectRoute = resolveFestivalLoginUrl();
  const disabledLoginRoute = resolveFestivalLoginUrl(undefined, { error: 'disabled' });

  const matchedTeam = currentTeamUser
    ? teams.find((candidate) => candidate.id === currentTeamUser.id) || currentTeamUser
    : null;
  const team =
    matchedTeam || (verifiedRole === 'ADMIN' || verifiedRole === 'SUPER_ADMIN' ? teams[0] || null : null);

  React.useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setAuthChecking(false);
      router.replace(loginRedirectRoute);
      return;
    }

    let active = true;
    const verifyTeamUser = async (user: User | null) => {
      if (!active) return;
      if (!user) {
        setCurrentTeamUser(null);
        setVerifiedRole(null);
        setAuthChecking(false);
        router.replace(loginRedirectRoute);
        return;
      }

      try {
        const token = await getSupabaseAccessToken();
        if (!token) {
          await signOutSupabase();
          if (!active) return;
          setCurrentTeamUser(null);
          setVerifiedRole(null);
          setAuthChecking(false);
          router.replace(loginRedirectRoute);
          return;
        }

        const role = String(user.app_metadata?.role || '').toUpperCase();
        const teamId = typeof user.app_metadata?.teamId === 'string' ? user.app_metadata.teamId : undefined;

        if (role !== 'TEAM_MANAGER' && role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
          await signOutSupabase();
          if (!active) return;
          setCurrentTeamUser(null);
          setVerifiedRole(null);
          setAuthChecking(false);
          router.replace(loginRedirectRoute);
          return;
        }

        if (role === 'TEAM_MANAGER') {
          if (currentTeamUser && teamId && currentTeamUser.id !== teamId) {
            await signOutSupabase();
            if (!active) return;
            setCurrentTeamUser(null);
            setAuthChecking(false);
            router.replace(loginRedirectRoute);
            return;
          }

          if (!currentTeamUser || currentTeamUser.id !== teamId) {
            const verifyRes = await fetch('/api/auth/staff-login', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({}),
            });
            const verifyData = await verifyRes.json().catch(() => ({}));
            if (!verifyRes.ok || !verifyData.success || !verifyData.team) {
              await signOutSupabase();
              if (!active) return;
              setCurrentTeamUser(null);
              setAuthChecking(false);
              const errMsg = String(verifyData.error || '');
              router.replace(
                errMsg.toLowerCase().includes('disabled') ? disabledLoginRoute : loginRedirectRoute
              );
              return;
            }
            if (!active) return;
            setCurrentTeamUser(verifyData.team);
          } else if (
            currentTeamUser.portalAccess === false ||
            (currentTeamUser as { status?: string }).status === 'DISABLED'
          ) {
            await signOutSupabase();
            if (!active) return;
            setCurrentTeamUser(null);
            setAuthChecking(false);
            router.replace(disabledLoginRoute);
            return;
          }
        }

        if (!active) return;
        setVerifiedRole(role);
        setAuthChecking(false);
      } catch (err) {
        console.warn('[TeamLayout] Token check error:', err);
        if (!active) return;
        setAuthChecking(false);
      }
    };

    void supabase.auth.getUser().then(({ data }) => {
      void verifyTeamUser(data.user ?? null);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      void verifyTeamUser(session?.user ?? null);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [currentTeamUser, router, setCurrentTeamUser, loginRedirectRoute, disabledLoginRoute]);

  const teamBase = portalUrls.teamPortal;
  const teamNavItems = [
    { name: 'Team Dashboard', href: teamBase, icon: LayoutDashboard },
    { name: 'My Participants', href: `${teamBase}/participants`, icon: Users },
    { name: 'Competition Registration', href: `${teamBase}/registration`, icon: ClipboardCheck },
    { name: 'Team Results & Standings', href: `${teamBase}/results`, icon: Award },
    { name: 'Export Page', href: `${teamBase}/export`, icon: FileDown },
  ];

  if (authChecking || !team) {
    return (
      <div className="festio-workspace-canvas min-h-screen flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-[#4F46E5] border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="text-xs text-[#475569] font-semibold">Loading Team Contingent Workspace...</p>
          <FestioPlatformBadge compact />
        </div>
      </div>
    );
  }

  return (
    <div className="festio-workspace-canvas flex min-h-dvh flex-col print:block print:min-h-0 print:bg-none print:bg-white">
      <header className="festio-app-header print:hidden sticky top-0 z-30 border-b border-[#DCE4F7] bg-white/90 shadow-xs shadow-indigo-950/[0.03] backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8">
          <div className="flex min-h-16 items-center justify-between gap-3 py-2.5 sm:min-h-[4.25rem]">
            <div className="flex min-w-0 items-center gap-3">
              <div className="relative shrink-0">
                <FestivalLogo size={42} className="rounded-xl" />
                <span
                  className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full border-2 border-white shadow-xs"
                  style={{ backgroundColor: team.color || '#4F46E5' }}
                />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#4F46E5]">
                  Team contingent workspace
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="festival-name truncate text-sm font-extrabold tracking-tight text-[#1E1B4B] sm:text-base">
                    {theme.festivalName || (themeSyncState === 'loading' ? 'Loading festival…' : 'Festival name unavailable')}
                  </span>
                  <span
                    className="rounded-md border px-2 py-0.5 text-[11px] font-bold"
                    style={{
                      backgroundColor: `${team.color || '#4F46E5'}14`,
                      borderColor: `${team.color || '#4F46E5'}33`,
                      color: team.color || '#4F46E5',
                    }}
                  >
                    {team.code}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <FestivalStatusBadge className="hidden md:inline-flex" />

              <div className="hidden items-center gap-3 rounded-xl border border-[#DCE4F7] bg-[#F8FAFF] px-3 py-2 text-xs lg:flex">
                <div className="flex items-center gap-1.5">
                  <Trophy className="h-3.5 w-3.5 text-[#F59E0B]" />
                  <span className="text-[#475569]">Rank</span>
                  <span className="font-bold text-[#1E1B4B]">#{team.rank || 1}</span>
                </div>
                <span className="h-4 w-px bg-[#DCE4F7]" />
                <div>
                  <span className="text-[#475569]">Points</span>
                  <span className="ml-1.5 font-bold text-[#4F46E5]">{team.totalPoints ?? 0}</span>
                </div>
              </div>

              <span className="hidden sm:inline-block max-w-44 truncate rounded-xl border border-[#DCE4F7] bg-white px-3 py-2 text-xs font-semibold text-[#1E1B4B]">
                {team.name} ({team.code})
              </span>

              {verifiedRole === 'SUPER_ADMIN' && (
                <Link
                  href="/super-admin"
                  aria-label="Return to Super Admin"
                  title="Return to Super Admin"
                  className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] px-2.5 py-1.5 text-xs font-semibold text-[#4338CA] transition hover:border-[#A5B4FC] hover:bg-[#E0E7FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] sm:px-3"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Return to Super Admin</span>
                </Link>
              )}

              <button
                type="button"
                onClick={async () => {
                  await signOutSupabase();
                  setCurrentTeamUser(null);
                  router.push(loginRedirectRoute);
                }}
                aria-label="Sign out of Team Workspace"
                title="Sign out of Team Workspace"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DCE4F7] bg-white text-[#475569] transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>

          <nav aria-label="Team Manager navigation" className="-mx-3 flex items-center gap-1 overflow-x-auto border-t border-[#EEF2FF] px-3 sm:mx-0 sm:px-0">
            {teamNavItems.map((item) => {
              const isActive = pathname === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex min-h-12 shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-xs font-semibold whitespace-nowrap transition-colors sm:px-4 ${
                    isActive
                      ? 'border-[#4F46E5] bg-[#EEF2FF]/75 text-[#4F46E5]'
                      : 'border-transparent text-[#475569] hover:border-[#C7D2FE] hover:bg-[#F8FAFF] hover:text-[#1E1B4B]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.name}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="festio-app-main mx-auto w-full max-w-7xl flex-1 px-3 py-5 sm:px-6 sm:py-7 lg:px-8 lg:py-8 print:m-0 print:max-w-none print:p-0">
        {children}
      </main>
      <footer className="print:hidden border-t border-[#DCE4F7] bg-white/80 backdrop-blur-sm">
        <div className="mx-auto max-w-7xl px-3 py-3 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569]">
          <span className="truncate font-medium">
            {team.name} · {theme.festivalName || 'Team Contingent Portal'}
          </span>
          <FestioPlatformBadge compact />
        </div>
      </footer>
    </div>
  );
};
