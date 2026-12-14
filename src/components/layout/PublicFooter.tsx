'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useFest } from '@/context/FestContext';
import { formatPublicFestivalDates } from '@/components/layout/PublicIcon';
import { SocialPlatformIcon, resolveActiveSocialLinks } from '@/components/layout/SocialMediaIcons';
import { PUBLIC_I18N, isPublicPageVisible } from '@/domain/publicI18n';
import { SmartParticipantLoginLink } from '@/components/auth/SmartLoginLink';

export const PublicFooter: React.FC = () => {
  const { theme, localizedTheme, activeLocale, portalUrls } = useFest();
  const t = PUBLIC_I18N[activeLocale];
  const festivalName = localizedTheme.festivalName?.trim() || 'Festival';
  const festivalDates = formatPublicFestivalDates(localizedTheme.festivalStartDate, localizedTheme.festivalEndDate);
  const copyrightYear = localizedTheme.year?.trim() || localizedTheme.festivalStartDate?.slice(0, 4) || String(new Date().getFullYear());
  const institutionName = localizedTheme.institutionName?.trim();
  const [failedFooterWordmarkUrl, setFailedFooterWordmarkUrl] = useState('');
  const footerWordmarkUrl = theme.footerBrandWordmarkUrl?.trim() || theme.brandWordmarkUrl?.trim() || '';
  const showFooterWordmark = Boolean(footerWordmarkUrl && failedFooterWordmarkUrl !== footerWordmarkUrl);
  const footerWordmarkHeightPx = Math.min(56, Math.max(22, Math.round((Number(theme.brandWordmarkHeightPx) || 36) * 0.9)));

  const showResultsPage = isPublicPageVisible(theme, 'results');
  const showChampionship = isPublicPageVisible(theme, 'championship');
  const showSchedule = isPublicPageVisible(theme, 'schedule');
  const showGallery = isPublicPageVisible(theme, 'gallery');
  const showParticipantLogin = isPublicPageVisible(theme, 'participantLogin');
  const footerCustomLinks = theme.footerCustomLinks || [];
  const activeSocialLinks = resolveActiveSocialLinks(theme.socialLinks, true);

  return (
    <footer
      className="public-site-footer mt-auto border-t mb-[calc(4rem+env(safe-area-inset-bottom,0px))] lg:mb-0"
      style={{
        color: 'var(--fest-footer-text, #EDE6DB)',
        backgroundColor: 'var(--fest-footer, #141210)',
        borderColor: 'rgba(255, 255, 255, 0.1)',
      }}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12">
        <div className="grid grid-cols-1 md:grid-cols-[1.6fr_1fr_1fr] gap-10">
          <div className="min-w-0 space-y-2.5">
            <Link href={portalUrls.publicHome} className="inline-flex items-center gap-2" aria-label={festivalName} title={festivalName}>
              {showFooterWordmark ? (
                <img
                  src={footerWordmarkUrl}
                  alt={festivalName}
                  onError={() => setFailedFooterWordmarkUrl(footerWordmarkUrl)}
                  style={{ height: `${footerWordmarkHeightPx}px` }}
                  className="w-auto max-w-[220px] object-contain object-left block"
                />
              ) : (
                <span
                  className="font-brand festival-name text-lg font-bold tracking-wider uppercase"
                  style={{ color: 'var(--fest-footer-accent, var(--fest-accent, #E6B450))' }}
                >
                  {festivalName}
                </span>
              )}
              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: 'var(--fest-footer-accent, var(--fest-accent, #E6B450))' }} />
            </Link>
            <p className="text-xs opacity-75 leading-relaxed max-w-sm">
              {[festivalName, festivalDates, institutionName].filter(Boolean).join(' · ')}
            </p>
            {theme.footerOrganizerNote?.trim() && (
              <p className="text-xs opacity-65 max-w-md leading-relaxed pt-0.5">{theme.footerOrganizerNote.trim()}</p>
            )}
          </div>

          <div className="space-y-3">
            <p
              className="text-[11px] font-bold uppercase tracking-[0.2em]"
              style={{ color: 'var(--fest-footer-accent, var(--fest-accent, #E6B450))' }}
            >
              Explore
            </p>
            <nav
              aria-label="Public footer navigation"
              className="flex flex-col gap-2.5 text-xs font-semibold uppercase tracking-[0.12em]"
            >
              {showResultsPage && (
                <Link href={portalUrls.publicDirectory} className="opacity-75 hover:opacity-100 hover:text-[var(--fest-footer-accent,#E6B450)] transition-colors">
                  {t.navDirectory}
                </Link>
              )}
              {showChampionship && (
                <Link href={portalUrls.publicChampionship} className="opacity-75 hover:opacity-100 hover:text-[var(--fest-footer-accent,#E6B450)] transition-colors">
                  {t.navChampionship}
                </Link>
              )}
              {showSchedule && (
                <Link href={portalUrls.publicSchedule} className="opacity-75 hover:opacity-100 hover:text-[var(--fest-footer-accent,#E6B450)] transition-colors">
                  {t.navSchedule}
                </Link>
              )}
              {showGallery && (
                <Link href={portalUrls.publicGallery} className="opacity-75 hover:opacity-100 hover:text-[var(--fest-footer-accent,#E6B450)] transition-colors">
                  {t.navGallery}
                </Link>
              )}
              {footerCustomLinks.map(item => (
                <a
                  key={item.id}
                  href={item.href}
                  target={item.openInNewTab ? '_blank' : undefined}
                  rel={item.openInNewTab ? 'noopener noreferrer' : undefined}
                  className="opacity-75 hover:opacity-100 hover:text-[var(--fest-footer-accent,#E6B450)] transition-colors"
                >
                  {item.label}
                </a>
              ))}
            </nav>
          </div>

          <div className="space-y-3">
            <p
              className="text-[11px] font-bold uppercase tracking-[0.2em]"
              style={{ color: 'var(--fest-footer-accent, var(--fest-accent, #E6B450))' }}
            >
              Participant
            </p>
            {showParticipantLogin && (
              <div className="flex flex-col gap-2.5 text-xs font-semibold uppercase tracking-[0.12em]">
                <SmartParticipantLoginLink href={portalUrls.participantLogin} className="opacity-75 hover:opacity-100 hover:text-[var(--fest-footer-accent,#E6B450)] transition-colors">
                  {t.participantLogin}
                </SmartParticipantLoginLink>
              </div>
            )}
            {activeSocialLinks.length > 0 && (
              <nav aria-label="Social media links" className="flex flex-wrap items-center gap-2 pt-2 text-xs font-medium">
                {activeSocialLinks.map(item => (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open ${festivalName} on ${item.label} in a new tab`}
                    title={item.label}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 opacity-90 transition-colors hover:border-[var(--fest-footer-accent,#E6B450)] hover:text-[var(--fest-footer-accent,#E6B450)]"
                  >
                    <SocialPlatformIcon platform={item.id} className="w-3.5 h-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </a>
                ))}
              </nav>
            )}
          </div>
        </div>

        <div className="mt-8 border-t border-white/10 pt-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[11px] opacity-60">
          <span>
            {theme.footerCopyrightText?.trim() || `© ${copyrightYear} ${festivalName}. ${t.allRightsReserved}`}
          </span>
          {localizedTheme.tagline?.trim() && (
            <span className="uppercase tracking-[0.16em] font-semibold">{localizedTheme.tagline.trim()}</span>
          )}
        </div>
      </div>
    </footer>
  );
};
