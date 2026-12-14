'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  LayoutDashboard,
  Layers,
  Users2,
  Trophy,
  UserCheck,
  ClipboardList,
  DoorOpen,
  Edit3,
  Award,
  MapPin,
  CalendarDays,
  Image as ImageIcon,
  FileDown,
  ExternalLink,
  Menu,
  X,
  Sparkles,
  LogOut,
  LoaderCircle,
  ChevronRight,
  Palette,
} from 'lucide-react';
import { useFest } from '@/context/FestContext';
import { FestivalLogo, FestivalStatusBadge } from '@/components/domain/FestivalBrand';
import { FestioPlatformBadge } from '@/components/brand/FestioLogo';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getSupabaseAccessToken, signOutSupabase } from '@/lib/supabase/clientAuth';
import type { User } from '@supabase/supabase-js';
import { resolveFestivalLoginUrl } from '@/lib/authRoutes';

interface AdminLayoutProps {
  children: React.ReactNode;
}

export const AdminLayout: React.FC<AdminLayoutProps> = ({ children }) => {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, themeSyncState, festival, portalUrls } = useFest();
  const loginRedirectRoute = resolveFestivalLoginUrl();
  const adminBase = portalUrls.adminDashboard;

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [authorizedUser, setAuthorizedUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<'SUPER_ADMIN' | 'ADMIN' | 'GREEN_ROOM_STAFF' | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [signingOut, setSigningOut] = useState(false);
  const [themeBuilderEnabledFromControls, setThemeBuilderEnabledFromControls] = useState<boolean | null>(null);
  const effectiveThemeBuilderEnabled =
    Boolean(authorizedUser) && (userRole === 'ADMIN' || userRole === 'SUPER_ADMIN')
      ? themeBuilderEnabledFromControls ?? Boolean(festival?.themeBuilderEnabled)
      : false;

  const navGroups = useMemo(() => [
    {
      label: 'Workspace',
      items: [
        { name: 'Dashboard', href: adminBase, icon: LayoutDashboard },
      ],
    },
    {
      label: 'Festival setup',
      items: [
        { name: 'Categories', href: `${adminBase}/categories`, icon: Layers },
        { name: 'Teams', href: `${adminBase}/teams`, icon: Users2 },
        { name: 'Competitions', href: `${adminBase}/competitions`, icon: Trophy },
        { name: 'Participants', href: `${adminBase}/participants`, icon: UserCheck },
        { name: 'Registration', href: `${adminBase}/registration`, icon: ClipboardList },
      ],
    },
    {
      label: 'Live operations',
      items: [
        { name: 'Green Room', href: portalUrls.greenRoomPortal, icon: DoorOpen },
        { name: 'Mark Entry', href: `${adminBase}/mark-entry`, icon: Edit3 },
        { name: 'Results', href: `${adminBase}/results`, icon: Award },
        { name: 'Stages', href: `${adminBase}/stages`, icon: MapPin },
        { name: 'Schedule', href: `${adminBase}/schedule`, icon: CalendarDays },
      ],
    },
    {
      label: 'Insights & tools',
      items: [
        ...(effectiveThemeBuilderEnabled
          ? [{ name: 'Theme Builder', href: `${adminBase}/theme-builder`, icon: Palette }]
          : []),
        { name: 'Media', href: `${adminBase}/media`, icon: ImageIcon },
        { name: 'Export', href: `${adminBase}/export`, icon: FileDown },
        { name: 'Top Scorers', href: `${adminBase}/top-scorers`, icon: Trophy },
      ],
    },
  ], [adminBase, portalUrls.greenRoomPortal, effectiveThemeBuilderEnabled]);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setAuthChecking(false);
      router.replace(loginRedirectRoute);
      return;
    }

    let active = true;

    const verifyUser = async (user: User | null) => {
      if (!active) return;
      if (!user) {
        setAuthorizedUser(null);
        setUserRole(null);
        setAuthChecking(false);
        router.replace(loginRedirectRoute);
        return;
      }

      try {
        const token = await getSupabaseAccessToken();
        if (!token) {
          await signOutSupabase();
          if (!active) return;
          setAuthorizedUser(null);
          setUserRole(null);
          setAuthChecking(false);
          router.replace(loginRedirectRoute);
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
        const role = String(verifyData.role || '') as 'SUPER_ADMIN' | 'ADMIN' | 'GREEN_ROOM_STAFF' | '';

        if (
          !verifyRes.ok ||
          !verifyData.success ||
          (role !== 'SUPER_ADMIN' && role !== 'ADMIN' && role !== 'GREEN_ROOM_STAFF')
        ) {
          await signOutSupabase();
          if (!active) return;
          setAuthorizedUser(null);
          setUserRole(null);
          setAuthChecking(false);
          router.replace(loginRedirectRoute);
          return;
        }

        if (!active) return;
        setAuthorizedUser(user);
        setUserRole(role);
        setAuthChecking(false);

        if (role === 'GREEN_ROOM_STAFF' && pathname && !pathname.startsWith(portalUrls.greenRoomPortal)) {
          router.replace(portalUrls.greenRoomPortal);
        }
      } catch (authErr) {
        console.warn('[AdminLayout] Auth verification error:', authErr);
        await signOutSupabase();
        if (!active) return;
        setAuthorizedUser(null);
        setUserRole(null);
        setAuthChecking(false);
        router.replace(loginRedirectRoute);
      }
    };

    void supabase.auth.getUser().then(({ data }) => {
      void verifyUser(data.user ?? null);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      void verifyUser(session?.user ?? null);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [router, pathname, loginRedirectRoute, portalUrls.greenRoomPortal]);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!authorizedUser || (userRole !== 'ADMIN' && userRole !== 'SUPER_ADMIN') || !supabase) {
      return;
    }

    let active = true;
    const loadControls = async () => {
      const token = await getSupabaseAccessToken();
      if (!token || !active) return;
      try {
        const res = await fetch('/api/admin/theme', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        const data = await res.json().catch(() => ({}));
        if (active && res.ok) {
          setThemeBuilderEnabledFromControls(Boolean(data.festival?.themeBuilderEnabled));
        }
      } catch {
        // ignore
      }
    };

    void loadControls();

    const ch = supabase
      .channel('admin-controls-settings')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, () => {
        void loadControls();
      })
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(ch);
    };
  }, [authorizedUser, userRole]);

  // Close the mobile drawer after navigation so it never remains over the new page.
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  // Keep the page from scrolling behind the drawer and support the Escape key.
  useEffect(() => {
    if (!mobileMenuOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileMenuOpen]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);

    try {
      await signOutSupabase();
      setAuthorizedUser(null);
      setMobileMenuOpen(false);
      router.replace(loginRedirectRoute);
      router.refresh();
    } catch (err) {
      console.warn('[AdminLayout] Sign out error:', err);
      setSigningOut(false);
    }
  };

  const baseGroups = userRole === 'GREEN_ROOM_STAFF'
    ? navGroups
      .map(group => ({
        ...group,
        items: group.items.filter(item => item.href === portalUrls.greenRoomPortal),
      }))
      .filter(group => group.items.length > 0)
    : navGroups;

  const filteredGroups = baseGroups;

  const isItemActive = (href: string) =>
    pathname === href || (href !== adminBase && Boolean(pathname?.startsWith(href + '/')));

  const currentPage = filteredGroups.flatMap(group => group.items).find(item => isItemActive(item.href));
  const userInitials = authorizedUser?.email
    ? authorizedUser.email.slice(0, 2).toUpperCase()
    : 'AD';
  const roleLabel =
    userRole === 'GREEN_ROOM_STAFF'
      ? 'Green Room Staff'
      : userRole === 'SUPER_ADMIN'
        ? 'Chief Administrator'
        : 'Festival Admin';

  const renderNavigation = (mobile = false) => (
    <nav aria-label="Admin navigation" className={mobile ? 'min-h-0 flex-1 overflow-y-auto px-3 py-4' : 'min-h-0 flex-1 overflow-y-auto px-3 py-5'}>
      <div className="space-y-5">
        {filteredGroups.map(group => (
          <section key={group.label} aria-label={group.label}>
            <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-[#64748B]">
              {group.label}
            </p>
            <div className="space-y-1">
              {group.items.map(item => {
                const active = isItemActive(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={mobile ? () => setMobileMenuOpen(false) : undefined}
                    aria-current={active ? 'page' : undefined}
                    className={
                      'group relative flex min-h-10 items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] focus-visible:ring-offset-2 focus-visible:ring-offset-white ' +
                      (active
                        ? 'bg-[#EEF2FF] text-[#4F46E5] shadow-xs ring-1 ring-inset ring-[#C7D2FE]'
                        : 'text-[#475569] hover:bg-[#F8FAFF] hover:text-[#1E1B4B]')
                    }
                  >
                    <Icon className={'h-[18px] w-[18px] shrink-0 transition-colors ' + (active ? 'text-[#4F46E5]' : 'text-[#64748B] group-hover:text-[#4F46E5]')} strokeWidth={1.9} aria-hidden="true" />
                    <span className="min-w-0 flex-1">{item.name}</span>
                    {active ? (
                      <ChevronRight className="h-4 w-4 shrink-0 text-[#818CF8]" aria-hidden="true" />
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </nav>
  );

  const renderUserPanel = (mobile = false) => (
    <div className={mobile ? 'border-t border-[#DCE4F7] bg-white p-4' : 'border-t border-[#DCE4F7] bg-[#F8FAFF] p-4'}>
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-xs font-bold text-[#4F46E5] ring-1 ring-inset ring-[#C7D2FE]">
          {userInitials}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-bold text-[#1E1B4B]">{roleLabel}</p>
          <p className="mt-0.5 truncate text-[11px] text-[#475569]">{authorizedUser?.email || 'Administrator account'}</p>
        </div>
      </div>
      {userRole === 'SUPER_ADMIN' && (
        <Link
          href="/super-admin"
          onClick={mobile ? () => setMobileMenuOpen(false) : undefined}
          className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] px-4 py-2.5 text-sm font-semibold text-[#4338CA] transition-colors hover:border-[#A5B4FC] hover:bg-[#E0E7FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] focus-visible:ring-offset-2 focus-visible:ring-offset-white"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Return to Super Admin</span>
        </Link>
      )}
      <button
        type="button"
        onClick={handleSignOut}
        disabled={signingOut}
        className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-700 transition-colors hover:border-rose-300 hover:bg-rose-100 hover:text-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:cursor-wait disabled:opacity-60"
      >
        {signingOut ? (
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <LogOut className="h-4 w-4" aria-hidden="true" />
        )}
        {signingOut ? 'Signing out…' : 'Sign out'}
      </button>
      <div className="mt-3 flex justify-center print:hidden">
        <FestioPlatformBadge compact className="w-full justify-center" />
      </div>
    </div>
  );

  if (authChecking) {
    return (
      <div className="festio-workspace-canvas flex min-h-screen flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#4F46E5] text-lg font-bold text-white shadow-lg shadow-indigo-600/25">
            <FestivalLogo size={28} />
          </div>
          <p className="text-xs font-semibold tracking-wide text-[#475569]">
            Verifying administrator session…
          </p>
          <FestioPlatformBadge compact />
        </div>
      </div>
    );
  }

  if (!authorizedUser) return null;

  return (
    <div className="festio-workspace-canvas flex min-h-screen text-[#0F172A] print:block print:min-h-0 print:bg-none print:bg-white">
      {/* Desktop navigation */}
      <aside className="festio-app-aside print:hidden sticky top-0 hidden h-screen w-[272px] shrink-0 flex-col border-r border-[#DCE4F7] bg-white/95 text-[#0F172A] shadow-sm shadow-indigo-950/[0.04] backdrop-blur-md lg:flex xl:w-[288px]">
        <div className="flex h-[76px] shrink-0 items-center border-b border-[#DCE4F7] bg-[#F8FAFF]/75 px-5">
          <Link href={adminBase} className="flex min-w-0 items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]">
            <FestivalLogo size={40} className="rounded-xl" />
            <span className="min-w-0">
              <span className="festival-name block truncate text-sm font-extrabold tracking-tight text-[#1E1B4B]">
                {theme.festivalName || (themeSyncState === 'loading' ? 'Loading festival…' : 'Festival name unavailable')}
              </span>
              <span className="mt-0.5 block text-[10px] font-bold uppercase tracking-[0.16em] text-[#4F46E5]">
                Admin workspace
              </span>
            </span>
          </Link>
        </div>
        {renderNavigation()}
        {renderUserPanel()}
      </aside>

      {/* Main workspace */}
      <div className="festio-app-main-col flex min-w-0 flex-1 flex-col print:block print:min-h-0">
        <header className="festio-app-header print:hidden sticky top-0 z-30 flex min-h-[68px] items-center justify-between gap-3 border-b border-[#DCE4F7] bg-white/85 px-3 shadow-xs shadow-indigo-950/[0.03] backdrop-blur-md sm:px-5 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DCE4F7] bg-white text-[#475569] transition-colors hover:bg-[#EEF2FF] hover:text-[#4F46E5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] focus-visible:ring-offset-2 lg:hidden"
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
              aria-controls="admin-mobile-navigation"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-[#1E1B4B] sm:text-base">
                {currentPage?.name || 'Admin workspace'}
              </p>
              <p className="hidden truncate text-[11px] text-[#475569] sm:block">
                {theme.institutionName || (themeSyncState === 'loading' ? 'Loading institution…' : 'Institution unavailable')}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <FestivalStatusBadge className="hidden md:inline-flex" />
            <Link
              href="/public"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#DCE4F7] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1E1B4B] transition-colors hover:border-[#C7D2FE] hover:bg-[#EEF2FF]/70 hover:text-[#4F46E5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] focus-visible:ring-offset-2 sm:px-3.5"
            >
              <Sparkles className="h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
              <span className="hidden sm:inline">Public view</span>
              <ExternalLink className="hidden h-3.5 w-3.5 shrink-0 text-[#64748B] sm:inline" aria-hidden="true" />
            </Link>
            {userRole === 'SUPER_ADMIN' && (
              <Link
                href="/super-admin"
                aria-label="Return to Super Admin"
                title="Return to Super Admin"
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] px-2.5 py-1.5 text-xs font-semibold text-[#4338CA] transition-colors hover:border-[#A5B4FC] hover:bg-[#E0E7FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] focus-visible:ring-offset-2 lg:hidden"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Super Admin</span>
              </Link>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700 transition-colors hover:border-rose-300 hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60 lg:hidden"
              aria-label={signingOut ? 'Signing out' : 'Sign out'}
              title="Sign out"
            >
              {signingOut ? (
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        <main className="festio-app-main min-w-0 flex-1 p-4 sm:p-6 lg:p-8 print:m-0 print:p-0">
          {children}
        </main>
        <footer className="print:hidden border-t border-[#DCE4F7] bg-white/80 backdrop-blur-sm px-4 py-3 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569]">
          <span className="truncate font-medium">
            {theme.festivalName || 'Festival Workspace'}
          </span>
          <FestioPlatformBadge compact />
        </footer>
      </div>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#1E1B4B]/55 backdrop-blur-[2px] lg:hidden print:hidden"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside
            id="admin-mobile-navigation"
            role="dialog"
            aria-modal="true"
            aria-label="Admin navigation menu"
            className="flex h-[100dvh] w-[min(88vw,360px)] max-w-full flex-col border-r border-[#DCE4F7] bg-white text-[#0F172A] shadow-2xl shadow-indigo-950/20"
          >
            <div className="flex min-h-[76px] shrink-0 items-center justify-between border-b border-[#DCE4F7] bg-[#F8FAFF]/75 px-4">
              <Link href={adminBase} onClick={() => setMobileMenuOpen(false)} className="flex min-w-0 items-center gap-3">
                <FestivalLogo size={40} className="rounded-xl" />
                <span className="min-w-0">
                  <span className="festival-name block truncate text-sm font-extrabold tracking-tight text-[#1E1B4B]">
                    {theme.festivalName || (themeSyncState === 'loading' ? 'Loading festival…' : 'Festival name unavailable')}
                  </span>
                  <span className="mt-0.5 block text-[10px] font-bold uppercase tracking-[0.16em] text-[#4F46E5]">
                    Admin workspace
                  </span>
                </span>
              </Link>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="ml-2 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#475569] transition-colors hover:bg-[#EEF2FF] hover:text-[#4F46E5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {renderNavigation(true)}
            {renderUserPanel(true)}
          </aside>
        </div>
      )}
    </div>
  );
};
