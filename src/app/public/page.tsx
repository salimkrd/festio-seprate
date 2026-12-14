'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useFest } from '@/context/FestContext';
import { PosterDownloadDialog } from '@/components/domain/PosterDownloadDialog';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { formatPublicFestivalDates } from '@/components/layout/PublicIcon';
import { AnimatedBrandRibbon } from '@/components/domain/AnimatedBrandRibbon';
import { DynamicHeroRibbon } from '@/components/domain/DynamicHeroRibbon';
import { ElementorSectionRenderer } from '@/components/domain/ElementorSectionRenderer';
import { TornEdgeCard } from '@/components/domain/TornEdgeCard';
import type {
  BuiltInSectionStyleConfig,
  CompetitionResult,
  HeroArtworkItem,
  ResultRank,
} from '@/types/fest';
import type { PublicGalleryImage } from '@/domain/gallery';
import { getPodiumResultRanks } from '@/domain/publicResults';
import { calculateTopScorers, type TopScorerRow } from '@/domain/topScorers';
import {
  PUBLIC_I18N,
  buildResponsiveBoxStyle,
  buildWidgetAnimationStyle,
  getDeviceHideAttrs,
  isPublicPageVisible,
  isPublicSectionVisible,
  resolveHeroThemeForDevice,
} from '@/domain/publicI18n';
import { resolveGoogleFontFamily } from '@/domain/festivalFonts';
import { ArrowRight, CalendarDays, MapPin, Search, Trophy } from 'lucide-react';

function buildSectionSurfaceStyle(
  secStyle?: BuiltInSectionStyleConfig
): React.CSSProperties {
  if (!secStyle) return {};
  const style: React.CSSProperties = {};
  if (secStyle.backgroundColor && secStyle.gradientEndColor) {
    style.backgroundImage = `linear-gradient(160deg, ${secStyle.backgroundColor} 0%, ${secStyle.gradientEndColor} 100%)`;
  } else if (secStyle.backgroundColor) {
    style.background = secStyle.backgroundColor;
  }
  if (secStyle.textColor) style.color = secStyle.textColor;
  return style;
}

export default function FestivalPublicHomePage() {
  const {
    theme,
    localizedTheme,
    themeSyncState,
    activeLocale,
    teams,
    results,
    categories,
    competitions,
    registrations,
    participants,
    schedules,
    stages,
    teamsSyncState,
    resultsSyncState,
    portalUrls,
    scopedHeaders,
  } = useFest();

  const t = PUBLIC_I18N[activeLocale];
  const isLegacy = true;

  // Home page section visibility toggles (theme.publicSections)
  const showHero = isPublicSectionVisible(theme, 'hero');
  const showChampionship = isPublicSectionVisible(theme, 'championship');
  const showResults = isPublicSectionVisible(theme, 'results');
  const showSchedule = isPublicSectionVisible(theme, 'schedule');
  const showStages = isPublicSectionVisible(theme, 'stages');
  const showTopScorers = isPublicSectionVisible(theme, 'topScorers');
  const showPosters = isPublicSectionVisible(theme, 'posters');
  const showGallery = isPublicSectionVisible(theme, 'gallery');
  const showDirectory = isPublicSectionVisible(theme, 'directory');

  // Dedicated sub-page visibility toggles (theme.publicPages)
  const showResultsPage = isPublicPageVisible(theme, 'results');
  const showChampionshipPage = isPublicPageVisible(theme, 'championship');
  const showSchedulePage = isPublicPageVisible(theme, 'schedule');
  const showGalleryPage = isPublicPageVisible(theme, 'gallery');

  const [galleryPreviewPhotos, setGalleryPreviewPhotos] = useState<PublicGalleryImage[]>([]);
  useEffect(() => {
    if (!showGallery) return;
    let active = true;
    const params = new URLSearchParams({ offset: '0', limit: '8' });
    fetch(`/api/gallery?${params.toString()}`, { headers: scopedHeaders(), cache: 'no-store' })
      .then(res => (res.ok ? res.json() : null))
      .then((payload: { images?: PublicGalleryImage[] } | null) => {
        if (active && payload && Array.isArray(payload.images)) {
          setGalleryPreviewPhotos(payload.images);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [showGallery, scopedHeaders]);

  // Active Division Tab for Latest Results Gazette
  const [activeDivisionTab, setActiveDivisionTab] = useState<string>('ALL');

  // Quick Competition Result Finder form state
  const [finderCategory, setFinderCategory] = useState<string>('all');
  const [finderEvent, setFinderEvent] = useState<string>('all');
  const [finderInput, setFinderInput] = useState<string>('');
  const [finderHasSearched, setFinderHasSearched] = useState<boolean>(false);
  const [matchedRecord, setMatchedRecord] = useState<{
    result: CompetitionResult;
    rank: ResultRank;
  } | null>(null);

  const publishedResults = useMemo(
    () => results.filter(r => r.resultStatus === 'PUBLISHED'),
    [results]
  );

  const sortedTeams = useMemo(
    () => [...teams].sort((a, b) => (b.totalPoints || 0) - (a.totalPoints || 0)),
    [teams]
  );

  const leaderMargin = useMemo(() => {
    if (sortedTeams.length < 2) return 0;
    return (sortedTeams[0]?.totalPoints || 0) - (sortedTeams[1]?.totalPoints || 0);
  }, [sortedTeams]);

  const availableFinderEvents = useMemo(() => {
    if (finderCategory === 'all') return competitions;
    return competitions.filter(
      c => c.categoryId === finderCategory || c.categoryName.toLowerCase() === finderCategory.toLowerCase()
    );
  }, [competitions, finderCategory]);

  const topScorers = useMemo(() => {
    if (!showTopScorers) return [];
    const merged = new Map<string, TopScorerRow>();
    for (const mode of ['STAGE', 'OFF_STAGE'] as const) {
      for (const row of calculateTopScorers(mode, competitions, results, registrations, participants)) {
        const existing = merged.get(row.participantId);
        if (!existing) {
          merged.set(row.participantId, { ...row });
        } else {
          existing.totalPoints += row.totalPoints;
          existing.competitionsCount += row.competitionsCount;
        }
      }
    }
    return Array.from(merged.values())
      .sort((a, b) => b.totalPoints - a.totalPoints)
      .slice(0, 6);
  }, [showTopScorers, competitions, results, registrations, participants]);

  const upcomingSchedules = useMemo(
    () => schedules.slice(0, 6),
    [schedules]
  );

  const handleQuickSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setFinderHasSearched(true);

    const query = finderInput.trim().toLowerCase();
    if (!query && finderCategory === 'all' && finderEvent === 'all') {
      setMatchedRecord(null);
      return;
    }

    for (const res of publishedResults) {
      if (finderCategory !== 'all') {
        if (res.categoryName.toLowerCase() !== finderCategory.toLowerCase()) continue;
      }

      if (finderEvent !== 'all') {
        const eventMatch =
          res.competitionId === finderEvent ||
          res.competitionCode.toLowerCase() === finderEvent.toLowerCase() ||
          res.competitionName.toLowerCase() === finderEvent.toLowerCase();
        if (!eventMatch) continue;
      }

      if (!query) {
        if (res.ranks.length > 0) {
          setMatchedRecord({ result: res, rank: res.ranks[0] });
          return;
        }
        continue;
      }

      for (const rk of res.ranks) {
        const match =
          rk.candidateName.toLowerCase().includes(query) ||
          rk.bib.toLowerCase().includes(query) ||
          `#${rk.bib.toLowerCase()}`.includes(query) ||
          rk.teamName.toLowerCase().includes(query) ||
          rk.teamCode.toLowerCase().includes(query);

        if (match) {
          setMatchedRecord({ result: res, rank: rk });
          return;
        }
      }
    }

    setMatchedRecord(null);
  };

  const filteredLatestResults = useMemo(() => {
    if (activeDivisionTab === 'ALL') return publishedResults;
    return publishedResults.filter(res => {
      const catLower = res.categoryName.toLowerCase();
      const tabLower = activeDivisionTab.toLowerCase();
      return catLower === tabLower || catLower.includes(tabLower);
    });
  }, [publishedResults, activeDivisionTab]);

  const formattedDates = useMemo(
    () => formatPublicFestivalDates(localizedTheme.festivalStartDate, localizedTheme.festivalEndDate),
    [localizedTheme.festivalStartDate, localizedTheme.festivalEndDate]
  );
  const formattedDays = formattedDates;

  const festivalTitle = localizedTheme.festivalName?.trim() || 'Festival';
  const institutionTitle = localizedTheme.institutionName?.trim() || t.venuePending;
  const locationTitle = localizedTheme.location?.trim() || institutionTitle;
  const taglineTitle = localizedTheme.tagline?.trim() || '';
  const heroNarrative = localizedTheme.heroBannerText?.trim() || '';

  const heroLayout = theme.heroLayout || 'split';
  const containerMode = theme.containerMode || 'full-bleed';
  const isThemeLoading = themeSyncState === 'loading';
  const showHeroBadge = !isThemeLoading && theme.showHeroBadge !== false;
  const showHeroStats = theme.showHeroStats !== false;
  const heroBackdropStyle = isThemeLoading ? 'gradient' : theme.heroBackdropStyle || 'gradient';
  const hasCustomHeroBg = !isThemeLoading && heroBackdropStyle === 'custom-image' && Boolean(theme.heroBackgroundImageUrl);
  const useHalftoneHero = !isThemeLoading && heroBackdropStyle === 'halftone';
  const heroShowHalo = !isThemeLoading && (theme.heroShowHalo ?? false);
  const hasDisabledRibbonTrack = Boolean(theme.heroRibbonTracks?.some(tr => tr?.enabled === false));
  const hasVisibleRibbonTrack = [0, 1, 2].some(i => theme.heroRibbonTracks?.[i]?.enabled !== false);
  const hasCustomRibbonScale =
    Boolean(theme.heroRibbonScalePercent && theme.heroRibbonScalePercent !== 100) ||
    Boolean(theme.heroRibbonTracks?.some(tr => tr?.scalePercent !== undefined && tr.scalePercent !== 100));
  const hasCustomRibbonTilt = Boolean(theme.heroRibbonTracks?.some(tr => tr?.rotationDeg !== undefined));
  const hasCustomRibbonPosition =
    Boolean(theme.heroRibbonOffsetX || theme.heroRibbonOffsetY) ||
    Boolean(theme.heroRibbonTracks?.some(tr => Boolean(tr?.offsetX || tr?.offsetY)));
  const hasCustomRibbonTracks = Boolean(
    hasDisabledRibbonTrack ||
      hasCustomRibbonScale ||
      hasCustomRibbonTilt ||
      hasCustomRibbonPosition ||
      theme.heroRibbonTracks?.some(tr => Boolean(tr?.imageUrl?.trim() || tr?.backgroundColor?.trim() || tr?.textColor?.trim()))
  );
  const showDynamicRibbon =
    !isThemeLoading &&
    theme.heroRibbonEnabled !== false &&
    hasVisibleRibbonTrack &&
    Boolean(theme.heroRibbonText?.trim() || hasCustomRibbonTracks || (!isLegacy && theme.heroRibbonEnabled));
  const showLegacyBrandRibbon =
    !isThemeLoading && isLegacy && !theme.updatedAt && theme.heroRibbonEnabled !== false && !hasCustomRibbonTracks;
  const hasAnyRibbon = showDynamicRibbon || showLegacyBrandRibbon;
  const exposition = theme.themeExposition;
  const showExpositionBand =
    !isThemeLoading && showHero && (exposition?.enabled !== false);
  const resp = theme.responsive;
  const sec2Align = exposition?.textAlign || 'left';
  const sec2ContainerMax =
    exposition?.containerWidth === 'narrow'
      ? 'max-w-3xl'
      : exposition?.containerWidth === 'medium'
        ? 'max-w-5xl'
        : 'max-w-7xl';
  const maxTeamPoints = useMemo(
    () => Math.max(0, ...sortedTeams.map(team => team.totalPoints || 0)),
    [sortedTeams]
  );
  const heroOverlayOpacityPct =
    typeof theme.heroOverlayOpacity === 'number'
      ? Math.min(95, Math.max(0, theme.heroOverlayOpacity))
      : hasCustomHeroBg
        ? 55
        : 0;
  const heroOverlayHex = theme.heroOverlayColor?.trim() || '#1C1917';
  const heroOverlayRgb = /^#([0-9a-fA-F]{6})$/.test(heroOverlayHex)
    ? `${parseInt(heroOverlayHex.slice(1, 3), 16)}, ${parseInt(heroOverlayHex.slice(3, 5), 16)}, ${parseInt(heroOverlayHex.slice(5, 7), 16)}`
    : '28, 25, 23';
  const isTransparentNav = theme.navStyle === 'transparent-overlay';
  const isFullscreenHero = theme.heroHeightMode !== 'compact';

  return (
    <PublicLayout fullBleed>
      <div
        className="font-body antialiased w-full"
        style={{
          color: 'var(--fest-text, #F4EFE6)',
          backgroundColor: 'var(--fest-surface, #1E1B19)',
        }}
      >
        <div
          className={
            containerMode === 'boxed'
              ? 'max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6 space-y-6'
              : containerMode === 'floating'
                ? 'max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-6 space-y-6'
                : 'w-full'
          }
        >
          {/* ABOVE-HERO ELEMENTOR BUILDER CONTAINERS */}
          <ElementorSectionRenderer
            sections={theme.builderSections}
            placement="above-hero"
            locale={activeLocale}
          />

          {/* ========================================================= */}
          {/* 1. EDITORIAL HERO SECTION                                 */}
          {/* ========================================================= */}
          {showHero && (
            <section
              className={`relative z-20 w-full overflow-x-clip overflow-y-visible border-b ${
                useHalftoneHero ? 'inspirath-halftone-hero' : 'fest-editorial-hero'
              } ${isFullscreenHero ? 'min-h-[88svh] flex flex-col justify-center' : ''}`}
              style={{
                color: 'var(--fest-hero-body-color, #E5DDD1)',
                borderRadius: containerMode === 'full-bleed' ? '0px' : 'var(--fest-radius, 0.875rem)',
                borderColor: 'rgba(255, 255, 255, 0.08)',
                ...(hasCustomHeroBg
                  ? {
                      backgroundColor: 'var(--fest-surface, #1E1B19)',
                      backgroundImage: `url("${theme.heroBackgroundImageUrl}")`,
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                      backgroundRepeat: 'no-repeat',
                    }
                  : {}),
              }}
              id="home"
            >
              {heroOverlayOpacityPct > 0 && hasCustomHeroBg && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-0"
                  style={{
                    background: `linear-gradient(105deg, rgba(${heroOverlayRgb}, ${(heroOverlayOpacityPct / 100).toFixed(2)}) 0%, rgba(${heroOverlayRgb}, ${((heroOverlayOpacityPct * 0.6) / 100).toFixed(2)}) 45%, rgba(${heroOverlayRgb}, ${((heroOverlayOpacityPct * 0.25) / 100).toFixed(2)}) 100%)`,
                  }}
                />
              )}
              {(theme.heroNoiseTexture ?? true) && (
                <div aria-hidden="true" className="fest-paper-grain pointer-events-none absolute inset-0 z-0 opacity-70" />
              )}

              <div className="relative z-[1] w-full">
              {(() => {
                const heroDesk = resolveHeroThemeForDevice(theme, 'desktop');
                const heroTab = resolveHeroThemeForDevice(theme, 'tablet');
                const heroMob = resolveHeroThemeForDevice(theme, 'mobile');
                const primaryActive = !theme.hideHeroPrimaryArtwork;

                const primaryOverrides = {
                  tablet: {
                    posX: heroTab.artworkPosX,
                    posY: heroTab.artworkPosY,
                    offsetX: heroTab.artworkOffsetX,
                    offsetY: heroTab.artworkOffsetY,
                    zIndex: heroTab.artworkZIndex,
                    opacity: heroTab.artworkOpacity,
                  },
                  mobile: {
                    posX: heroMob.artworkPosX,
                    posY: heroMob.artworkPosY,
                    offsetX: heroMob.artworkOffsetX,
                    offsetY: heroMob.artworkOffsetY,
                    zIndex: heroMob.artworkZIndex,
                    opacity: heroMob.artworkOpacity,
                  },
                };

                const renderHeroFloatingLayer = (targetLayer: 'behind-text' | 'in-front') => {
                  const defaultZ = targetLayer === 'behind-text' ? 4 : 25;
                  const entries: Array<{
                    key: string;
                    url: string;
                    alt: string;
                    dropShadow: boolean;
                    animation?: HeroArtworkItem['animation'];
                    vis: { hideOnDesktop?: boolean; hideOnTablet?: boolean; hideOnMobile?: boolean };
                    boxStyle: React.CSSProperties;
                    mediaStyle: React.CSSProperties;
                  }> = [];

                  if (primaryActive && theme.heroArtworkUrl?.trim()) {
                    const pVis = {
                      hideOnDesktop: Boolean(resp?.desktop?.hideHeroArtwork) || heroDesk.artworkLayer !== targetLayer,
                      hideOnTablet: Boolean(resp?.tablet?.hideHeroArtwork) || heroTab.artworkLayer !== targetLayer,
                      hideOnMobile: Boolean(resp?.mobile?.hideHeroArtwork) || heroMob.artworkLayer !== targetLayer,
                    };
                    if (!pVis.hideOnDesktop || !pVis.hideOnTablet || !pVis.hideOnMobile) {
                      entries.push({
                        key: `primary-hero-art-${targetLayer}`,
                        url: theme.heroArtworkUrl,
                        alt: `${festivalTitle} Artwork`,
                        dropShadow: true,
                        animation: theme.heroArtworkAnimation,
                        vis: pVis,
                        boxStyle: {
                          ...buildResponsiveBoxStyle(
                            {
                              positionMode: 'free',
                              posX: heroDesk.artworkPosX,
                              posY: heroDesk.artworkPosY,
                              offsetX: heroDesk.artworkOffsetX,
                              offsetY: heroDesk.artworkOffsetY,
                              zIndex: heroDesk.artworkZIndex ?? defaultZ,
                              opacity: heroDesk.artworkOpacity,
                            },
                            {
                              tablet: { ...primaryOverrides.tablet, positionMode: 'free' },
                              mobile: { ...primaryOverrides.mobile, positionMode: 'free' },
                            },
                            { zIndex: defaultZ }
                          ),
                          ['--rm-w' as string]: `${Math.min(140, Math.round(45 * (heroDesk.artworkScalePercent / 100)))}%`,
                          ['--rm-tab-w' as string]: `${Math.min(140, Math.round(45 * (heroTab.artworkScalePercent / 100)))}%`,
                          ['--rm-mob-w' as string]: `${Math.min(140, Math.round(45 * (heroMob.artworkScalePercent / 100)))}%`,
                          width: `var(--rm-w)`,
                        },
                        mediaStyle: {
                          ['--rm-w' as string]: '100%',
                          ['--rm-mh' as string]: `${Math.round(380 * (heroDesk.artworkScalePercent / 100))}px`,
                          ['--rm-tab-mh' as string]: `${Math.round(380 * (heroTab.artworkScalePercent / 100))}px`,
                          ['--rm-mob-mh' as string]: `${Math.round(380 * (heroMob.artworkScalePercent / 100))}px`,
                        },
                      });
                    }
                  }

                  for (const [idx, artItem] of (theme.heroArtworks || []).entries()) {
                    if (!artItem?.url?.trim()) continue;
                    const deskL = artItem.layer || 'stage';
                    const tabL = artItem.responsiveOverrides?.tablet?.layer ?? deskL;
                    const mobL = artItem.responsiveOverrides?.mobile?.layer ?? deskL;
                    const aVis = {
                      hideOnDesktop: Boolean(artItem.hideOnDesktop) || deskL !== targetLayer,
                      hideOnTablet: Boolean(artItem.hideOnTablet) || tabL !== targetLayer,
                      hideOnMobile: Boolean(artItem.hideOnMobile) || mobL !== targetLayer,
                    };
                    if (aVis.hideOnDesktop && aVis.hideOnTablet && aVis.hideOnMobile) continue;
                    entries.push({
                      key: `${artItem.id || `hero-${idx}`}-${targetLayer}`,
                      url: artItem.url,
                      alt: artItem.alt || '',
                      dropShadow: artItem.dropShadow !== false,
                      animation: artItem.animation,
                      vis: aVis,
                      boxStyle: {
                        ...buildResponsiveBoxStyle(
                          {
                            positionMode: 'free',
                            posX: artItem.posX ?? 50,
                            posY: artItem.posY ?? 50,
                            offsetX: artItem.offsetX ?? 0,
                            offsetY: artItem.offsetY ?? 0,
                            zIndex: artItem.zIndex ?? defaultZ,
                            opacity: artItem.opacity ?? 100,
                          },
                          {
                            ...(artItem.responsiveOverrides?.tablet
                              ? { tablet: { ...artItem.responsiveOverrides.tablet, positionMode: 'free' } }
                              : {}),
                            ...(artItem.responsiveOverrides?.mobile
                              ? { mobile: { ...artItem.responsiveOverrides.mobile, positionMode: 'free' } }
                              : {}),
                          },
                          { zIndex: defaultZ }
                        ),
                        width: `${Math.min(140, Math.max(10, Math.round(Number(artItem.widthPct) || 40)))}%`,
                      },
                      mediaStyle: {
                        ['--rm-w' as string]: '100%',
                        ['--rm-mh' as string]: `${Math.min(900, Math.max(40, Math.round(Number(artItem.maxHeightPx) || 340)))}px`,
                        ...(artItem.responsiveOverrides?.tablet?.maxHeightPx !== undefined
                          ? { ['--rm-tab-mh' as string]: `${artItem.responsiveOverrides.tablet.maxHeightPx}px` }
                          : {}),
                        ...(artItem.responsiveOverrides?.mobile?.maxHeightPx !== undefined
                          ? { ['--rm-mob-mh' as string]: `${artItem.responsiveOverrides.mobile.maxHeightPx}px` }
                          : {}),
                      },
                    });
                  }

                  if (entries.length === 0) return null;
                  return (
                    <div className="pointer-events-none absolute inset-0 overflow-visible" aria-hidden="true">
                      {entries.map(entry => (
                        <div
                          key={entry.key}
                          data-resp-box="true"
                          {...getDeviceHideAttrs(entry.vis)}
                          style={entry.boxStyle}
                        >
                          <img
                            src={entry.url}
                            alt={entry.alt}
                            data-resp-media="true"
                            className={`w-full h-auto object-contain select-none ${
                              entry.dropShadow ? 'drop-shadow-2xl' : ''
                            }`}
                            style={{
                              ...entry.mediaStyle,
                              ...buildWidgetAnimationStyle(
                                entry.animation || {
                                  preset: 'float-slow',
                                  durationMs: 3600,
                                  delayMs: 0,
                                  iteration: 'infinite',
                                }
                              ),
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  );
                };

                return (
                  <>
                    {renderHeroFloatingLayer('behind-text')}
                    <div
                      className={`max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 relative fest-hero-padding ${
                        isTransparentNav ? 'pt-28 sm:pt-32' : ''
                      } ${hasAnyRibbon ? 'pb-24 sm:pb-28' : ''}`}
                    >
                      <div className={`grid grid-cols-1 gap-10 lg:gap-12 items-center ${heroLayout === 'centered' ? 'text-center justify-items-center' : 'lg:grid-cols-12'}`}>
                        {/* Left Hero Identity Column */}
                        <div
                          data-desk-hide={resp?.desktop?.hideHeroText ? 'true' : undefined}
                          data-tab-hide={resp?.tablet?.hideHeroText ? 'true' : undefined}
                          data-mob-hide={resp?.mobile?.hideHeroText ? 'true' : undefined}
                          data-mob-align={resp?.mobile?.heroTextAlign}
                          data-tab-align={resp?.tablet?.heroTextAlign}
                          data-desk-align={resp?.desktop?.heroTextAlign}
                          data-resp-box="true"
                          style={buildResponsiveBoxStyle(
                            {
                              positionMode: 'flow',
                              offsetX: heroDesk.textOffsetX,
                              offsetY: heroDesk.textOffsetY,
                              zIndex: heroDesk.textZIndex,
                            },
                            {
                              tablet: {
                                offsetX: heroTab.textOffsetX,
                                offsetY: heroTab.textOffsetY,
                                zIndex: heroTab.textZIndex,
                              },
                              mobile: {
                                offsetX: heroMob.textOffsetX,
                                offsetY: heroMob.textOffsetY,
                                zIndex: heroMob.textZIndex,
                              },
                            }
                          )}
                          className={`min-w-0 w-full ${heroLayout === 'centered' ? 'flex flex-col items-center max-w-3xl' : 'lg:col-span-7 flex flex-col items-start'}`}
                        >
                          {/* Edition / Institution Kicker */}
                          {showHeroBadge && (
                            <div
                              data-desk-hide={resp?.desktop?.hideHeroBadge ? 'true' : undefined}
                              data-tab-hide={resp?.tablet?.hideHeroBadge ? 'true' : undefined}
                              data-mob-hide={resp?.mobile?.hideHeroBadge ? 'true' : undefined}
                              className="inline-flex items-center gap-2.5 max-w-full mb-4 sm:mb-5"
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: 'var(--fest-accent, #E6B450)' }}
                              />
                              <span
                                className="fest-kicker break-words [overflow-wrap:anywhere]"
                                style={{ color: 'var(--fest-hero-badge-color, var(--fest-accent, #E6B450))' }}
                              >
                                {institutionTitle}{localizedTheme.year ? ` · ${localizedTheme.year}` : ''}
                              </span>
                            </div>
                          )}

                          {theme.heroTitleImageUrl ? (
                            <div className="w-full max-w-3xl mb-6 space-y-3 min-w-0">
                              <img
                                src={theme.heroTitleImageUrl}
                                alt={festivalTitle}
                                className="w-full h-auto max-h-52 object-contain object-left select-none"
                              />
                              {taglineTitle && (
                                <p
                                  className="text-base sm:text-xl font-bold tracking-wide break-words [overflow-wrap:anywhere]"
                                  style={{ color: 'var(--fest-hero-tagline-color, var(--fest-accent, #E6B450))' }}
                                >
                                  {taglineTitle}
                                </p>
                              )}
                              {heroNarrative && heroLayout !== 'compact' && (
                                <p
                                  className="fest-hero-body opacity-90 leading-relaxed max-w-2xl whitespace-pre-line break-words [overflow-wrap:anywhere]"
                                  style={{ color: 'var(--fest-hero-body-color, #E5DDD1)' }}
                                >
                                  {heroNarrative}
                                </p>
                              )}
                            </div>
                          ) : isThemeLoading ? (
                            <div className="w-full max-w-2xl mb-6 space-y-4">
                              <div className="h-12 sm:h-16 w-3/4 rounded-xl bg-white/10 animate-pulse" />
                              <div className="h-5 w-1/2 rounded-lg bg-white/10 animate-pulse" />
                            </div>
                          ) : (
                            <div className="w-full max-w-3xl mb-6 space-y-3 min-w-0">
                              <h1
                                className="font-brand festival-name fest-hero-title font-extrabold tracking-tight leading-[1.06] break-words [overflow-wrap:anywhere]"
                                style={{ color: 'var(--fest-hero-title-color, #FFFDF8)' }}
                              >
                                {festivalTitle}
                              </h1>
                              {taglineTitle && (
                                <p
                                  data-desk-hide={resp?.desktop?.hideHeroTagline ? 'true' : undefined}
                                  data-tab-hide={resp?.tablet?.hideHeroTagline ? 'true' : undefined}
                                  data-mob-hide={resp?.mobile?.hideHeroTagline ? 'true' : undefined}
                                  className="text-base sm:text-xl font-bold tracking-wide break-words [overflow-wrap:anywhere]"
                                  style={{ color: 'var(--fest-hero-tagline-color, var(--fest-accent, #E6B450))' }}
                                >
                                  {taglineTitle}
                                </p>
                              )}
                              {heroNarrative && heroLayout !== 'compact' && (
                                <p
                                  data-desk-hide={resp?.desktop?.hideHeroBannerText ? 'true' : undefined}
                                  data-tab-hide={resp?.tablet?.hideHeroBannerText ? 'true' : undefined}
                                  data-mob-hide={resp?.mobile?.hideHeroBannerText ? 'true' : undefined}
                                  className="fest-hero-body opacity-90 leading-relaxed max-w-2xl whitespace-pre-line break-words [overflow-wrap:anywhere]"
                                  style={{ color: 'var(--fest-hero-body-color, #E5DDD1)' }}
                                >
                                  {heroNarrative}
                                </p>
                              )}
                            </div>
                          )}

                          {/* Editorial Torn-Chip Dates & Outlined Location Badges */}
                          <div
                            data-desk-hide={resp?.desktop?.hideHeroChips ? 'true' : undefined}
                            data-tab-hide={resp?.tablet?.hideHeroChips ? 'true' : undefined}
                            data-mob-hide={resp?.mobile?.hideHeroChips ? 'true' : undefined}
                            className="flex flex-wrap items-center gap-3 mb-7"
                          >
                            <div
                              className="fest-torn-chip inline-flex items-center gap-2 py-2 px-4 text-xs font-extrabold uppercase tracking-wider shadow-md"
                              style={{
                                backgroundColor: 'var(--fest-hero-chip-bg, var(--fest-accent, #E6B450))',
                                color: '#1E1B19',
                              }}
                            >
                              <CalendarDays className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>{formattedDays}</span>
                            </div>

                            <div
                              className="inline-flex max-w-full items-center gap-2 py-2 px-4 rounded-lg border text-xs font-semibold uppercase tracking-wider"
                              style={{
                                backgroundColor: 'rgba(0, 0, 0, 0.25)',
                                borderColor: 'var(--fest-hero-chip-border, rgba(255, 255, 255, 0.16))',
                                color: 'var(--fest-hero-body-color, #F4EFE6)',
                              }}
                            >
                              <MapPin className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--fest-accent, #E6B450)' }} aria-hidden="true" />
                              <span className="min-w-0 truncate max-w-[260px]">
                                {localizedTheme.location?.trim() ? locationTitle : locationTitle}
                              </span>
                            </div>
                          </div>

                          {/* Editorial Primary Torn CTA & Secondary Programme / Championship CTA */}
                          {(() => {
                            const showPrimaryHeroCta =
                              showResultsPage ||
                              Boolean(
                                theme.heroPrimaryCtaLabel?.trim() ||
                                  theme.heroPrimaryCtaHref?.trim()
                              );
                            const showSecondaryHeroCta =
                              showSchedulePage ||
                              showChampionshipPage ||
                              Boolean(
                                theme.heroSecondaryCtaLabel?.trim() ||
                                  theme.heroSecondaryCtaHref?.trim()
                              );
                            if (!showPrimaryHeroCta && !showSecondaryHeroCta) return null;
                            return (
                              <div
                                data-desk-hide={resp?.desktop?.hideHeroCtas ? 'true' : undefined}
                                data-tab-hide={resp?.tablet?.hideHeroCtas ? 'true' : undefined}
                                data-mob-hide={resp?.mobile?.hideHeroCtas ? 'true' : undefined}
                                className="flex flex-wrap items-center gap-3.5"
                              >
                                {showPrimaryHeroCta && (
                                  <Link
                                    className="fest-torn-btn max-w-full px-5 sm:px-6 py-3 text-center text-xs sm:text-sm uppercase tracking-[0.1em] sm:tracking-[0.14em] font-extrabold shadow-lg inline-flex items-center justify-center gap-2 cursor-pointer sm:whitespace-nowrap"
                                    style={{
                                      backgroundColor: 'var(--fest-hero-cta-bg, var(--fest-secondary, #C63D2F))',
                                      color: 'var(--fest-hero-cta-text, #FFFDF8)',
                                    }}
                                    data-path="results-directory"
                                    href={theme.heroPrimaryCtaHref?.trim() || (showResultsPage ? portalUrls.publicDirectory : '#latest-results')}
                                  >
                                    <span>{theme.heroPrimaryCtaLabel?.trim() || t.exploreResults}</span>
                                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                                  </Link>
                                )}

                                {showSecondaryHeroCta && (
                                  <Link
                                    className="max-w-full px-5 py-3 rounded-lg text-center text-xs sm:text-sm uppercase tracking-[0.1em] sm:tracking-[0.14em] font-bold border inline-flex items-center justify-center gap-2 bg-black/20 hover:bg-white/10 transition-colors cursor-pointer sm:whitespace-nowrap"
                                    style={{
                                      borderColor: 'var(--fest-hero-secondary-cta-border, rgba(255, 255, 255, 0.22))',
                                      color: 'var(--fest-hero-secondary-cta-color, #F4EFE6)',
                                    }}
                                    data-path="programme"
                                    href={
                                      theme.heroSecondaryCtaHref?.trim() ||
                                      (showSchedulePage ? portalUrls.publicSchedule : portalUrls.publicChampionship)
                                    }
                                  >
                                    <span>
                                      {theme.heroSecondaryCtaLabel?.trim() ||
                                        (showSchedulePage ? t.navSchedule : t.teamChampionship)}
                                    </span>
                                  </Link>
                                )}
                              </div>
                            );
                          })()}

                          {theme.heroAccentLine?.trim() && (
                            <p
                              className="mt-6 text-lg sm:text-2xl font-extrabold tracking-wide bg-clip-text text-transparent"
                              style={{
                                backgroundImage: `linear-gradient(90deg, ${theme.heroAccentGradientFrom || '#4D8F63'}, ${theme.heroAccentGradientTo || theme.accentColor || '#E6B450'})`,
                              }}
                            >
                              {theme.heroAccentLine.trim()}
                            </p>
                          )}
                        </div>

                        {/* Right Hero Visual Stage */}
                        {(() => {
                          const hasHeroRightBuilder = (theme.builderSections || []).some(
                            s => s.placement === 'hero-right' && s.visible !== false
                          );
                          const hasAnyStageArt = (theme.heroArtworks || []).some(item => {
                            if (!item?.url?.trim()) return false;
                            const dL = item.layer || 'stage';
                            const tL = item.responsiveOverrides?.tablet?.layer ?? dL;
                            const mL = item.responsiveOverrides?.mobile?.layer ?? dL;
                            return (
                              (!item.hideOnDesktop && dL === 'stage') ||
                              (!item.hideOnTablet && tL === 'stage') ||
                              (!item.hideOnMobile && mL === 'stage')
                            );
                          });
                          const primaryHasStage =
                            primaryActive &&
                            Boolean(theme.heroArtworkUrl?.trim()) &&
                            ((!resp?.desktop?.hideHeroArtwork && heroDesk.artworkLayer === 'stage') ||
                              (!resp?.tablet?.hideHeroArtwork && heroTab.artworkLayer === 'stage') ||
                              (!resp?.mobile?.hideHeroArtwork && heroMob.artworkLayer === 'stage'));
                          const hasStageImages = primaryHasStage || hasAnyStageArt;
                          if (
                            ((theme.hideHeroPrimaryArtwork && !heroShowHalo) || (!isLegacy && !theme.hideHeroPrimaryArtwork && (!showHeroStats || heroLayout === 'compact'))) &&
                            !hasHeroRightBuilder &&
                            !hasStageImages
                          ) {
                            return null;
                          }
                          const primaryBoxStyle = buildResponsiveBoxStyle(
                            {
                              positionMode: 'flow',
                              offsetX: heroDesk.artworkOffsetX,
                              offsetY: heroDesk.artworkOffsetY,
                              zIndex: heroDesk.artworkZIndex ?? 10,
                              opacity: heroDesk.artworkOpacity,
                            },
                            {
                              tablet: {
                                offsetX: heroTab.artworkOffsetX,
                                offsetY: heroTab.artworkOffsetY,
                                zIndex: heroTab.artworkZIndex,
                                opacity: heroTab.artworkOpacity,
                              },
                              mobile: {
                                offsetX: heroMob.artworkOffsetX,
                                offsetY: heroMob.artworkOffsetY,
                                zIndex: heroMob.artworkZIndex,
                                opacity: heroMob.artworkOpacity,
                              },
                            }
                          );

                          return (
                            <div
                              className={`${heroLayout === 'centered' ? 'w-full max-w-md' : 'lg:col-span-5'} relative flex flex-col items-center justify-center gap-4 min-w-0`}
                            >
                              {heroShowHalo && (
                                <div className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center">
                                  <div className="w-[380px] h-[380px] sm:w-[440px] sm:h-[440px] rounded-full border border-[rgba(var(--fest-accent-rgb,230,180,80),0.22)] fest-spin-slow" />
                                </div>
                              )}
                              {hasHeroRightBuilder && (
                                <div className="w-full">
                                  <ElementorSectionRenderer
                                    sections={theme.builderSections}
                                    placement="hero-right"
                                    locale={activeLocale}
                                  />
                                </div>
                              )}
                              {hasStageImages ? (
                                <div className="w-full flex flex-col items-center gap-4 max-w-lg">
                                  {primaryHasStage && theme.heroArtworkUrl?.trim() && (
                                    <div
                                      data-resp-box="true"
                                      data-desk-hide={Boolean(resp?.desktop?.hideHeroArtwork) || heroDesk.artworkLayer !== 'stage' ? 'true' : undefined}
                                      data-tab-hide={Boolean(resp?.tablet?.hideHeroArtwork) || heroTab.artworkLayer !== 'stage' ? 'true' : undefined}
                                      data-mob-hide={Boolean(resp?.mobile?.hideHeroArtwork) || heroMob.artworkLayer !== 'stage' ? 'true' : undefined}
                                      className="w-full flex flex-col items-center"
                                      style={primaryBoxStyle}
                                    >
                                      <img
                                        src={theme.heroArtworkUrl}
                                        alt={`${festivalTitle} Artwork`}
                                        data-resp-media="true"
                                        className="h-auto object-contain select-none drop-shadow-2xl"
                                        style={{
                                          ['--rm-w' as string]: `${Math.min(100, Math.round(88 * (heroDesk.artworkScalePercent / 100)))}%`,
                                          ['--rm-mh' as string]: `${Math.round(380 * (heroDesk.artworkScalePercent / 100))}px`,
                                          ['--rm-tab-w' as string]: `${Math.min(100, Math.round(88 * (heroTab.artworkScalePercent / 100)))}%`,
                                          ['--rm-tab-mh' as string]: `${Math.round(380 * (heroTab.artworkScalePercent / 100))}px`,
                                          ['--rm-mob-w' as string]: `${Math.min(100, Math.round(88 * (heroMob.artworkScalePercent / 100)))}%`,
                                          ['--rm-mob-mh' as string]: `${Math.round(380 * (heroMob.artworkScalePercent / 100))}px`,
                                          ...(theme.heroArtworkAnimation
                                            ? buildWidgetAnimationStyle(theme.heroArtworkAnimation)
                                            : buildWidgetAnimationStyle({ preset: 'float-slow', durationMs: 3600, delayMs: 0, iteration: 'infinite' })),
                                        }}
                                      />
                                    </div>
                                  )}
                                  {hasAnyStageArt && (
                                    <div className="w-full flex flex-wrap items-center justify-center gap-4">
                                      {(theme.heroArtworks || []).map((artItem, idx) => {
                                        if (!artItem?.url?.trim()) return null;
                                        const deskL = artItem.layer || 'stage';
                                        const tabL = artItem.responsiveOverrides?.tablet?.layer ?? deskL;
                                        const mobL = artItem.responsiveOverrides?.mobile?.layer ?? deskL;
                                        const sVis = {
                                          hideOnDesktop: Boolean(artItem.hideOnDesktop) || deskL !== 'stage',
                                          hideOnTablet: Boolean(artItem.hideOnTablet) || tabL !== 'stage',
                                          hideOnMobile: Boolean(artItem.hideOnMobile) || mobL !== 'stage',
                                        };
                                        if (sVis.hideOnDesktop && sVis.hideOnTablet && sVis.hideOnMobile) return null;
                                        return (
                                          <div
                                            key={artItem.id || `hero-art-${idx}`}
                                            data-resp-box="true"
                                            {...getDeviceHideAttrs(sVis)}
                                            className="flex items-center justify-center"
                                            style={{
                                              ...buildResponsiveBoxStyle(
                                                {
                                                  positionMode: 'flow',
                                                  offsetX: artItem.offsetX ?? 0,
                                                  offsetY: artItem.offsetY ?? 0,
                                                  zIndex: artItem.zIndex ?? 10,
                                                  opacity: artItem.opacity ?? 100,
                                                },
                                                artItem.responsiveOverrides
                                              ),
                                              width: `${Math.min(100, Math.max(10, Math.round(Number(artItem.widthPct) || 85)))}%`,
                                            }}
                                          >
                                            <img
                                              src={artItem.url}
                                              alt={artItem.alt || `${festivalTitle} Artwork ${idx + 1}`}
                                              data-resp-media="true"
                                              className={`w-full h-auto object-contain select-none ${
                                                artItem.dropShadow !== false ? 'drop-shadow-2xl' : ''
                                              }`}
                                              style={{
                                                ['--rm-w' as string]: '100%',
                                                ['--rm-mh' as string]: `${Math.min(900, Math.max(40, Math.round(Number(artItem.maxHeightPx) || 320)))}px`,
                                                ...buildWidgetAnimationStyle(
                                                  artItem.animation || {
                                                    preset: 'float-slow',
                                                    durationMs: 3600,
                                                    delayMs: 0,
                                                    iteration: 'infinite',
                                                  }
                                                ),
                                              }}
                                            />
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              ) : hasHeroRightBuilder ? null : isThemeLoading ? (
                                <div className="w-full max-w-sm aspect-square rounded-3xl border border-white/10 bg-white/5 animate-pulse" />
                              ) : primaryActive ? (
                                <TornEdgeCard
                                  className="w-full max-w-sm rounded-2xl bg-[#272320]/90 p-7 text-center shadow-2xl"
                                  strokeColor="rgba(230, 180, 80, 0.45)"
                                >
                                  <div className="space-y-5">
                                    {localizedTheme.logoUrl ? (
                                      <img
                                        src={localizedTheme.logoUrl}
                                        alt={festivalTitle}
                                        className="mx-auto h-32 w-32 rounded-2xl object-contain bg-white/95 p-3 shadow-lg"
                                      />
                                    ) : (
                                      <div
                                        className="mx-auto h-28 w-28 rounded-2xl flex items-center justify-center text-5xl font-extrabold text-[#1E1B19] shadow-xl"
                                        style={{ backgroundColor: 'var(--fest-accent, #E6B450)' }}
                                      >
                                        {festivalTitle.charAt(0).toUpperCase()}
                                      </div>
                                    )}
                                    <div className="space-y-1">
                                      <p className="font-brand festival-name text-lg font-bold text-[#F4EFE6] uppercase tracking-wider">
                                        {festivalTitle}
                                      </p>
                                      <p className="text-xs text-[#BDB4A6]">{formattedDates}</p>
                                    </div>
                                    <div className="grid grid-cols-3 gap-1.5 sm:gap-2 pt-4 border-t border-white/10 text-center">
                                      <div className="min-w-0">
                                        <p className="text-lg font-extrabold tabular-nums text-[#F4EFE6]">{competitions.length}</p>
                                        <p className="text-[10px] uppercase tracking-normal sm:tracking-wider text-[#BDB4A6] leading-tight break-words">Events</p>
                                      </div>
                                      <div className="min-w-0">
                                        <p className="text-lg font-extrabold tabular-nums" style={{ color: 'var(--fest-accent, #E6B450)' }}>
                                          {publishedResults.length}
                                        </p>
                                        <p className="text-[10px] uppercase tracking-normal sm:tracking-wider text-[#BDB4A6] leading-tight break-words">{t.publishedBadge}</p>
                                      </div>
                                      <div className="min-w-0">
                                        <p className="text-lg font-extrabold tabular-nums text-[#F4EFE6]">{teams.length}</p>
                                        <p className="text-[10px] uppercase tracking-normal sm:tracking-wider text-[#BDB4A6] leading-tight break-words">Teams</p>
                                      </div>
                                    </div>
                                  </div>
                                </TornEdgeCard>
                              ) : null}
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    {renderHeroFloatingLayer('in-front')}
                  </>
                );
              })()}
              </div>

              <div
                data-mob-hide={resp?.mobile?.hideHeroRibbon ? 'true' : undefined}
                data-tab-hide={resp?.tablet?.hideHeroRibbon ? 'true' : undefined}
                data-desk-hide={resp?.desktop?.hideHeroRibbon ? 'true' : undefined}
              >
                {showLegacyBrandRibbon && <AnimatedBrandRibbon />}
                {showDynamicRibbon && (
                  <DynamicHeroRibbon
                    text={theme.heroRibbonText || festivalTitle}
                    tracks={theme.heroRibbonTracks}
                    scalePercent={theme.heroRibbonScalePercent}
                    offsetX={theme.heroRibbonOffsetX}
                    offsetY={theme.heroRibbonOffsetY}
                  />
                )}
              </div>
            </section>
          )}

          {/* ========================================================= */}
          {/* 2. EDITORIAL THEME MANIFESTO BAND                         */}
          {/* ========================================================= */}
          {showExpositionBand && (() => {
            const customExpoBg = exposition?.backgroundColor?.trim();
            const isLegacyYellowExpo = customExpoBg?.toUpperCase() === '#FDBF0F';
            const effectiveBg = isLegacyYellowExpo || !customExpoBg ? 'var(--fest-surface, #1E1B19)' : customExpoBg;
            const effectiveText = isLegacyYellowExpo || !exposition?.textColor?.trim() ? 'var(--fest-text, #F4EFE6)' : exposition.textColor.trim();
            return (
              <section
                className={`relative z-0 w-full border-b border-white/10 pb-16 sm:pb-20 overflow-x-clip ${
                  hasAnyRibbon ? 'pt-28 sm:pt-32' : 'pt-14 sm:pt-20'
                }`}
                style={{
                  backgroundColor: effectiveBg,
                  color: effectiveText,
                }}
              >
                <div className={`${sec2ContainerMax} mx-auto px-4 sm:px-6 lg:px-8`}>
                  <div className={`grid grid-cols-1 gap-10 lg:gap-14 items-center ${sec2Align === 'center' ? 'text-center justify-items-center' : 'lg:grid-cols-[1.15fr_1fr]'}`}>
                    <div
                      data-mob-align={resp?.mobile?.section2TextAlign || sec2Align}
                      data-tab-align={resp?.tablet?.section2TextAlign || sec2Align}
                      data-desk-align={resp?.desktop?.section2TextAlign || sec2Align}
                      className={`flex flex-col min-w-0 ${
                        sec2Align === 'center'
                          ? 'text-center items-center max-w-3xl'
                          : sec2Align === 'right'
                            ? 'text-right items-end'
                            : 'text-left items-start'
                      }`}
                    >
                      <span className="fest-kicker mb-3">
                        {exposition?.eyebrow?.trim() || 'The Theme'}
                      </span>
                      <h2
                        className="fest-sec2-head font-extrabold tracking-tight leading-[1.08] mb-5 max-w-full break-words [overflow-wrap:anywhere] bg-clip-text text-transparent"
                        style={{
                          backgroundImage: `linear-gradient(95deg, #4D8F63 0%, ${theme.accentColor || '#E6B450'} 55%, #DF6B43 100%)`,
                          ...(exposition?.headingFont
                            ? { fontFamily: resolveGoogleFontFamily(exposition.headingFont, 'var(--fest-heading-font)') }
                            : {}),
                        }}
                      >
                        {exposition?.heading?.trim() || festivalTitle}
                      </h2>
                      <p
                        className="fest-sec2-body opacity-85 leading-[1.85] max-w-2xl whitespace-pre-line break-words [overflow-wrap:anywhere]"
                        style={
                          exposition?.bodyFont
                            ? { fontFamily: resolveGoogleFontFamily(exposition.bodyFont, 'var(--fest-body-font)') }
                            : undefined
                        }
                      >
                        {exposition?.body?.trim() ||
                          heroNarrative ||
                          `${festivalTitle} brings together youth artistry, literary dialogue, stage performance, and live competition standings across every division.`}
                      </p>

                      {Array.isArray(exposition?.blocks) && exposition.blocks.length > 0 && (
                        <div className={`mt-7 w-full grid grid-cols-1 gap-4 ${exposition.blocks.length >= 2 ? 'md:grid-cols-2' : ''}`}>
                          {exposition.blocks.map(blk => (
                            <div
                              key={blk.id}
                              {...getDeviceHideAttrs(blk)}
                              data-resp-box="true"
                              className="min-w-0 rounded-xl border border-white/10 p-5"
                              style={{
                                ...buildResponsiveBoxStyle(
                                  {
                                    positionMode: 'flow',
                                    offsetX: blk.offsetX ?? 0,
                                    offsetY: blk.offsetY ?? 0,
                                    zIndex: blk.zIndex ?? 10,
                                  },
                                  blk.responsiveOverrides
                                ),
                                backgroundColor: blk.backgroundColor || 'rgba(255,255,255,0.04)',
                                color: blk.textColor || effectiveText,
                              }}
                            >
                              {blk.heading && (
                                <h3 className="text-base font-bold uppercase tracking-wide mb-1.5">
                                  {blk.heading}
                                </h3>
                              )}
                              {blk.body && (
                                <p className="text-sm opacity-80 leading-relaxed whitespace-pre-line">
                                  {blk.body}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {sec2Align !== 'center' && (
                      <div className="relative flex items-center justify-center">
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 260 260"
                          className="pointer-events-none absolute w-[300px] h-[300px] sm:w-[360px] sm:h-[360px] opacity-[0.14] fest-spin-slow"
                        >
                          <circle cx="130" cy="130" r="120" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="4 6" />
                          <circle cx="130" cy="130" r="92" fill="none" stroke="currentColor" strokeWidth="0.9" strokeDasharray="2 8" />
                          <circle cx="130" cy="130" r="64" fill="none" stroke="currentColor" strokeWidth="0.8" />
                        </svg>
                        <TornEdgeCard
                          className="w-full max-w-md rounded-2xl bg-[#26221F] p-7 sm:p-8 shadow-2xl"
                          strokeColor="rgba(244, 239, 230, 0.35)"
                        >
                          <div className="space-y-4">
                            <span className="fest-kicker block">Festival Snapshot</span>
                            <div className="grid grid-cols-2 gap-4">
                              <div className="rounded-xl bg-black/25 p-4 border border-white/10">
                                <p className="text-2xl sm:text-3xl font-extrabold tabular-nums text-[#F4EFE6]">
                                  {competitions.length}
                                </p>
                                <p className="text-[11px] uppercase tracking-wider text-[#BDB4A6] mt-1">Competitions</p>
                              </div>
                              <div className="rounded-xl bg-black/25 p-4 border border-white/10">
                                <p className="text-2xl sm:text-3xl font-extrabold tabular-nums" style={{ color: 'var(--fest-accent, #E6B450)' }}>
                                  {publishedResults.length}
                                </p>
                                <p className="text-[11px] uppercase tracking-wider text-[#BDB4A6] mt-1">Results Live</p>
                              </div>
                              <div className="rounded-xl bg-black/25 p-4 border border-white/10">
                                <p className="text-2xl sm:text-3xl font-extrabold tabular-nums text-[#F4EFE6]">
                                  {teams.length}
                                </p>
                                <p className="text-[11px] uppercase tracking-wider text-[#BDB4A6] mt-1">Competing Teams</p>
                              </div>
                              <div className="rounded-xl bg-black/25 p-4 border border-white/10">
                                <p className="text-2xl sm:text-3xl font-extrabold tabular-nums text-[#F4EFE6]">
                                  {stages.length}
                                </p>
                                <p className="text-[11px] uppercase tracking-wider text-[#BDB4A6] mt-1">Active Stages</p>
                              </div>
                            </div>
                          </div>
                        </TornEdgeCard>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            );
          })()}

          {/* AFTER-HERO ELEMENTOR BUILDER CONTAINERS */}
          <ElementorSectionRenderer
            sections={theme.builderSections}
            placement="after-hero"
            locale={activeLocale}
          />

          {/* ========================================================= */}
          {/* 3. WHO'S LEADING + FIND A RESULT (MIDNIGHT NAVY BAND)     */}
          {/* ========================================================= */}
          {(showChampionship || showResults) && (() => {
            const champStyle = theme.sectionStyles?.championship;
            return (
              <section
                className="w-full fest-editorial-navy border-b border-white/10 py-14 sm:py-20"
                style={{
                  color: champStyle?.textColor || 'var(--fest-section-heading, #F4EFE6)',
                  ...buildSectionSurfaceStyle(champStyle),
                }}
                id="team-championship"
              >
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                  <div className="flex flex-wrap items-end justify-between gap-4 mb-10">
                    <div>
                      <span
                        className="fest-kicker block mb-2"
                        style={champStyle?.accentColor ? { color: champStyle.accentColor } : undefined}
                      >
                        {champStyle?.eyebrow?.trim() || t.ratifiedPortal}
                      </span>
                      <h2 className="text-3xl sm:text-4xl lg:text-[2.75rem] font-extrabold tracking-tight leading-tight">
                        {champStyle?.heading?.trim() || "Who's leading"}
                      </h2>
                    </div>
                    {showChampionship && showChampionshipPage && (
                      <Link
                        href={portalUrls.publicChampionship}
                        className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] hover:opacity-80 transition-opacity"
                        style={{ color: champStyle?.accentColor || 'var(--fest-accent, #E6B450)' }}
                      >
                        <span>{t.viewAllTeams}</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)] gap-10 lg:gap-12 items-start">
                    {/* Left: Sleek Leaderboard Rows */}
                    {showChampionship && (
                      <div className="space-y-5">
                        {teamsSyncState === 'loading' ? (
                          <div className="rounded-xl border border-white/10 bg-white/5 p-6 text-center text-sm opacity-75">
                            {t.loadingText}
                          </div>
                        ) : teamsSyncState === 'error' ? (
                          <div className="rounded-xl border border-white/10 bg-white/5 p-6 text-center text-sm opacity-75">
                            Championship standings are temporarily unavailable.
                          </div>
                        ) : sortedTeams.length === 0 ? (
                          <div className="rounded-xl border border-white/10 bg-white/5 p-8 text-center space-y-2">
                            <Trophy className="w-8 h-8 mx-auto opacity-70" style={{ color: 'var(--fest-accent, #E6B450)' }} />
                            <h3 className="text-base font-bold">Championship Standings Awaiting Tabulation</h3>
                          </div>
                        ) : (
                          sortedTeams.slice(0, 4).map((team, idx) => {
                            const isLeader = idx === 0;
                            const pct = maxTeamPoints > 0 ? Math.max(8, Math.round(((team.totalPoints || 0) / maxTeamPoints) * 100)) : 0;
                            return (
                              <div
                                key={team.id}
                                className="border-b border-white/10 pb-4 last:border-b-0"
                              >
                                <div className="flex items-baseline justify-between gap-4 mb-2.5">
                                  <div className="flex items-baseline gap-4 min-w-0">
                                    <span
                                      className="text-lg sm:text-xl font-extrabold tabular-nums shrink-0"
                                      style={{ color: isLeader ? (champStyle?.accentColor || 'var(--fest-accent, #E6B450)') : 'rgba(244,239,230,0.45)' }}
                                    >
                                      {idx + 1}
                                    </span>
                                    <div className="min-w-0">
                                      <h3 className="text-base sm:text-xl font-bold tracking-tight truncate">
                                        {team.name}
                                      </h3>
                                      <p className="text-xs opacity-65 truncate">
                                        {team.zone || team.code || 'House'}
                                        {isLeader && leaderMargin > 0 ? ` · +${leaderMargin} pts ahead` : ''}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="text-right shrink-0 tabular-nums">
                                    <span
                                      className="text-xl sm:text-2xl font-extrabold"
                                      style={{ color: isLeader ? (champStyle?.accentColor || 'var(--fest-accent, #E6B450)') : '#F4EFE6' }}
                                    >
                                      {team.totalPoints || 0}
                                    </span>
                                    <span className="ml-1.5 text-[10px] uppercase tracking-wider opacity-60 font-semibold">
                                      {t.pointsLabel}
                                    </span>
                                  </div>
                                </div>
                                {maxTeamPoints > 0 && (
                                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                                    <div
                                      className="h-full rounded-full transition-all duration-500"
                                      style={{
                                        width: `${pct}%`,
                                        backgroundColor: champStyle?.accentColor || 'var(--fest-accent, #E6B450)',
                                        opacity: isLeader ? 1 : 0.65,
                                      }}
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}

                    {/* Right: Torn-Edge Framed "Find a result" Widget */}
                    {showResults && (
                      <TornEdgeCard
                        className="w-full rounded-lg p-5 sm:p-6 shadow-2xl"
                        style={{
                          backgroundColor: champStyle?.cardBgColor || '#151B30',
                          color: champStyle?.cardTextColor || '#F4EFE6',
                        }}
                        strokeColor="rgba(244, 239, 230, 0.45)"
                      >
                        <div className="space-y-4">
                          <div>
                            <span
                              className="fest-kicker block mb-1"
                              style={champStyle?.accentColor ? { color: champStyle.accentColor } : undefined}
                            >
                              {t.instantTabulation}
                            </span>
                            <h3 className="text-lg font-bold tracking-tight">{t.quickResultFinder}</h3>
                          </div>

                          <form className="space-y-3" onSubmit={handleQuickSearch}>
                            <div>
                              <label className="sr-only" htmlFor="finder-category">{t.categoryDivision}</label>
                              <select
                                className="w-full rounded-md border border-white/15 bg-black/35 px-3 py-2.5 text-sm text-[#F4EFE6] focus:border-[var(--fest-accent,#E6B450)] focus:outline-none cursor-pointer"
                                id="finder-category"
                                value={finderCategory}
                                onChange={e => {
                                  setFinderCategory(e.target.value);
                                  setFinderEvent('all');
                                }}
                              >
                                <option value="all">{t.allCategories}</option>
                                {categories.map(cat => (
                                  <option key={cat.id} value={cat.name}>
                                    {cat.name}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="sr-only" htmlFor="finder-event">{t.competitionEvent}</label>
                              <select
                                className="w-full rounded-md border border-white/15 bg-black/35 px-3 py-2.5 text-sm text-[#F4EFE6] focus:border-[var(--fest-accent,#E6B450)] focus:outline-none cursor-pointer"
                                id="finder-event"
                                value={finderEvent}
                                onChange={e => setFinderEvent(e.target.value)}
                              >
                                <option value="all">{t.allRatifiedEvents}</option>
                                {availableFinderEvents.map(comp => (
                                  <option key={comp.id} value={comp.id}>
                                    {comp.name}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="sr-only" htmlFor="finder-input">{t.finderPlaceholder}</label>
                              <input
                                className="w-full rounded-md border border-white/15 bg-black/35 px-3.5 py-2.5 text-sm text-[#F4EFE6] placeholder:text-white/40 focus:border-[var(--fest-accent,#E6B450)] focus:outline-none"
                                id="finder-input"
                                placeholder={t.finderPlaceholder}
                                type="text"
                                value={finderInput}
                                onChange={e => setFinderInput(e.target.value)}
                              />
                            </div>

                            <button
                              type="submit"
                              className="w-full py-2.5 px-4 rounded-md text-xs font-extrabold uppercase tracking-[0.16em] inline-flex items-center justify-center gap-2 transition-opacity hover:opacity-90 cursor-pointer"
                              style={{
                                backgroundColor: 'var(--fest-secondary, #C63D2F)',
                                color: '#FFFDF8',
                              }}
                            >
                              <Search className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t.lookupButton}</span>
                              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </form>

                          <div className="rounded-md border border-white/10 bg-black/30 p-3.5" id="finder-preview">
                            {matchedRecord ? (
                              <div className="space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="min-w-0 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--fest-accent, #E6B450)' }}>
                                    {matchedRecord.result.competitionName}
                                  </span>
                                  <span className="shrink-0 rounded px-2 py-0.5 text-[10px] font-bold bg-white/10 text-[#F4EFE6]">
                                    {matchedRecord.rank.rank ? `${t.rankLabel} ${matchedRecord.rank.rank}` : 'Contestant'} · {t.gradeLabel} {matchedRecord.rank.grade || '—'}
                                  </span>
                                </div>
                                <p className="text-sm font-bold text-[#F4EFE6]">{matchedRecord.rank.candidateName}</p>
                                <p className="text-xs opacity-75">
                                  Chest #{matchedRecord.rank.bib} · {matchedRecord.rank.teamName}
                                </p>
                              </div>
                            ) : finderHasSearched && (finderInput.trim() || finderCategory !== 'all' || finderEvent !== 'all') ? (
                              <p className="text-xs opacity-75 text-center">{t.noMatchingRecord}</p>
                            ) : (
                              <p className="text-xs opacity-65 text-center">{t.finderPrompt}</p>
                            )}
                          </div>
                        </div>
                      </TornEdgeCard>
                    )}
                  </div>
                </div>
              </section>
            );
          })()}

          {/* ========================================================= */}
          {/* 4. LATEST PUBLISHED RESULTS (DARK EDITORIAL BAND)         */}
          {/* ========================================================= */}
          {showResults && (() => {
            const resStyle = theme.sectionStyles?.results;
            const customResBg = resStyle?.backgroundColor?.trim();
            const isLegacyYellowRes = customResBg?.toUpperCase() === '#FDBF0F';
            const effectiveResBg = isLegacyYellowRes ? undefined : resStyle;
            const resHeadingColor = effectiveResBg?.textColor || 'var(--fest-section-heading, #F4EFE6)';
            const resAccent = effectiveResBg?.accentColor || 'var(--fest-accent, #E6B450)';

            return (
              <section
                className="w-full fest-editorial-hero border-b border-white/10 py-14 sm:py-20"
                style={{
                  color: resHeadingColor,
                  ...buildSectionSurfaceStyle(effectiveResBg),
                }}
                id="results-directory"
              >
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                  <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
                    <div>
                      <span className="fest-kicker block mb-2" style={{ color: resAccent }}>
                        {resStyle?.eyebrow?.trim() || t.latestResultsEyebrow}
                      </span>
                      <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
                        {resStyle?.heading?.trim() || t.latestResultsTitle}
                      </h2>
                      <p className="mt-1.5 text-sm opacity-75 max-w-2xl">
                        {resStyle?.subtitle?.trim() || t.latestResultsSubtitle}
                      </p>
                    </div>
                    {showDirectory && showResultsPage && (
                      <Link
                        href={portalUrls.publicDirectory}
                        className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] hover:opacity-80 transition-opacity shrink-0"
                        style={{ color: resAccent }}
                      >
                        <span>{t.viewAllResults} ({publishedResults.length})</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>

                  {/* Division Filter Pills */}
                  <div className="flex flex-wrap items-center gap-2 mb-8">
                    <button
                      type="button"
                      onClick={() => setActiveDivisionTab('ALL')}
                      className={`px-3.5 py-1.5 rounded-full text-xs uppercase tracking-wider font-bold transition-colors cursor-pointer ${
                        activeDivisionTab === 'ALL'
                          ? 'text-[#1E1B19]'
                          : 'bg-white/5 text-white/75 border border-white/10 hover:bg-white/10'
                      }`}
                      style={activeDivisionTab === 'ALL' ? { backgroundColor: resAccent } : undefined}
                    >
                      {t.allEventsTab}
                    </button>
                    {categories.map(cat => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setActiveDivisionTab(cat.name)}
                        className={`px-3.5 py-1.5 rounded-full text-xs uppercase tracking-wider font-bold transition-colors cursor-pointer ${
                          activeDivisionTab === cat.name
                            ? 'text-[#1E1B19]'
                            : 'bg-white/5 text-white/75 border border-white/10 hover:bg-white/10'
                        }`}
                        style={activeDivisionTab === cat.name ? { backgroundColor: resAccent } : undefined}
                      >
                        {cat.name}
                      </button>
                    ))}
                  </div>

                  {resultsSyncState === 'loading' ? (
                    <div className="rounded-xl border border-white/10 bg-white/5 p-10 text-center text-sm opacity-75">
                      {t.loadingText}
                    </div>
                  ) : resultsSyncState === 'error' ? (
                    <div role="alert" className="rounded-xl border border-red-500/35 bg-red-950/30 p-8 text-center text-sm text-red-200">
                      Unable to synchronize published results live.
                    </div>
                  ) : filteredLatestResults.length === 0 ? (
                    <div className="rounded-xl border border-white/10 bg-white/5 p-10 text-center">
                      <h3 className="text-base font-bold opacity-85">{t.noResultsTitle}</h3>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      {filteredLatestResults.slice(0, 6).map(res => {
                        const podiumRanks = getPodiumResultRanks(res.ranks);
                        return (
                          <article
                            key={res.id}
                            className="fest-editorial-card rounded-xl p-5 flex flex-col justify-between transition-colors hover:border-white/25"
                            style={{
                              backgroundColor: effectiveResBg?.cardBgColor || '#25211E',
                              borderColor: effectiveResBg?.cardBorderColor || 'rgba(255, 255, 255, 0.1)',
                            }}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-white/10">
                                <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: resAccent }}>
                                  {res.categoryName} · #{res.competitionCode}
                                </span>
                                <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                                  {t.publishedBadge}
                                </span>
                              </div>
                              <h3 className="text-lg font-bold tracking-tight mb-3">{res.competitionName}</h3>

                              <div className="space-y-2">
                                {podiumRanks.map(rk => (
                                  <div
                                    key={rk.registrationId}
                                    className="flex items-center justify-between gap-3 rounded-lg bg-black/25 px-3 py-2 border border-white/5"
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <span
                                        className={`w-6 h-6 rounded-md text-xs font-extrabold flex items-center justify-center shrink-0 ${
                                          rk.rank === 1 ? 'text-[#1E1B19]' : 'bg-white/10 text-[#F4EFE6]'
                                        }`}
                                        style={rk.rank === 1 ? { backgroundColor: resAccent } : undefined}
                                      >
                                        {rk.rank}
                                      </span>
                                      <div className="min-w-0">
                                        <p className="text-xs font-bold truncate">{rk.candidateName}</p>
                                        <p className="text-[11px] opacity-65 truncate">
                                          Chest #{rk.bib} · {rk.teamName}
                                        </p>
                                      </div>
                                    </div>
                                    <span
                                      className="text-xs font-bold shrink-0"
                                      style={rk.rank === 1 ? { color: resAccent } : undefined}
                                    >
                                      {t.gradeLabel} {rk.grade || '—'}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>

                            <div className="mt-4 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                              <span className="text-[11px] opacity-60">
                                {res.publishedDate ? `${t.publishedLabel}: ${res.publishedDate}` : t.publishedBadge}
                              </span>
                              <div className="flex items-center gap-3">
                                {showPosters && <PosterDownloadDialog result={res} theme={localizedTheme} />}
                                {showResultsPage && (
                                  <Link
                                    href={`${portalUrls.publicCompetition}/${res.competitionId}`}
                                    className="text-xs font-bold hover:opacity-80 inline-flex items-center gap-1 transition-opacity"
                                    style={{ color: resAccent }}
                                  >
                                    <span>{t.fullResultLabel}</span>
                                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                                  </Link>
                                )}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            );
          })()}

          {/* AFTER-RESULTS ELEMENTOR BUILDER CONTAINERS */}
          <ElementorSectionRenderer
            sections={theme.builderSections}
            placement="after-results"
            locale={activeLocale}
          />

          {/* ========================================================= */}
          {/* 5. ORDERED DYNAMIC FEATURE SECTIONS                       */}
          {/* ========================================================= */}
          {(() => {
            const defaultOrder = ['stages', 'schedule', 'topScorers', 'gallery'] as const;
            const customOrder = (theme.sectionOrder || []).filter((k): k is 'schedule' | 'stages' | 'topScorers' | 'gallery' =>
              (defaultOrder as readonly string[]).includes(k)
            );
            const orderedKeys = [...customOrder, ...defaultOrder.filter(k => !customOrder.includes(k))];

            return orderedKeys.map(sectionKey => {
              if (sectionKey === 'stages') {
                if (!showStages || stages.length === 0) return null;
                const stStyle = theme.sectionStyles?.stages;
                const stAccent = stStyle?.accentColor || 'var(--fest-accent, #E6B450)';
                return (
                  <section
                    key="stages"
                    className="w-full fest-editorial-crimson border-b border-white/10 py-14 sm:py-20"
                    style={{
                      color: stStyle?.textColor || 'var(--fest-section-heading, #F4EFE6)',
                      ...buildSectionSurfaceStyle(stStyle),
                    }}
                    id="stages"
                  >
                    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
                        <div className="max-w-2xl">
                          <span
                            className="fest-torn-chip inline-block border px-3 py-1 text-[11px] font-bold uppercase tracking-[0.2em] mb-3"
                            style={{
                              borderColor: stAccent,
                              color: stAccent,
                              backgroundColor: 'rgba(0,0,0,0.2)',
                            }}
                          >
                            {stStyle?.eyebrow?.trim() || 'Festival Venues'}
                          </span>
                          <h2 className="text-3xl sm:text-4xl lg:text-[2.75rem] font-extrabold tracking-tight">
                            {stStyle?.heading?.trim() || 'Themed Stages'}
                          </h2>
                          {stStyle?.subtitle?.trim() && (
                            <p className="mt-2 text-sm opacity-80">{stStyle.subtitle.trim()}</p>
                          )}
                        </div>
                        {showSchedulePage && (
                          <Link
                            href={portalUrls.publicSchedule}
                            className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] hover:opacity-80 shrink-0"
                            style={{ color: stAccent }}
                          >
                            <span>{t.navSchedule}</span>
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </Link>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-8">
                        {stages.map((stage, idx) => {
                          const detail = theme.stageDescriptions?.[stage.id];
                          return (
                            <div
                              key={stage.id}
                              className="flex items-start gap-5 border-b border-white/10 pb-6"
                            >
                              <span
                                className="text-3xl sm:text-4xl font-extrabold tabular-nums leading-none shrink-0"
                                style={{ color: stAccent }}
                              >
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <div className="min-w-0 space-y-1.5">
                                <div className="flex flex-wrap items-baseline gap-2">
                                  <h3 className="text-lg sm:text-xl font-bold tracking-tight">{stage.name}</h3>
                                  {detail?.subtitle && (
                                    <span className="text-xs font-medium uppercase tracking-wider opacity-70">
                                      · {detail.subtitle}
                                    </span>
                                  )}
                                </div>
                                {stage.venue && !detail?.subtitle && (
                                  <p className="text-xs opacity-70">{stage.venue}</p>
                                )}
                                {detail?.description && (
                                  <p className="text-sm opacity-80 leading-relaxed whitespace-pre-line">
                                    {detail.description}
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </section>
                );
              }

              if (sectionKey === 'schedule') {
                if (!showSchedule || upcomingSchedules.length === 0) return null;
                const sStyle = theme.sectionStyles?.schedule;
                const sAccent = sStyle?.accentColor || 'var(--fest-accent, #E6B450)';
                return (
                  <section
                    key="schedule"
                    className="relative w-full fest-editorial-forest border-b border-white/10 py-14 sm:py-20"
                    style={{
                      color: sStyle?.textColor || 'var(--fest-section-heading, #F4EFE6)',
                      ...buildSectionSurfaceStyle(sStyle),
                    }}
                  >
                    <div aria-hidden="true" className="fest-paper-grain pointer-events-none absolute inset-0 opacity-60" />
                    <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
                        <div>
                          <span className="fest-kicker block mb-2" style={{ color: sAccent }}>
                            {sStyle?.eyebrow?.trim() || 'On Air & Timetable'}
                          </span>
                          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
                            {sStyle?.heading?.trim() || t.scheduleSectionTitle}
                          </h2>
                          <p className="mt-1.5 text-sm opacity-75">
                            {sStyle?.subtitle?.trim() || t.scheduleSectionSubtitle}
                          </p>
                        </div>
                        {showSchedulePage && (
                          <Link
                            href={portalUrls.publicSchedule}
                            className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] hover:opacity-80 shrink-0"
                            style={{ color: sAccent }}
                          >
                            <span>Full Programme</span>
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </Link>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {upcomingSchedules.map(slot => (
                          <div
                            key={slot.id}
                            className="fest-editorial-card rounded-xl p-4 space-y-2"
                            style={{
                              backgroundColor: sStyle?.cardBgColor || '#212B25',
                              borderColor: sStyle?.cardBorderColor || 'rgba(255,255,255,0.12)',
                            }}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-bold uppercase tracking-wider" style={{ color: sAccent }}>
                                {slot.stageName}
                              </span>
                              <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                slot.status === 'LIVE'
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                  : 'bg-white/10 text-white/80'
                              }`}>
                                {slot.status}
                              </span>
                            </div>
                            <h3 className="text-sm font-bold">{slot.competitionName}</h3>
                            <p className="text-xs opacity-75">
                              {slot.categoryName} · {slot.date} {slot.startTime}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </section>
                );
              }

              if (sectionKey === 'topScorers') {
                if (!showTopScorers || topScorers.length === 0) return null;
                const tsStyle = theme.sectionStyles?.topScorers;
                const tsAccent = tsStyle?.accentColor || 'var(--fest-accent, #E6B450)';
                return (
                  <section
                    key="topScorers"
                    className="w-full bg-[#191D26] border-b border-white/10 py-14 sm:py-20"
                    style={{
                      color: tsStyle?.textColor || 'var(--fest-section-heading, #F4EFE6)',
                      ...buildSectionSurfaceStyle(tsStyle),
                    }}
                  >
                    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                      <div className="mb-8">
                        <span className="fest-kicker block mb-2" style={{ color: tsAccent }}>
                          {tsStyle?.eyebrow?.trim() || 'Individual Honours'}
                        </span>
                        <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
                          {tsStyle?.heading?.trim() || t.topScorersSectionTitle}
                        </h2>
                        <p className="mt-1.5 text-sm opacity-75">
                          {tsStyle?.subtitle?.trim() || t.topScorersSectionSubtitle}
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {topScorers.map((entry, idx) => (
                          <div
                            key={entry.participantId || `${entry.bib}-${idx}`}
                            className="fest-editorial-card rounded-xl p-4 flex items-center justify-between gap-3"
                            style={{
                              backgroundColor: tsStyle?.cardBgColor || '#222733',
                              borderColor: tsStyle?.cardBorderColor || 'rgba(255,255,255,0.12)',
                            }}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className="h-9 w-9 rounded-full flex items-center justify-center font-extrabold text-xs text-[#1E1B19] shrink-0"
                                style={{ backgroundColor: tsAccent }}
                              >
                                #{idx + 1}
                              </span>
                              <div className="min-w-0">
                                <h3 className="text-sm font-bold truncate">{entry.name}</h3>
                                <p className="text-xs opacity-70 truncate">
                                  {entry.bib} · {entry.teamName}
                                </p>
                              </div>
                            </div>
                            <div className="text-right shrink-0 tabular-nums">
                              <p className="text-lg font-extrabold" style={{ color: tsAccent }}>
                                {entry.totalPoints}
                              </p>
                              <p className="text-[10px] uppercase opacity-60">{t.pointsLabel}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </section>
                );
              }

              if (sectionKey === 'gallery') {
                if (!showPosters && !showGallery) return null;
                const galStyle = theme.sectionStyles?.gallery;
                const galAccent = galStyle?.accentColor || 'var(--fest-accent, #E6B450)';
                const hasPhotos = showGallery && galleryPreviewPhotos.length > 0;
                return (
                  <section
                    key="gallery"
                    className="w-full fest-editorial-umber border-b border-white/10 py-14 sm:py-20"
                    style={{
                      color: galStyle?.textColor || 'var(--fest-section-heading, #F4EFE6)',
                      ...buildSectionSurfaceStyle(galStyle),
                    }}
                  >
                    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
                      {hasPhotos && (
                        <div>
                          <div className="flex flex-wrap items-end justify-between gap-4 mb-7">
                            <div>
                              <span className="fest-kicker block mb-2" style={{ color: galAccent }}>
                                {galStyle?.eyebrow?.trim() || 'From the Ground'}
                              </span>
                              <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
                                {galStyle?.heading?.trim() || t.gallerySectionTitle}
                              </h2>
                            </div>
                            {showGalleryPage && (
                              <Link
                                href={portalUrls.publicGallery}
                                className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] hover:opacity-80"
                                style={{ color: galAccent }}
                              >
                                <span>{t.openPhotoGallery}</span>
                                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                              </Link>
                            )}
                          </div>
                          <div className={theme.galleryLayout === 'masonry' ? 'columns-2 gap-3 sm:columns-3 lg:columns-4' : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3'}>
                            {galleryPreviewPhotos.map(img =>
                              showGalleryPage ? (
                                <Link
                                  key={img.id}
                                  href={portalUrls.publicGallery}
                                  className={`group relative block overflow-hidden rounded-sm border border-white/15 hover:border-[var(--fest-accent,#E6B450)] transition-colors ${
                                    theme.galleryLayout === 'masonry' ? 'mb-3 break-inside-avoid' : 'aspect-video'
                                  }`}
                                >
                                  <img
                                    src={img.imageUrl}
                                    alt={img.altText || img.title || 'Festival moment'}
                                    className={`w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                                      theme.galleryLayout === 'masonry' ? 'h-auto' : 'h-full'
                                    }`}
                                  />
                                </Link>
                              ) : (
                                <div
                                  key={img.id}
                                  className={`relative block overflow-hidden rounded-sm border border-white/15 ${
                                    theme.galleryLayout === 'masonry' ? 'mb-3 break-inside-avoid' : 'aspect-video'
                                  }`}
                                >
                                  <img
                                    src={img.imageUrl}
                                    alt={img.altText || img.title || 'Festival moment'}
                                    className={`w-full object-cover ${
                                      theme.galleryLayout === 'masonry' ? 'h-auto' : 'h-full'
                                    }`}
                                  />
                                </div>
                              )
                            )}
                          </div>
                        </div>
                      )}

                      {showGallery && !hasPhotos && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-white/10 bg-black/25 p-6">
                          <div>
                            <span className="fest-kicker block mb-1" style={{ color: galAccent }}>
                              From the Ground
                            </span>
                            <h3 className="text-xl font-bold">{t.gallerySectionTitle}</h3>
                            <p className="mt-1 text-sm opacity-75">{t.gallerySectionSubtitle}</p>
                          </div>
                          {showGalleryPage && (
                            <Link
                              href={portalUrls.publicGallery}
                              className="inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-bold uppercase tracking-wider hover:bg-white/10 shrink-0"
                              style={{ borderColor: galAccent, color: galAccent }}
                            >
                              <span>{t.openPhotoGallery}</span>
                              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </Link>
                          )}
                        </div>
                      )}
                    </div>
                  </section>
                );
              }

              return null;
            });
          })()}

          {/* BEFORE-FOOTER ELEMENTOR BUILDER CONTAINERS */}
          <ElementorSectionRenderer
            sections={theme.builderSections}
            placement="before-footer"
            locale={activeLocale}
          />

          {/* ========================================================= */}
          {/* 6. OFFICIAL PUBLISHED RESULTS DIRECTORY CALLOUT           */}
          {/* ========================================================= */}
          {showDirectory && (() => {
            const dirStyle = theme.sectionStyles?.directory;
            const dirAccent = dirStyle?.accentColor || 'var(--fest-accent, #E6B450)';
            return (
              <section
                className="w-full fest-editorial-hero border-b border-white/10 py-12 sm:py-16"
                style={{
                  color: dirStyle?.textColor || 'var(--fest-section-heading, #F4EFE6)',
                  ...buildSectionSurfaceStyle(dirStyle),
                }}
              >
                <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
                  <TornEdgeCard
                    className="rounded-xl p-6 sm:p-8 shadow-2xl"
                    style={{
                      backgroundColor: dirStyle?.cardBgColor || '#26221F',
                      color: dirStyle?.cardTextColor || '#F4EFE6',
                    }}
                    strokeColor="rgba(244, 239, 230, 0.4)"
                  >
                    <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                      <div>
                        <span className="fest-kicker block mb-2" style={{ color: dirAccent }}>
                          {dirStyle?.eyebrow?.trim() || t.directoryBannerEyebrow}
                        </span>
                        <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                          {dirStyle?.heading?.trim() || t.directoryBannerTitle}
                        </h3>
                        <p className="text-sm opacity-75 mt-2 max-w-xl leading-relaxed">
                          {dirStyle?.subtitle?.trim() || t.directoryBannerDesc}
                        </p>
                      </div>

                      {showResultsPage && (
                        <Link
                          className="fest-torn-btn max-w-full px-5 sm:px-6 py-3 text-center sm:whitespace-nowrap text-xs sm:text-sm uppercase tracking-[0.08em] sm:tracking-[0.14em] font-extrabold shadow-lg inline-flex items-center justify-center gap-2 sm:shrink-0"
                          style={{
                            backgroundColor: 'var(--fest-secondary, #C63D2F)',
                            color: '#FFFDF8',
                          }}
                          data-path="results-directory"
                          href={portalUrls.publicDirectory}
                        >
                          <span>{t.openDirectory}</span>
                          <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                  </TornEdgeCard>
                </div>
              </section>
            );
          })()}
        </div>
      </div>
    </PublicLayout>
  );
}
