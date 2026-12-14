'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useFest } from '@/context/FestContext';
import { PublicFooter } from '@/components/layout/PublicFooter';
import { formatPublicFestivalDates } from '@/components/layout/PublicIcon';
import { SmartParticipantLoginLink, SmartStaffLoginLink } from '@/components/auth/SmartLoginLink';
import {
  PUBLIC_I18N,
  buildThemeCssVariables,
  isPublicPageVisible,
  resolveEffectiveEnabledLocales,
  resolveParticipantCtaAppearance,
} from '@/domain/publicI18n';
import { collectThemeFontNames, festivalFontStylesheet } from '@/domain/festivalFonts';
import {
  Trophy,
  Sparkles,
  FileText,
  UserRound,
  Image as ImageIcon,
  Clock,
  Archive,
  CalendarDays,
  MoreHorizontal,
  X,
  Home,
} from 'lucide-react';

interface PublicLayoutProps {
  children: React.ReactNode;
  fullBleed?: boolean;
  allowDraftAccess?: boolean;
}

function PublicNavLinks() {
  const pathname = usePathname();
  const { theme, portalUrls, activeLocale } = useFest();
  const t = PUBLIC_I18N[activeLocale];
  const publicHomeHref = portalUrls.publicHome || '/public';

  const showGallery = isPublicPageVisible(theme, 'gallery');
  const showResultsPage = isPublicPageVisible(theme, 'results');
  const showChampionship = isPublicPageVisible(theme, 'championship');
  const showSchedule = isPublicPageVisible(theme, 'schedule');
  const customNavLinks = theme.headerCustomLinks || [];

  const navLinks = [
    { name: 'Home', href: publicHomeHref, icon: Sparkles, label: t.navHome },
    ...(showResultsPage ? [{ name: 'Results', href: portalUrls.publicDirectory, icon: FileText, label: t.navDirectory }] : []),
    ...(showChampionship ? [{ name: 'Team Points', href: portalUrls.publicChampionship, icon: Trophy, label: t.navChampionship }] : []),
    ...(showSchedule ? [{ name: 'Schedule', href: portalUrls.publicSchedule, icon: CalendarDays, label: t.navSchedule }] : []),
    ...(showGallery ? [{ name: 'Gallery', href: portalUrls.publicGallery, icon: ImageIcon, label: t.navGallery }] : []),
  ];

  return (
    <nav className="hidden lg:flex items-center gap-1" aria-label="Main Navigation">
      {navLinks.map((link) => {
        const isActive = link.href === publicHomeHref ? pathname === link.href || pathname === '/' : pathname.startsWith(link.href);
        return (
          <Link
            key={link.name}
            href={link.href}
            aria-current={isActive ? 'page' : undefined}
            className={`public-nav-link relative px-3.5 py-2 text-[11px] tracking-[0.18em] uppercase whitespace-nowrap transition-colors ${
              isActive ? 'is-active font-bold' : 'opacity-80 hover:opacity-100 font-semibold'
            }`}
            style={
              isActive
                ? { color: 'var(--fest-nav-active, var(--fest-accent, #E6B450))' }
                : { color: 'var(--fest-nav-text, #F4EFE6)' }
            }
          >
            <span>{link.label || link.name}</span>
            {isActive && (
              <span
                aria-hidden="true"
                className="absolute inset-x-3.5 -bottom-0.5 h-[2px] rounded-full"
                style={{ backgroundColor: 'var(--fest-nav-active, var(--fest-accent, #E6B450))' }}
              />
            )}
          </Link>
        );
      })}
      {customNavLinks.map((item) => {
        const isExternal = /^https?:\/\//i.test(item.href);
        if (isExternal || item.openInNewTab) {
          return (
            <a
              key={item.id}
              href={item.href}
              target={item.openInNewTab ? '_blank' : undefined}
              rel={item.openInNewTab ? 'noopener noreferrer' : undefined}
              className="public-nav-link relative px-3.5 py-2 text-[11px] tracking-[0.18em] uppercase font-semibold whitespace-nowrap opacity-80 hover:opacity-100 transition-colors"
              style={{ color: 'var(--fest-nav-text, #F4EFE6)' }}
            >
              {item.label}
            </a>
          );
        }
        return (
          <Link
            key={item.id}
            href={item.href}
            className="public-nav-link relative px-3.5 py-2 text-[11px] tracking-[0.18em] uppercase font-semibold whitespace-nowrap opacity-80 hover:opacity-100 transition-colors"
            style={{ color: 'var(--fest-nav-text, #F4EFE6)' }}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function MobileBottomNav() {
  const pathname = usePathname();
  const { theme, portalUrls, activeLocale } = useFest();
  const t = PUBLIC_I18N[activeLocale];
  const [moreOpen, setMoreOpen] = useState(false);
  const publicHomeHref = portalUrls.publicHome || '/public';

  const showGallery = isPublicPageVisible(theme, 'gallery');
  const showResultsPage = isPublicPageVisible(theme, 'results');
  const showChampionship = isPublicPageVisible(theme, 'championship');
  const showSchedule = isPublicPageVisible(theme, 'schedule');
  const showParticipantLogin = isPublicPageVisible(theme, 'participantLogin');
  const customNavLinks = theme.headerCustomLinks || [];

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreOpen]);

  const primaryTabs = [
    ...(showResultsPage
      ? [{ name: t.navDirectory, href: portalUrls.publicDirectory, Icon: FileText }]
      : [{ name: t.navHome, href: publicHomeHref, Icon: Home }]),
    ...(showChampionship
      ? [{ name: t.navChampionship, href: portalUrls.publicChampionship, Icon: Trophy }]
      : []),
    ...(showSchedule
      ? [{ name: t.navSchedule, href: portalUrls.publicSchedule, Icon: CalendarDays }]
      : []),
  ];

  const isMoreActive =
    pathname === publicHomeHref ||
    pathname === '/' ||
    pathname.startsWith(portalUrls.publicGallery) ||
    pathname.startsWith(portalUrls.participantLogin);

  return (
    <>
      <nav
        className="fixed bottom-0 left-0 right-0 z-50 lg:hidden backdrop-blur-xl border-t shadow-[0_-8px_28px_rgba(0,0,0,0.55)]"
        style={{
          backgroundColor: 'rgba(var(--fest-surface-rgb, 30, 27, 25), 0.94)',
          paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 4px)',
          borderColor: 'rgba(255, 255, 255, 0.1)',
        }}
        aria-label="Mobile Navigation"
      >
        <div className="flex justify-around items-center min-h-[60px] px-1.5 py-1">
          {primaryTabs.map(tab => {
            const Icon = tab.Icon;
            const isActive =
              tab.href === publicHomeHref
                ? pathname === tab.href || pathname === '/'
                : pathname.startsWith(tab.href);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={isActive ? 'page' : undefined}
                className={`flex flex-col items-center justify-center flex-1 min-w-0 h-full py-1 px-0.5 gap-1 transition-colors ${
                  isActive ? 'font-bold' : 'opacity-65 hover:opacity-100'
                }`}
                style={{
                  color: isActive
                    ? 'var(--fest-accent, #E6B450)'
                    : 'var(--fest-nav-text, #F4EFE6)',
                }}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                <span className="public-mobile-nav-label text-[10px] tracking-[0.02em] sm:tracking-[0.06em] uppercase font-semibold leading-tight text-center max-w-full">
                  {tab.name}
                </span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen(prev => !prev)}
            aria-expanded={moreOpen}
            aria-controls="public-mobile-more-drawer"
            className={`flex flex-col items-center justify-center flex-1 min-w-0 h-full py-1 px-0.5 gap-1 transition-colors cursor-pointer ${
              moreOpen || isMoreActive ? 'font-bold' : 'opacity-65 hover:opacity-100'
            }`}
            style={{
              color:
                moreOpen || isMoreActive
                  ? 'var(--fest-accent, #E6B450)'
                  : 'var(--fest-nav-text, #F4EFE6)',
            }}
          >
            <MoreHorizontal className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
            <span className="public-mobile-nav-label text-[10px] tracking-[0.02em] sm:tracking-[0.06em] uppercase font-semibold leading-tight text-center max-w-full">
              {t.navMore}
            </span>
          </button>
        </div>
      </nav>

      {moreOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end">
          <div
            aria-hidden="true"
            onClick={() => setMoreOpen(false)}
            className="absolute inset-0 bg-black/65 backdrop-blur-xs"
          />
          <div
            id="public-mobile-more-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="More Navigation"
            className="relative z-10 rounded-t-2xl border-t px-5 pt-4 pb-8 shadow-2xl"
            style={{
              backgroundColor: 'var(--fest-surface, #1E1B19)',
              borderColor: 'rgba(255, 255, 255, 0.14)',
              color: 'var(--fest-text, #F4EFE6)',
            }}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-3">
              <span className="text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: 'var(--fest-accent, #E6B450)' }}>
                {t.navMore}
              </span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-white/75 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              <Link
                href={publicHomeHref}
                onClick={() => setMoreOpen(false)}
                className="flex items-center gap-3 rounded-xl px-3.5 py-3 text-xs font-bold uppercase tracking-[0.16em] hover:bg-white/5 transition-colors"
              >
                <Home className="w-4 h-4 shrink-0" style={{ color: 'var(--fest-accent, #E6B450)' }} />
                <span>{t.navHome}</span>
              </Link>
              {showGallery && (
                <Link
                  href={portalUrls.publicGallery}
                  onClick={() => setMoreOpen(false)}
                  className="flex items-center gap-3 rounded-xl px-3.5 py-3 text-xs font-bold uppercase tracking-[0.16em] hover:bg-white/5 transition-colors"
                >
                  <ImageIcon className="w-4 h-4 shrink-0" style={{ color: 'var(--fest-accent, #E6B450)' }} />
                  <span>{t.navGallery}</span>
                </Link>
              )}
              {showParticipantLogin && (
                <SmartParticipantLoginLink
                  href={portalUrls.participantLogin}
                  onClick={() => setMoreOpen(false)}
                  className="flex items-center gap-3 rounded-xl px-3.5 py-3 text-xs font-bold uppercase tracking-[0.16em] hover:bg-white/5 transition-colors"
                >
                  <UserRound className="w-4 h-4 shrink-0" style={{ color: 'var(--fest-accent, #E6B450)' }} />
                  <span>{t.participantLogin}</span>
                </SmartParticipantLoginLink>
              )}
              {customNavLinks.map((item) => (
                <a
                  key={item.id}
                  href={item.href}
                  target={item.openInNewTab ? '_blank' : undefined}
                  rel={item.openInNewTab ? 'noopener noreferrer' : undefined}
                  onClick={() => setMoreOpen(false)}
                  className="flex items-center gap-3 rounded-xl px-3.5 py-3 text-xs font-bold uppercase tracking-[0.16em] hover:bg-white/5 transition-colors"
                >
                  <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--fest-accent, #E6B450)' }} />
                  <span>{item.label}</span>
                </a>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export const PublicLayout: React.FC<PublicLayoutProps> = ({
  children,
  fullBleed = false,
  allowDraftAccess = false,
}) => {
  const {
    theme,
    localizedTheme,
    themeSyncState,
    portalUrls,
    activeLocale,
    isRtl,
    festival,
  } = useFest();
  const isDraftFestival = Boolean(!allowDraftAccess && festival?.status === 'DRAFT');
  const isArchivedFestival = Boolean(festival?.status === 'ARCHIVED');
  const publicHomeHref = portalUrls.publicHome || '/public';

  const t = PUBLIC_I18N[activeLocale];
  const enabledLocales = useMemo(() => resolveEffectiveEnabledLocales(theme), [theme]);
  const cssVars = useMemo(() => buildThemeCssVariables(theme), [theme]);
  const [failedWordmarkUrl, setFailedWordmarkUrl] = React.useState('');
  const headerWordmarkUrl = theme.brandWordmarkUrl?.trim() || '';
  const showHeaderWordmark = Boolean(headerWordmarkUrl && failedWordmarkUrl !== headerWordmarkUrl);
  const wordmarkHeightPx = Math.min(64, Math.max(24, Number(theme.brandWordmarkHeightPx) || 36));

  const themeFontsKey = useMemo(() => collectThemeFontNames(theme).join('|'), [theme]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (enabledLocales.includes('ml') || enabledLocales.includes('ar')) {
      const id = 'fest-multilingual-fonts';
      if (!document.getElementById(id)) {
        const link = document.createElement('link');
        link.id = id;
        link.rel = 'stylesheet';
        link.href = 'https://fonts.googleapis.com/css2?family=Noto+Sans+Arabic:wght@400;600;700&family=Noto+Sans+Malayalam:wght@400;600;700&display=swap';
        document.head.appendChild(link);
      }
    }
    const fontHref = festivalFontStylesheet(themeFontsKey ? themeFontsKey.split('|') : []);
    if (fontHref) {
      let themeLink = document.getElementById('fest-theme-fonts') as HTMLLinkElement | null;
      if (!themeLink) {
        themeLink = document.createElement('link');
        themeLink.id = 'fest-theme-fonts';
        themeLink.rel = 'stylesheet';
        document.head.appendChild(themeLink);
      }
      if (themeLink.href !== fontHref) {
        themeLink.href = fontHref;
      }
    }
  }, [enabledLocales, themeFontsKey]);

  const formattedDates = useMemo(
    () => formatPublicFestivalDates(localizedTheme.festivalStartDate, localizedTheme.festivalEndDate),
    [localizedTheme.festivalStartDate, localizedTheme.festivalEndDate]
  );
  const festivalDisplayName = localizedTheme.festivalName?.trim()
    || (themeSyncState === 'loading' ? 'Loading festival' : 'Festival');

  const bgClass = `public-bg--${theme.backgroundStyle || 'clean-white'} public-card--${theme.cardStyle || 'elevated'}`;
  const isTransparentHeroHeader = fullBleed && theme.navStyle === 'transparent-overlay';
  const isGlassHeader = theme.navStyle === 'glass';
  const ctaAppearance = resolveParticipantCtaAppearance(theme);

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      lang={activeLocale}
      className={`public-experience ${bgClass} min-h-screen flex flex-col selection:bg-[var(--fest-accent,#E6B450)] selection:text-[var(--fest-on-accent,#1E1B19)]`}
      style={{
        ...cssVars,
        color: 'var(--fest-text, #F4EFE6)',
        backgroundColor: 'var(--fest-surface, #1E1B19)',
        fontFamily: activeLocale === 'ar'
          ? `${cssVars['--fest-body-font'] || "'Sora', sans-serif"}, 'Noto Sans Arabic'`
          : activeLocale === 'ml'
            ? `${cssVars['--fest-body-font'] || "'Sora', sans-serif"}, 'Noto Sans Malayalam'`
            : cssVars['--fest-body-font'] || "'Sora', sans-serif",
      } as React.CSSProperties}
    >
      {/* Main Navbar */}
      <header
        className={`public-site-header ${
          isTransparentHeroHeader
            ? 'absolute inset-x-0 top-0 z-40 border-b border-transparent'
            : isGlassHeader
              ? 'sticky top-0 z-40 backdrop-blur-xl border-b'
              : 'sticky top-0 z-40 backdrop-blur-md border-b'
        }`}
        style={
          isTransparentHeroHeader
            ? {
                background: 'linear-gradient(180deg, rgba(20, 18, 16, 0.85) 0%, rgba(20, 18, 16, 0.35) 65%, transparent 100%)',
              }
            : {
                backgroundColor: isGlassHeader
                  ? 'rgba(var(--fest-nav-bg-rgb, 30, 27, 25), 0.78)'
                  : 'rgba(var(--fest-nav-bg-rgb, 30, 27, 25), 0.92)',
                borderColor: 'rgba(255, 255, 255, 0.1)',
              }
        }
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-4 min-h-[4.75rem] py-2 lg:min-h-20">
            {/* Brand Logo & Title */}
            <Link href={publicHomeHref} className="flex items-center gap-2 min-w-0 group" aria-label={festivalDisplayName} title={festivalDisplayName}>
              <div className="min-w-0 max-w-[55vw] lg:max-w-[24vw] truncate">
                {showHeaderWordmark ? (
                  <img
                    src={headerWordmarkUrl}
                    alt={festivalDisplayName}
                    onError={() => setFailedWordmarkUrl(headerWordmarkUrl)}
                    style={{ height: `${wordmarkHeightPx}px` }}
                    className="w-auto max-w-[54vw] sm:max-w-[240px] lg:max-w-[260px] object-contain object-left block"
                  />
                ) : (
                  <span
                    className="public-brand-title font-brand font-bruno block text-xl sm:text-2xl lg:text-3xl font-extrabold tracking-wide transition-colors uppercase truncate"
                    style={{ color: 'var(--fest-nav-text, #F4EFE6)' }}
                  >
                    <span className="festival-name">{festivalDisplayName}</span>
                  </span>
                )}
                <span className="lg:hidden mt-0.5 block truncate text-[10px] sm:text-xs font-medium tracking-wide" style={{ color: 'var(--fest-nav-active, var(--fest-accent, #E6B450))' }}>
                  {formattedDates}
                </span>
              </div>
            </Link>

            {/* Desktop Navigation */}
            <Suspense fallback={<div className="h-8 w-48 bg-white/10 rounded animate-pulse" />}>
              <PublicNavLinks />
            </Suspense>

            {/* Right Controls: Participant Login CTA */}
            {isPublicPageVisible(theme, 'participantLogin') && (
              <div className="flex items-center gap-2.5 shrink-0">
                <SmartParticipantLoginLink
                  href={portalUrls.participantLogin}
                  aria-label="Participant Login"
                  title={t.participantLogin}
                  className={`inline-flex items-center justify-center gap-2 h-10 ${
                    ctaAppearance.showDesktopLabel ? 'w-10 lg:w-auto lg:px-4' : 'w-10'
                  } ${ctaAppearance.shapeClass} font-bold text-[11px] uppercase tracking-[0.14em] shadow-sm transition-transform hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--fest-surface,#1E1B19)]`}
                  style={ctaAppearance.inlineStyle}
                >
                  <UserRound className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {ctaAppearance.showDesktopLabel && (
                    <span className="hidden lg:inline">{t.participantLogin}</span>
                  )}
                </SmartParticipantLoginLink>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main
        className={`public-main ${fullBleed ? 'public-main--full-bleed' : ''} min-w-0 flex-1 w-full overflow-x-clip ${
          fullBleed
            ? 'pb-24 lg:pb-0'
            : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 pb-24 lg:pb-16'
        }`}
      >
        {isDraftFestival ? (
          <div className="max-w-2xl mx-auto my-12 px-4">
            <div
              className="rounded-3xl border p-8 sm:p-10 text-center space-y-4 shadow-xl"
              style={{
                backgroundColor: 'var(--fest-card, #272320)',
                borderColor: 'rgba(var(--fest-accent-rgb, 230, 180, 80), 0.35)',
              }}
            >
              <div
                className="mx-auto w-14 h-14 rounded-2xl flex items-center justify-center"
                style={{
                  backgroundColor: 'rgba(var(--fest-accent-rgb, 230, 180, 80), 0.14)',
                  color: 'var(--fest-accent, #E6B450)',
                }}
              >
                <Clock className="w-7 h-7" aria-hidden="true" />
              </div>
              <span
                className="inline-block text-[11px] font-bold uppercase tracking-widest px-3 py-1 rounded-full border"
                style={{
                  borderColor: 'rgba(var(--fest-accent-rgb, 230, 180, 80), 0.4)',
                  color: 'var(--fest-accent, #E6B450)',
                }}
              >
                Coming Soon · Preparation Mode
              </span>
              <h1 className="text-2xl sm:text-3xl font-bold text-[#F4EFE6] festival-name">
                {festivalDisplayName}
              </h1>
              <p className="text-sm text-[#BDB4A6] leading-relaxed">
                This festival portal is currently being prepared by the organizing committee.
                Public schedules, live scoreboards, and results will appear here once published.
              </p>
              <div className="pt-2">
                <SmartStaffLoginLink
                  href={portalUrls.login || '/login'}
                  className="inline-flex items-center justify-center rounded-xl px-5 py-2.5 text-xs font-bold uppercase tracking-wider transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--fest-accent, #E6B450)',
                    color: '#1E1B19',
                  }}
                >
                  Organizer &amp; Staff Login
                </SmartStaffLoginLink>
              </div>
            </div>
          </div>
        ) : (
          <>
            {isArchivedFestival && (
              <div className="mb-4 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-4">
                <div
                  className="flex items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold"
                  style={{
                    backgroundColor: 'rgba(var(--fest-accent-rgb, 230, 180, 80), 0.12)',
                    borderColor: 'rgba(var(--fest-accent-rgb, 230, 180, 80), 0.35)',
                    color: 'var(--fest-accent, #E6B450)',
                  }}
                >
                  <Archive className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Archived Edition — Read-Only Public Record ({festival?.year})</span>
                </div>
              </div>
            )}
            {children}
          </>
        )}
      </main>

      <MobileBottomNav />

      <PublicFooter />
    </div>
  );
};
