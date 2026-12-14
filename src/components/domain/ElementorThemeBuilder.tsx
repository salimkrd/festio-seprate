'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { User } from '@supabase/supabase-js';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getSupabaseAccessToken } from '@/lib/supabase/clientAuth';
import { FestioPlatformBadge } from '@/components/brand/FestioLogo';
import { FestivalFontPicker } from '@/components/domain/FestivalFontPicker';
import {
  DEFAULT_FESTIVAL_NAME_FONT,
  collectThemeFontNames,
  festivalFontStylesheet,
  festivalNameFontFamily,
  resolveGoogleFontFamily,
} from '@/domain/festivalFonts';
import { ElementorSectionRenderer } from '@/components/domain/ElementorSectionRenderer';
import { DynamicHeroRibbon } from '@/components/domain/DynamicHeroRibbon';
import { ID_CARD_COLOR_PRESETS, resolveIdCardPalette } from '@/domain/idCardDesign';
import { PublicIcon, formatPublicFestivalDates } from '@/components/layout/PublicIcon';
import {
  SOCIAL_PLATFORM_META,
  SocialPlatformIcon,
  resolveActiveSocialLinks,
} from '@/components/layout/SocialMediaIcons';
import {
  PUBLIC_PAGE_KEYS,
  PUBLIC_SECTION_KEYS,
  SUPPORTED_FESTIVAL_LOCALES,
  isValidHexColor,
} from '@/domain/platformConfig';
import {
  ANIMATION_PRESET_OPTIONS,
  CANVA_THEME_TEMPLATES,
  CURATED_COLOR_PRESETS,
  EDITORIAL_2026_THEME_PATCH,
  FESTIVAL_LOCALE_META,
  PUBLIC_I18N,
  PUBLIC_PAGE_LABELS,
  PUBLIC_SECTION_LABELS,
  buildThemeCssVariables,
  buildWidgetAnimationStyle,
  clearItemDeviceOverride,
  deriveSurfaceFromPrimary,
  getLocaleDirection,
  isHiddenOnDevice,
  normalizePublicPages,
  normalizePublicSections,
  patchItemForDevice,
  resolveHeroThemeForDevice,
  resolveLocalizedTheme,
  resolveParticipantCtaAppearance,
  resolveResponsivePosition,
} from '@/domain/publicI18n';
import type {
  BuilderDeviceMode,
  DeviceResponsiveConfig,
  FestivalLocale,
  FestivalRecord,
  HeroArtworkItem,
  HeroRibbonTrackSetting,
  PublicPageKey,
  PublicThemeSettings,
  ResponsiveVisibilityFlags,
  SocialMediaLinkSetting,
  SocialPlatformKey,
  ThemeBuilderSection,
  ThemeBuilderSectionPlacement,
  ThemeBuilderWidget,
  ThemeBuilderWidgetType,
  ThemeExpositionBlock,
  ThemeNavCustomLink,
  WidgetAnimationPreset,
} from '@/types/fest';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Box,
  Check,
  Clock,
  Columns,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Heading,
  ImagePlus,
  LayoutGrid,
  Loader2,
  Minus,
  Monitor,
  MousePointerClick,
  Palette,
  Play,
  Plus,
  RotateCcw,
  Smartphone,
  Sparkles,
  Tablet,
  Tag,
  Trash2,
  Type,
  Undo2,
  Upload,
  UserRound,
  Video,
} from 'lucide-react';

type BuilderTab = 'hero' | 'content' | 'extra' | 'global';
type ExtraSubTab = 'add' | 'inspect' | 'layers';
type DeviceMode = 'desktop' | 'tablet' | 'mobile';
type PreviewPageKey =
  | 'home'
  | 'directory'
  | 'championship'
  | 'schedule'
  | 'gallery'
  | 'competition'
  | 'participant-login';

const PLACEMENT_LABELS: Record<ThemeBuilderSectionPlacement, string> = {
  'above-hero': 'Above Hero Banner',
  'hero-right': 'Hero Visual Stage (Right Column)',
  'after-hero': 'Below Hero Banner',
  'after-results': 'After Results & Standings',
  'before-footer': 'Above Footer',
};

function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function DeviceVisibilityControl({
  value,
  activeDevice,
  onChange,
  label = 'Visible on Devices',
}: {
  value?: ResponsiveVisibilityFlags;
  activeDevice: BuilderDeviceMode;
  onChange: (patch: Partial<ResponsiveVisibilityFlags>) => void;
  label?: string;
}) {
  const items: ReadonlyArray<{
    dev: BuilderDeviceMode;
    text: string;
    hidden: boolean;
    key: keyof ResponsiveVisibilityFlags;
    Icon: typeof Monitor;
  }> = [
    { dev: 'desktop', text: 'Desktop', hidden: Boolean(value?.hideOnDesktop), key: 'hideOnDesktop', Icon: Monitor },
    { dev: 'tablet', text: 'Tablet', hidden: Boolean(value?.hideOnTablet), key: 'hideOnTablet', Icon: Tablet },
    { dev: 'mobile', text: 'Mobile', hidden: Boolean(value?.hideOnMobile), key: 'hideOnMobile', Icon: Smartphone },
  ];

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[10px]">
        <span className="font-semibold text-slate-300">{label}</span>
        <span className="text-[9px] text-slate-400">Click to Hide / Show</span>
      </div>
      <div className="grid grid-cols-3 gap-1">
        {items.map(({ dev, text, hidden, key, Icon }) => {
          const isCurrent = activeDevice === dev;
          return (
            <button
              key={dev}
              type="button"
              onClick={() => onChange({ [key]: !hidden })}
              className={`inline-flex items-center justify-center gap-1 rounded border px-1.5 py-1 text-[9px] font-bold cursor-pointer transition ${
                hidden
                  ? 'border-rose-500/50 bg-rose-950/50 text-rose-300 line-through'
                  : 'border-emerald-500/50 bg-emerald-950/35 text-emerald-200'
              } ${isCurrent ? 'ring-1 ring-amber-400' : ''}`}
              title={hidden ? `Show on ${text}` : `Hide on ${text}`}
            >
              <Icon className="h-3 w-3 shrink-0" />
              <span>{text}</span>
              <span className="text-[8px] opacity-80">{hidden ? 'OFF' : 'ON'}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function createDefaultTheme(festival: FestivalRecord | null): PublicThemeSettings {
  return {
    festivalName: festival?.name || 'Festival',
    institutionName: festival?.name || 'Host Campus',
    tagline: `${festival?.name || 'Festival'} Official Portal`,
    year: festival?.year || String(new Date().getFullYear()),
    primaryColor: '#86152C',
    secondaryColor: '#BA1912',
    accentColor: '#FDBF0F',
    surfaceColor: '#1B090B',
    headingFont: 'Montserrat',
    bodyFont: 'Montserrat',
    fontFamily: 'Montserrat',
    festivalNameFont: DEFAULT_FESTIVAL_NAME_FONT,
    backgroundStyle: 'clean-white',
    cardStyle: 'elevated',
    containerMode: 'full-bleed',
    heroLayout: 'split',
    containerRadius: 'rounded',
    containerBorderStyle: 'accent',
    showHeroBadge: true,
    showHeroStats: true,
    heroBackdropStyle: festival?.isLegacyRoot ? 'halftone' : 'gradient',
    heroShowHalo: Boolean(festival?.isLegacyRoot),
    heroRibbonEnabled: Boolean(festival?.isLegacyRoot),
    heroRibbonText: festival?.name || '',
    heroBannerText: `Welcome to ${festival?.name || 'the festival'}`,
    showHouseChampionshipLeaderboard: true,
    defaultLocale: 'en',
    enabledLocales: ['en', 'ml', 'ar'],
    publicSections: {
      hero: true,
      championship: true,
      results: true,
      schedule: true,
      topScorers: true,
      posters: true,
      gallery: true,
      directory: true,
    },
    builderSections: [],
  };
}

function buildStarterWidget(type: ThemeBuilderWidgetType): ThemeBuilderWidget {
  const id = makeId('w');
  switch (type) {
    case 'heading':
      return {
        id,
        type: 'heading',
        headingTag: 'h2',
        text: 'Celebrating Art & Excellence',
        fontSize: '3xl',
        fontWeight: '800',
        textColor: '#FDBF0F',
        align: 'center',
        padding: 'sm',
        animation: { preset: 'slide-up', durationMs: 800, delayMs: 0, iteration: 'once' },
      };
    case 'text':
      return {
        id,
        type: 'text',
        text: 'Add announcements, schedule notes, cultural theme descriptions, or multilingual highlights.',
        fontSize: 'base',
        fontWeight: '400',
        textColor: '#F2F3E6',
        align: 'center',
        padding: 'sm',
        animation: { preset: 'fade-in', durationMs: 900, delayMs: 100, iteration: 'once' },
      };
    case 'image':
      return {
        id,
        type: 'image',
        imageUrl: '',
        imageAlt: 'Festival Artwork',
        imageWidthPct: 85,
        imageMaxHeightPx: 380,
        objectFit: 'contain',
        borderRadius: 'xl',
        dropShadow: true,
        align: 'center',
        padding: 'sm',
        animation: { preset: 'float-slow', durationMs: 3600, delayMs: 0, iteration: 'infinite' },
      };
    case 'button':
      return {
        id,
        type: 'button',
        text: 'Explore Live Results',
        href: '#results-directory',
        buttonVariant: 'glow',
        borderRadius: 'md',
        align: 'center',
        padding: 'sm',
        animation: { preset: 'zoom-in', durationMs: 700, delayMs: 150, iteration: 'once' },
      };
    case 'video':
      return {
        id,
        type: 'video',
        videoUrl: '',
        videoTitle: 'Festival Stage Live Stream',
        videoBadge: 'Stage 01',
        isLiveBadge: true,
        borderRadius: 'xl',
        align: 'center',
        padding: 'sm',
      };
    case 'feature-card':
      return {
        id,
        type: 'feature-card',
        eyebrow: '01 · FEATURED',
        subtitle: 'Headline or Stage Name',
        text: 'Add curated editorial details, stage theme story, or bulletin summary.',
        ctaLabel: 'Explore',
        href: '#results-directory',
        cardLayout: 'vertical',
        borderRadius: 'xl',
        dropShadow: true,
        align: 'left',
        padding: 'sm',
      };
    case 'countdown':
      return {
        id,
        type: 'countdown',
        countdownLabel: 'Festival Countdown',
        targetDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        borderRadius: 'xl',
        align: 'center',
        padding: 'sm',
      };
    case 'badge':
      return {
        id,
        type: 'badge',
        text: 'Official Edition',
        borderRadius: 'full',
        align: 'center',
        padding: 'sm',
      };
    case 'divider':
      return {
        id,
        type: 'divider',
        padding: 'sm',
      };
    case 'spacer':
    default:
      return {
        id,
        type: 'spacer',
        spacerHeightPx: 32,
      };
  }
}

export function ElementorThemeBuilder({
  festivalId = 'default',
  mode = 'super-admin',
  backHref,
}: {
  festivalId?: string;
  mode?: 'super-admin' | 'fest-admin';
  backHref?: string;
}) {
  const isFestAdminMode = mode === 'fest-admin';
  const resolvedBackHref = backHref || (isFestAdminMode ? '/admin' : '/super-admin');
  const resolvedBackLabel = isFestAdminMode ? 'Admin Workspace' : 'Super Admin';
  const [authChecking, setAuthChecking] = useState(true);
  const [authError, setAuthError] = useState('');
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [festival, setFestival] = useState<FestivalRecord | null>(null);
  const [themeState, setThemeState] = useState<PublicThemeSettings>(() => createDefaultTheme(null));
  const [savedSnapshot, setSavedSnapshot] = useState<PublicThemeSettings>(() => createDefaultTheme(null));
  const [history, setHistory] = useState<PublicThemeSettings[]>([]);

  const [activeTab, setActiveTab] = useState<BuilderTab>('hero');
  const [extraSubTab, setExtraSubTab] = useState<ExtraSubTab>('add');
  const [device, setDevice] = useState<DeviceMode>('desktop');
  const [canvasLocale, setCanvasLocale] = useState<FestivalLocale>('en');
  const [previewPage, setPreviewPage] = useState<PreviewPageKey>('home');
  const [targetPlacement, setTargetPlacement] = useState<ThemeBuilderSectionPlacement>('after-hero');
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null);
  const [selectedSectionStyleKey, setSelectedSectionStyleKey] = useState<
    'championship' | 'results' | 'stages' | 'schedule' | 'topScorers' | 'gallery' | 'directory'
  >('championship');
  const [festivalStages, setFestivalStages] = useState<Array<{ id: string; code: string; name: string; venue: string }>>([]);
  const [animationEpoch, setAnimationEpoch] = useState(0);

  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const heroSectionRef = useRef<HTMLElement | null>(null);
  const contentSectionRef = useRef<HTMLDivElement | null>(null);

  const builderFontsKey = collectThemeFontNames(themeState).join('|');

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const href = festivalFontStylesheet(builderFontsKey ? builderFontsKey.split('|') : []);
    if (!href) return;
    let link = document.getElementById('builder-theme-fonts') as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement('link');
      link.id = 'builder-theme-fonts';
      link.rel = 'stylesheet';
      document.head.appendChild(link);
    }
    if (link.href !== href) link.href = href;
  }, [builderFontsKey]);

  useEffect(() => {
    if (activeTab === 'content') {
      requestAnimationFrame(() => {
        contentSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    } else if (activeTab === 'hero') {
      requestAnimationFrame(() => {
        heroSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, [activeTab]);

  const loadFestivalTheme = useCallback(
    async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token) throw new Error('Authentication required.');
        const endpoint = isFestAdminMode
          ? '/api/admin/theme'
          : `/api/super-admin/festivals/${encodeURIComponent(festivalId)}/theme`;
        const headers: Record<string, string> = {
          Authorization: `Bearer ${token}`,
        };
        const res = await fetch(endpoint, {
          headers,
          cache: 'no-store',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Could not load festival theme builder.');
        }
        if (isFestAdminMode && data.themeBuilderEnabled !== true) {
          throw new Error(
            'Theme Builder access is currently disabled for this festival. Ask your Super Administrator to enable it.'
          );
        }
        const fest = data.festival as FestivalRecord;
        const base = createDefaultTheme(fest);
        const merged: PublicThemeSettings = {
          ...base,
          ...(data.theme || {}),
          publicSections: normalizePublicSections({ ...base, ...(data.theme || {}) }),
          builderSections: Array.isArray(data.theme?.builderSections) ? data.theme.builderSections : [],
        };
        setFestival(fest);
        setFestivalStages(Array.isArray(data.stages) ? data.stages : []);
        setThemeState(merged);
        setSavedSnapshot(merged);
        setCanvasLocale(merged.defaultLocale || 'en');
        if (merged.builderSections && merged.builderSections.length > 0) {
          setSelectedSectionId(merged.builderSections[0].id);
        }
        setAuthError('');
      } catch (err: unknown) {
        setAuthError(err instanceof Error ? err.message : 'Unauthorized or unavailable festival.');
      } finally {
        setAuthChecking(false);
      }
    },
    [festivalId, isFestAdminMode]
  );

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setAuthError('Authentication service unavailable.');
      setAuthChecking(false);
      return;
    }

    let cancelled = false;
    const syncAuth = async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const user = sessionData.session?.user ?? null;
      if (cancelled) return;
      if (!user) {
        setAuthError(
          isFestAdminMode
            ? 'Festival Administrator sign-in is required to access Theme Builder.'
            : 'Super Administrator sign-in is required to access Theme Builder.'
        );
        setAuthChecking(false);
        return;
      }

      const token = sessionData.session?.access_token;
      if (!token) {
        setAuthError('Unable to verify session token.');
        setAuthChecking(false);
        return;
      }

      const staffRes = await fetch('/api/auth/staff-login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
        cache: 'no-store',
      }).catch(() => null);
      const staffData = staffRes ? await staffRes.json().catch(() => ({})) : {};
      const role = typeof staffData?.role === 'string'
        ? staffData.role
        : ((user.app_metadata?.role as string | undefined) || (user.user_metadata?.role as string | undefined));

      if (cancelled) return;
      const isAllowed = isFestAdminMode
        ? role === 'ADMIN' || role === 'SUPER_ADMIN'
        : role === 'SUPER_ADMIN';

      if (!isAllowed) {
        setAuthError(
          isFestAdminMode
            ? 'Access Denied: Only authorized Festival Administrators may open Theme Builder.'
            : 'Access Denied: Only Super Administrators may open Theme Builder.'
        );
        setAuthChecking(false);
        return;
      }
      setCurrentUser(user);
      await loadFestivalTheme();
    };

    void syncAuth();
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) {
        setCurrentUser(null);
        setAuthError(
          isFestAdminMode
            ? 'Festival Administrator sign-in is required to access Theme Builder.'
            : 'Super Administrator sign-in is required to access Theme Builder.'
        );
        setAuthChecking(false);
      } else {
        void syncAuth();
      }
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [loadFestivalTheme, isFestAdminMode]);

  const commitChange = (updater: (prev: PublicThemeSettings) => PublicThemeSettings) => {
    setStatusMessage(null);
    setThemeState(prev => {
      const next = updater(prev);
      setHistory(h => [...h.slice(-19), prev]);
      return next;
    });
  };

  const handleUndo = () => {
    setHistory(prevHist => {
      if (prevHist.length === 0) return prevHist;
      const previous = prevHist[prevHist.length - 1];
      setThemeState(previous);
      return prevHist.slice(0, -1);
    });
  };

  const handleReset = () => {
    setThemeState(savedSnapshot);
    setHistory([]);
    setStatusMessage({ tone: 'success', text: 'Reverted canvas to the last published version.' });
  };

  const handlePublish = async () => {
    if (!currentUser || saving) return;
    setSaving(true);
    setStatusMessage(null);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Session expired. Please sign in again.');
      const targetFestId = festival?.id || festivalId;
      const endpoint = isFestAdminMode
        ? '/api/admin/theme'
        : `/api/super-admin/festivals/${encodeURIComponent(targetFestId)}/theme`;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(themeState),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not publish theme design.');
      const syncedNow = new Date().toISOString();
      setThemeState(prev => ({ ...prev, updatedAt: syncedNow }));
      setSavedSnapshot({ ...themeState, updatedAt: syncedNow });
      setStatusMessage({
        tone: 'success',
        text: `Published design live for ${festival?.isLegacyRoot ? '/public' : `/${festival?.slug || targetFestId}`}!`,
      });
    } catch (err: unknown) {
      setStatusMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Publish failed.',
      });
    } finally {
      setSaving(false);
    }
  };

  const sections = themeState.builderSections || [];
  const selectedSection = sections.find(s => s.id === selectedSectionId) || null;
  const selectedWidget =
    selectedSection?.widgets.find(w => w.id === selectedWidgetId) || null;

  const updateSections = (updater: (prevSecs: ThemeBuilderSection[]) => ThemeBuilderSection[]) => {
    commitChange(prev => ({
      ...prev,
      builderSections: updater(prev.builderSections || []),
    }));
  };

  const scrollToPreviewSection = (sectionId: string) => {
    if (typeof window === 'undefined' || !sectionId) return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const el = document.getElementById(`builder-sec-${sectionId}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });
  };

  const handleAddSection = (
    columns: 1 | 2 | 3,
    placement: ThemeBuilderSectionPlacement = targetPlacement,
    initialWidgets: ThemeBuilderWidget[] = []
  ) => {
    const newSec: ThemeBuilderSection = {
      id: makeId('sec'),
      title: `${columns}-Col Container`,
      placement,
      columns,
      visible: true,
      borderRadius: 'xl',
      padding: 'md',
      gap: 'md',
      widgets: initialWidgets,
    };
    updateSections(prev => [...prev, newSec]);
    setSelectedSectionId(newSec.id);
    setSelectedWidgetId(initialWidgets[0]?.id || null);
    setActiveTab('extra');
    setExtraSubTab('inspect');
    scrollToPreviewSection(newSec.id);
  };

  const handleAddWidget = (type: ThemeBuilderWidgetType, explicitSectionId?: string) => {
    const newWidget = buildStarterWidget(type);
    const targetSecId = explicitSectionId || selectedSectionId;

    if (targetSecId && sections.some(s => s.id === targetSecId)) {
      updateSections(prev =>
        prev.map(s => (s.id === targetSecId ? { ...s, widgets: [...s.widgets, newWidget] } : s))
      );
      setSelectedSectionId(targetSecId);
      setSelectedWidgetId(newWidget.id);
      setActiveTab('extra');
      setExtraSubTab('inspect');
      scrollToPreviewSection(targetSecId);
      return;
    }

    handleAddSection(1, targetPlacement, [newWidget]);
  };

  const updateHeroLocalizedText = (
    field: 'festivalName' | 'institutionName' | 'location' | 'tagline' | 'heroBannerText',
    value: string
  ) => {
    commitChange(prev => {
      const defaultLoc = prev.defaultLocale || 'en';
      const nextLocalized = { ...(prev.localizedContent || {}) };
      nextLocalized[canvasLocale] = {
        ...(nextLocalized[canvasLocale] || {}),
        [field]: value,
      };
      return {
        ...prev,
        ...(canvasLocale === defaultLoc ? { [field]: value } : {}),
        localizedContent: nextLocalized,
      };
    });
  };

  const updateRibbonTrack = (trackIndex: 0 | 1 | 2, patch: Partial<HeroRibbonTrackSetting>) => {
    commitChange(prev => {
      const next: HeroRibbonTrackSetting[] = [
        ...(prev.heroRibbonTracks?.[0] ? [prev.heroRibbonTracks[0]] : [{}]),
        ...(prev.heroRibbonTracks?.[1] ? [prev.heroRibbonTracks[1]] : [{}]),
        ...(prev.heroRibbonTracks?.[2] ? [prev.heroRibbonTracks[2]] : [{}]),
      ];
      next[trackIndex] = { ...next[trackIndex], ...patch };
      return {
        ...prev,
        heroRibbonTracks: next,
      };
    });
  };

  const updateSocialLink = (platform: SocialPlatformKey, patch: Partial<SocialMediaLinkSetting>) => {
    commitChange(prev => {
      const existing = prev.socialLinks?.[platform] || {};
      return {
        ...prev,
        socialLinks: {
          ...(prev.socialLinks || {}),
          [platform]: {
            ...existing,
            ...patch,
          },
        },
      };
    });
  };

  const updateDeviceResponsive = (patch: Partial<DeviceResponsiveConfig>) => {
    commitChange(prev => ({
      ...prev,
      responsive: {
        ...(prev.responsive || {}),
        [device]: {
          ...(prev.responsive?.[device] || {}),
          ...patch,
        },
      },
    }));
  };

  const activeHeroLayout = resolveHeroThemeForDevice(themeState, device);

  const updateHeroDeviceLayout = (
    patch: Partial<
      Pick<
        DeviceResponsiveConfig,
        | 'heroArtworkLayer'
        | 'heroArtworkPosX'
        | 'heroArtworkPosY'
        | 'heroArtworkScalePercent'
        | 'heroArtworkOffsetX'
        | 'heroArtworkOffsetY'
        | 'heroArtworkOpacity'
        | 'heroArtworkZIndex'
        | 'heroTextOffsetX'
        | 'heroTextOffsetY'
        | 'heroTextZIndex'
      >
    >
  ) => {
    commitChange(prev => {
      if (device === 'desktop') {
        const nextDesk = prev.responsive?.desktop ? { ...prev.responsive.desktop } : undefined;
        if (nextDesk) {
          for (const k of Object.keys(patch) as Array<keyof typeof patch>) {
            delete nextDesk[k];
          }
        }
        return {
          ...prev,
          ...patch,
          ...(prev.responsive
            ? {
                responsive: {
                  ...prev.responsive,
                  desktop: nextDesk && Object.keys(nextDesk).length > 0 ? nextDesk : undefined,
                },
              }
            : {}),
        };
      }
      return {
        ...prev,
        responsive: {
          ...(prev.responsive || {}),
          [device]: {
            ...(prev.responsive?.[device] || {}),
            ...patch,
          },
        },
      };
    });
  };

  const addSection2TextContainer = () => {
    const newBlock: ThemeExpositionBlock = {
      id: makeId('exp'),
      heading: 'Highlight Note',
      body: 'Add your wrapped description, announcement, or festival highlights inside this container.',
      align: 'center',
      backgroundColor: '#FFFDF7',
      textColor: '#1A080B',
    };
    commitChange(prev => ({
      ...prev,
      themeExposition: {
        ...(prev.themeExposition || {}),
        enabled: true,
        blocks: [...(prev.themeExposition?.blocks || []), newBlock],
      },
    }));
  };

  const updateSection2Block = (blockId: string, patch: Partial<ThemeExpositionBlock>) => {
    commitChange(prev => ({
      ...prev,
      themeExposition: {
        ...(prev.themeExposition || {}),
        blocks: (prev.themeExposition?.blocks || []).map(b =>
          b.id === blockId ? { ...b, ...patch } : b
        ),
      },
    }));
  };

  const deleteSection2Block = (blockId: string) => {
    commitChange(prev => ({
      ...prev,
      themeExposition: {
        ...(prev.themeExposition || {}),
        blocks: (prev.themeExposition?.blocks || []).filter(b => b.id !== blockId),
      },
    }));
  };

  const moveSection2Block = (blockId: string, dir: 'up' | 'down') => {
    commitChange(prev => {
      const list = [...(prev.themeExposition?.blocks || [])];
      const idx = list.findIndex(b => b.id === blockId);
      const swap = dir === 'up' ? idx - 1 : idx + 1;
      if (idx === -1 || swap < 0 || swap >= list.length) return prev;
      [list[idx], list[swap]] = [list[swap], list[idx]];
      return {
        ...prev,
        themeExposition: {
          ...(prev.themeExposition || {}),
          blocks: list,
        },
      };
    });
  };

  const handleApplyStarterBlock = (
    preset:
      | 'hero-art'
      | 'announcement'
      | 'feature-duo'
      | 'live-stream'
      | 'news-bulletin'
      | 'countdown-banner'
  ) => {
    if (preset === 'hero-art') {
      const img = buildStarterWidget('image');
      img.animation = { preset: 'float-slow', durationMs: 3600, delayMs: 0, iteration: 'infinite' };
      const title = buildStarterWidget('heading');
      title.text = festival?.name || 'Grand Arts Festival';
      title.fontSize = 'xl';
      handleAddSection(1, 'hero-right', [img, title]);
    } else if (preset === 'announcement') {
      const h = buildStarterWidget('heading');
      h.text = 'Welcome to Official Results & Cultural Showcase';
      h.fontSize = '2xl';
      const p = buildStarterWidget('text');
      p.text = 'Check live stage scores, competition highlights, and team standings.';
      const btn = buildStarterWidget('button');
      handleAddSection(1, 'after-hero', [h, p, btn]);
    } else if (preset === 'live-stream') {
      const s1 = buildStarterWidget('video');
      s1.videoTitle = 'Day 01 — Main Stage Live';
      s1.videoBadge = 'Stage 01';
      s1.isLiveBadge = true;
      const s2 = buildStarterWidget('video');
      s2.videoTitle = 'Day 01 — Stage 02 Live';
      s2.videoBadge = 'Stage 02';
      s2.isLiveBadge = true;
      handleAddSection(2, 'after-hero', [s1, s2]);
    } else if (preset === 'news-bulletin') {
      const n1 = buildStarterWidget('feature-card');
      n1.cardLayout = 'horizontal';
      n1.eyebrow = 'BULLETIN · UPDATE';
      n1.subtitle = 'Festival Inauguration & Key Highlights';
      n1.text = 'Share keynote speeches, awards, and official organizing committee notes.';
      const n2 = buildStarterWidget('feature-card');
      n2.cardLayout = 'horizontal';
      n2.eyebrow = 'PROGRAMME NOTE';
      n2.subtitle = 'Cultural Evening & Literary Sessions';
      n2.text = 'View daily schedules, stage timings, and venue maps.';
      handleAddSection(1, 'before-footer', [n1, n2]);
    } else if (preset === 'countdown-banner') {
      const h = buildStarterWidget('heading');
      h.text = 'Countdown to Grand Inauguration';
      h.fontSize = '2xl';
      const cd = buildStarterWidget('countdown');
      cd.targetDate = themeState.festivalStartDate || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
      cd.countdownLabel = 'Festival Kickoff';
      handleAddSection(1, 'above-hero', [h, cd]);
    } else {
      const img = buildStarterWidget('image');
      const txt = buildStarterWidget('text');
      txt.align = 'left';
      txt.text = 'Featured Stage Highlight — Upload any artwork on the left and pair with custom localized festival notes.';
      handleAddSection(2, 'after-hero', [img, txt]);
    }
  };

  const updateSelectedSection = (patch: Partial<ThemeBuilderSection>) => {
    if (!selectedSection) return;
    updateSections(prev => prev.map(s => (s.id === selectedSection.id ? { ...s, ...patch } : s)));
    if (patch.placement && patch.placement !== selectedSection.placement) {
      scrollToPreviewSection(selectedSection.id);
    }
  };

  const updateSelectedWidget = (patch: Partial<ThemeBuilderWidget>) => {
    if (!selectedSection || !selectedWidget) return;
    updateSections(prev =>
      prev.map(s =>
        s.id === selectedSection.id
          ? {
              ...s,
              widgets: s.widgets.map(w => (w.id === selectedWidget.id ? { ...w, ...patch } : w)),
            }
          : s
      )
    );
  };

  const selectedWidgetResolved = selectedWidget ? resolveResponsivePosition(selectedWidget, device) : undefined;

  const updateSelectedWidgetLayout = (patch: Parameters<typeof patchItemForDevice>[2]) => {
    if (!selectedSection || !selectedWidget) return;
    updateSections(prev =>
      prev.map(s =>
        s.id === selectedSection.id
          ? {
              ...s,
              widgets: s.widgets.map(w =>
                w.id === selectedWidget.id ? patchItemForDevice(w, device, patch) : w
              ),
            }
          : s
      )
    );
  };

  const handleMoveSection = (sectionId: string, dir: 'up' | 'down') => {
    updateSections(prev => {
      const idx = prev.findIndex(s => s.id === sectionId);
      if (idx === -1) return prev;
      const swap = dir === 'up' ? idx - 1 : idx + 1;
      if (swap < 0 || swap >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[swap]] = [copy[swap], copy[idx]];
      return copy;
    });
  };

  const handleDuplicateSection = (sectionId: string) => {
    const src = sections.find(s => s.id === sectionId);
    if (!src) return;
    const cloned: ThemeBuilderSection = {
      ...src,
      id: makeId('sec'),
      title: `${src.title} Copy`,
      widgets: src.widgets.map(w => ({ ...w, id: makeId('w') })),
    };
    updateSections(prev => [...prev, cloned]);
    setSelectedSectionId(cloned.id);
    setSelectedWidgetId(null);
    scrollToPreviewSection(cloned.id);
  };

  const handleDeleteSection = (sectionId: string) => {
    updateSections(prev => prev.filter(s => s.id !== sectionId));
    if (selectedSectionId === sectionId) {
      setSelectedSectionId(null);
      setSelectedWidgetId(null);
    }
  };

  const handleMoveWidget = (sectionId: string, widgetId: string, dir: 'up' | 'down') => {
    updateSections(prev =>
      prev.map(sec => {
        if (sec.id !== sectionId) return sec;
        const idx = sec.widgets.findIndex(w => w.id === widgetId);
        const swap = dir === 'up' ? idx - 1 : idx + 1;
        if (idx === -1 || swap < 0 || swap >= sec.widgets.length) return sec;
        const nextW = [...sec.widgets];
        [nextW[idx], nextW[swap]] = [nextW[swap], nextW[idx]];
        return { ...sec, widgets: nextW };
      })
    );
  };

  const handleDeleteWidget = (sectionId: string, widgetId: string) => {
    updateSections(prev =>
      prev.map(sec =>
        sec.id === sectionId ? { ...sec, widgets: sec.widgets.filter(w => w.id !== widgetId) } : sec
      )
    );
    if (selectedWidgetId === widgetId) setSelectedWidgetId(null);
  };

  const uploadBrandingAsset = async (file: File, prefix: string): Promise<string | null> => {
    if (!currentUser) return null;
    const extByType: Record<string, string> = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
      'image/svg+xml': 'svg',
    };
    const ext = extByType[file.type];
    if (!ext || file.size === 0 || file.size >= 5 * 1024 * 1024) {
      setStatusMessage({
        tone: 'error',
        text: 'Upload a PNG, JPG, WebP, or SVG image smaller than 5 MB.',
      });
      return null;
    }
    setUploadingImage(true);
    setStatusMessage(null);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Session expired. Please sign in again.');
      const formData = new FormData();
      formData.append('file', file);
      formData.append('kind', 'builder');
      formData.append('prefix', prefix);
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
      };
      const res = await fetch('/api/admin/storage/upload', {
        method: 'POST',
        headers,
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Image upload failed.');
      }
      setStatusMessage({ tone: 'success', text: 'Image uploaded cleanly into festival storage.' });
      return String(data.url);
    } catch (err: unknown) {
      setStatusMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Image upload failed.',
      });
      return null;
    } finally {
      setUploadingImage(false);
    }
  };

  const handleUploadImageForWidget = async (file: File) => {
    if (!selectedWidget) return;
    const url = await uploadBrandingAsset(file, 'builder');
    if (url) updateSelectedWidget({ imageUrl: url });
  };

  const handleApplyEditorial2026Preset = () => {
    commitChange(prev => ({
      ...prev,
      ...EDITORIAL_2026_THEME_PATCH,
      heroRibbonEnabled: true,
      heroRibbonText: prev.heroRibbonText || prev.festivalName || 'OFFICIAL FESTIVAL PORTAL',
      themeExposition: {
        enabled: true,
        eyebrow: prev.themeExposition?.eyebrow || 'The Theme',
        heading: prev.themeExposition?.heading || prev.festivalName || 'Festival Vision',
        body:
          prev.themeExposition?.body ||
          prev.heroBannerText ||
          'Celebrating creativity, literature, stage artistry, and healthy team competition.',
        backgroundColor: '#1E1B19',
        textColor: '#F4EFE6',
        textAlign: 'left',
        containerWidth: 'wide',
      },
    }));
    setStatusMessage({
      tone: 'success',
      text: 'Applied Sahityotsav Editorial 2026 Preset! Customize any colors, fonts, or sections below and click Publish.',
    });
  };

  const handleApplyPublicSignaturePreset = () => {
    commitChange(prev => {
      const existingHeroRight = (prev.builderSections || []).some(s => s.placement === 'hero-right');
      const nextSections: ThemeBuilderSection[] = existingHeroRight
        ? prev.builderSections || []
        : [
            ...(prev.builderSections || []),
            {
              id: makeId('sec'),
              title: 'Hero Featured Artwork',
              placement: 'hero-right',
              columns: 1,
              visible: true,
              borderRadius: 'xl',
              padding: 'sm',
              gap: 'sm',
              widgets: [
                {
                  id: makeId('w'),
                  type: 'image',
                  visible: true,
                  align: 'center',
                  imageUrl: '/images/lamp.png',
                  imageAlt: `${prev.festivalName || 'Festival'} Featured Artwork`,
                  imageWidthPct: 88,
                  imageMaxHeightPx: 420,
                  objectFit: 'contain',
                  borderRadius: 'none',
                  dropShadow: true,
                  animation: {
                    preset: 'swing-pendulum',
                    durationMs: 4200,
                    delayMs: 0,
                    iteration: 'infinite',
                  },
                },
              ],
            },
          ];

      return {
        ...prev,
        primaryColor: '#86152C',
        secondaryColor: '#BA1912',
        accentColor: '#FDBF0F',
        surfaceColor: '#1B090B',
        containerMode: 'full-bleed',
        heroLayout: 'split',
        heroBackdropStyle: 'halftone',
        heroShowHalo: true,
        heroRibbonEnabled: true,
        heroRibbonText: prev.heroRibbonText || prev.festivalName || 'OFFICIAL FESTIVAL PORTAL',
        themeExposition: {
          enabled: true,
          eyebrow: prev.themeExposition?.eyebrow || 'The Idea Behind the Theme',
          heading: prev.themeExposition?.heading || prev.festivalName || 'Festival Vision',
          body:
            prev.themeExposition?.body ||
            prev.heroBannerText ||
            'Celebrating youth creativity, literature, stage artistry, and healthy team competition.',
          backgroundColor: prev.themeExposition?.backgroundColor || '#FDBF0F',
          textColor: prev.themeExposition?.textColor || '#1A080B',
        },
        builderSections: nextSections,
      };
    });
    setStatusMessage({
      tone: 'success',
      text: 'Applied /public Signature Design (Halftone Hero, Golden Halo, Animated Artwork, Ribbon & Editorial Band)!',
    });
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-200 flex flex-col items-center justify-center gap-3 text-sm">
        <div className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Opening Elementor Theme Builder...</span>
        </div>
        <FestioPlatformBadge tone="dark" compact />
      </div>
    );
  }

  if (authError) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-6 text-center space-y-4">
        <p className="text-sm font-semibold text-red-300">{authError}</p>
        <Link
          href={resolvedBackHref}
          className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
        >
          Return to {resolvedBackLabel}
        </Link>
        <FestioPlatformBadge tone="dark" compact />
      </div>
    );
  }

  const localized = resolveLocalizedTheme(themeState, canvasLocale);
  const cssVars = buildThemeCssVariables(themeState);
  const dir = getLocaleDirection(canvasLocale);
  const t = PUBLIC_I18N[canvasLocale];
  const publicSections = normalizePublicSections(themeState);
  const publicPages = normalizePublicPages(themeState);
  const ctaAppearance = resolveParticipantCtaAppearance(themeState);
  const hasHeroRight = sections.some(s => s.placement === 'hero-right');
  const brandWordmarkHeight = Math.min(64, Math.max(24, Number(themeState.brandWordmarkHeightPx) || 36));
  const headerBrandWordmarkUrl = themeState.brandWordmarkUrl?.trim() || '';
  const footerBrandWordmarkUrl = themeState.footerBrandWordmarkUrl?.trim() || headerBrandWordmarkUrl;

  const renderHeaderFooterBrandCard = () => (
    <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
          Header &amp; Footer Festival Name / PNG Logo
        </p>
        {headerBrandWordmarkUrl || themeState.footerBrandWordmarkUrl?.trim() ? (
          <button
            type="button"
            onClick={() =>
              commitChange(prev => ({
                ...prev,
                brandWordmarkUrl: '',
                footerBrandWordmarkUrl: '',
              }))
            }
            className="text-[10px] font-semibold text-amber-300 hover:underline cursor-pointer"
          >
            Use Text &amp; Font
          </button>
        ) : (
          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-300">
            Text Mode
          </span>
        )}
      </div>

      <p className="text-[10px] text-slate-400 leading-relaxed">
        {headerBrandWordmarkUrl
          ? 'Showing uploaded Festival Name PNG in Header (and Footer unless overridden below). Clear PNG to restore text & font.'
          : `Currently showing "${localized.festivalName || 'Festival'}" in the selected Festival Name Font. Upload PNGs below to replace Header or Footer text with artwork.`}
      </p>

      <div className="space-y-1.5">
        <label className="block text-[10px] text-slate-300">
          Header Festival Name PNG (also default for Footer)
        </label>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          disabled={uploadingImage}
          onChange={async e => {
            const file = e.target.files?.[0];
            if (!file) return;
            const url = await uploadBrandingAsset(file, 'brand-wordmark');
            if (url) commitChange(prev => ({ ...prev, brandWordmarkUrl: url }));
          }}
          className="block w-full text-[10px] text-slate-300 file:mr-2 file:rounded file:border-0 file:bg-amber-400 file:px-2 py-1 file:text-[10px] file:font-bold file:text-slate-950 cursor-pointer"
        />
        <input
          type="text"
          value={themeState.brandWordmarkUrl || ''}
          onChange={e => commitChange(prev => ({ ...prev, brandWordmarkUrl: e.target.value }))}
          placeholder="Or paste Header Festival Name PNG URL..."
          className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
        />
      </div>

      {(headerBrandWordmarkUrl || footerBrandWordmarkUrl) && (
        <div className="space-y-2 border-t border-slate-800 pt-2">
          <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-black/40 px-2.5 py-2">
            <img
              src={headerBrandWordmarkUrl || footerBrandWordmarkUrl}
              alt={localized.festivalName || 'Festival Name Preview'}
              style={{ height: `${brandWordmarkHeight}px` }}
              className="w-auto max-w-[200px] object-contain"
            />
            <span className="text-[10px] font-mono text-slate-400">{brandWordmarkHeight}px</span>
          </div>

          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <span>Logo Height (Header / Footer)</span>
              <span className="font-mono text-slate-200">{brandWordmarkHeight}px</span>
            </div>
            <input
              type="range"
              min={24}
              max={64}
              value={brandWordmarkHeight}
              onChange={e =>
                commitChange(prev => ({
                  ...prev,
                  brandWordmarkHeightPx: Number(e.target.value) || 36,
                }))
              }
              className="w-full accent-amber-400 cursor-pointer"
            />
          </label>

        </div>
      )}

      <div className="space-y-1.5 border-t border-slate-800 pt-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-slate-300">
            Footer-Only PNG Override (blank = use Header PNG or Text)
          </span>
          {themeState.footerBrandWordmarkUrl && (
                <button
                  type="button"
                  onClick={() => commitChange(prev => ({ ...prev, footerBrandWordmarkUrl: '' }))}
                  className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              disabled={uploadingImage}
              onChange={async e => {
                const file = e.target.files?.[0];
                if (!file) return;
                const url = await uploadBrandingAsset(file, 'footer-wordmark');
                if (url) commitChange(prev => ({ ...prev, footerBrandWordmarkUrl: url }));
              }}
              className="block w-full text-[10px] text-slate-300 file:mr-2 file:rounded file:border-0 file:bg-slate-700 file:px-2 file:py-0.5 file:text-[10px] file:font-semibold file:text-white cursor-pointer"
            />
        <input
          type="text"
          value={themeState.footerBrandWordmarkUrl || ''}
          onChange={e => commitChange(prev => ({ ...prev, footerBrandWordmarkUrl: e.target.value }))}
          placeholder="Or paste Footer-only Logo PNG URL..."
          className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
        />
      </div>
    </div>
  );

  const renderCustomNavLinksEditor = (
    field: 'headerCustomLinks' | 'footerCustomLinks',
    title: string,
    accentClass: string,
    helperText: string
  ) => {
    const items: ThemeNavCustomLink[] = Array.isArray(themeState[field]) ? themeState[field] : [];
    const updateList = (next: ThemeNavCustomLink[]) =>
      commitChange(prev => ({ ...prev, [field]: next }));

    return (
      <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className={`text-[11px] font-bold uppercase tracking-wider ${accentClass}`}>
            {title}
          </p>
          <button
            type="button"
            disabled={items.length >= 6}
            onClick={() =>
              updateList([
                ...items,
                {
                  id: `${field}-${Date.now().toString(36)}`,
                  label: 'New Link',
                  href: '#schedule',
                  openInNewTab: false,
                },
              ])
            }
            className="rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 px-2 py-0.5 text-[10px] font-semibold text-white cursor-pointer"
          >
            + Add ({items.length}/6)
          </button>
        </div>
        <p className="text-[10px] text-slate-400 leading-relaxed">{helperText}</p>
        {items.length > 0 && (
          <div className="space-y-2">
            {items.map((item, idx) => (
              <div
                key={item.id || `${field}-${idx}`}
                className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 space-y-1.5"
              >
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    maxLength={32}
                    value={item.label}
                    onChange={e => {
                      const copy = [...items];
                      copy[idx] = { ...item, label: e.target.value };
                      updateList(copy);
                    }}
                    placeholder="Label (e.g. Rules PDF)"
                    className="flex-1 min-w-0 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white"
                  />
                  <button
                    type="button"
                    onClick={() => updateList(items.filter((_, i) => i !== idx))}
                    className="rounded border border-rose-500/35 px-1.5 py-1 text-[10px] text-rose-300 hover:bg-rose-950/40 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
                <input
                  type="text"
                  maxLength={300}
                  value={item.href}
                  onChange={e => {
                    const copy = [...items];
                    copy[idx] = { ...item, href: e.target.value };
                    updateList(copy);
                  }}
                  placeholder="https://..., /public/schedule, or #hero"
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white"
                />
                <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.openInNewTab === true}
                    onChange={e => {
                      const copy = [...items];
                      copy[idx] = { ...item, openInNewTab: e.target.checked };
                      updateList(copy);
                    }}
                    className="h-3.5 w-3.5 accent-amber-400"
                  />
                  <span>Open in new tab</span>
                </label>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderVisibilityToggleCard = ({
    itemKey,
    title,
    isOn,
    scopeBadge,
    badgeClass,
    targetSummary,
    whenOffText,
    previewTarget,
    onToggle,
  }: {
    itemKey: string;
    title: string;
    isOn: boolean;
    scopeBadge: string;
    badgeClass: string;
    targetSummary: string;
    whenOffText: string;
    previewTarget: PreviewPageKey | null;
    onToggle: (checked: boolean) => void;
  }) => (
    <div
      key={itemKey}
      className={`rounded-lg border p-2.5 space-y-1.5 transition ${
        isOn ? 'border-slate-800 bg-slate-950/75' : 'border-rose-500/25 bg-rose-950/15'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-100 cursor-pointer min-w-0">
          <input
            type="checkbox"
            checked={isOn}
            onChange={e => onToggle(e.target.checked)}
            className="h-4 w-4 accent-pink-500 shrink-0"
          />
          <span className="truncate">{title}</span>
        </label>
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase ${
              isOn
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
            }`}
          >
            {isOn ? 'ON' : 'OFF'}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 pl-6">
        <span className={`inline-flex rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${badgeClass}`}>
          {scopeBadge}
        </span>
        {previewTarget && (
          <button
            type="button"
            onClick={() => setPreviewPage(previewTarget)}
            className="text-[10px] font-semibold text-amber-300 hover:underline cursor-pointer"
          >
            Preview Page &rarr;
          </button>
        )}
      </div>

      <p className="pl-6 text-[10px] leading-relaxed text-slate-400">
        {isOn ? (
          <>
            <span className="text-slate-300 font-medium">Affects:</span> {targetSummary}
          </>
        ) : (
          <span className="text-rose-200/90">{whenOffText}</span>
        )}
      </p>
    </div>
  );

  type BuiltInSectionStyleKey =
    | 'championship'
    | 'results'
    | 'stages'
    | 'schedule'
    | 'topScorers'
    | 'gallery'
    | 'directory';

  const renderCanvasPlacement = (placement: ThemeBuilderSectionPlacement) => {
    if (!sections.some(s => s.placement === placement)) return null;
    return (
      <ElementorSectionRenderer
        sections={sections}
        placement={placement}
        locale={canvasLocale}
        animationEpoch={animationEpoch}
        previewDevice={device}
        isEditMode
        selectedSectionId={selectedSectionId}
        selectedWidgetId={selectedWidgetId}
        onSelectSection={id => {
          setSelectedSectionId(id);
          setSelectedWidgetId(null);
          setActiveTab('extra');
          setExtraSubTab('inspect');
          scrollToPreviewSection(id);
        }}
        onSelectWidget={(sId, wId) => {
          setSelectedSectionId(sId);
          setSelectedWidgetId(wId);
          setActiveTab('extra');
          setExtraSubTab('inspect');
        }}
        onMoveSection={handleMoveSection}
        onDuplicateSection={handleDuplicateSection}
        onDeleteSection={handleDeleteSection}
        onQuickAddWidget={(sId, wType) => handleAddWidget(wType, sId)}
        onUpdateWidgetPosition={(sId, wId, patch) => {
          updateSections(prev =>
            prev.map(sec =>
              sec.id === sId
                ? {
                    ...sec,
                    widgets: sec.widgets.map(w => (w.id === wId ? patchItemForDevice(w, device, patch) : w)),
                  }
                : sec
            )
          );
        }}
      />
    );
  };

  const renderBuiltInCanvasSection = (key: BuiltInSectionStyleKey) => {
    const isEnabled = publicSections[key];
    const secStyle = themeState.sectionStyles?.[key] || {};
    const isSelected = activeTab === 'global' && selectedSectionStyleKey === key;
    const labelMeta = PUBLIC_SECTION_LABELS[key];

    const openBuiltInInspector = (e: React.MouseEvent) => {
      e.stopPropagation();
      setSelectedSectionId(null);
      setSelectedWidgetId(null);
      setSelectedSectionStyleKey(key);
      setActiveTab('global');
    };

    if (!isEnabled) {
      return (
        <div
          key={`canvas-builtin-${key}`}
          onClick={openBuiltInInspector}
          className={`border-t border-white/10 bg-slate-900/55 px-5 py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-900/80 transition ${
            isSelected ? 'ring-2 ring-inset ring-sky-400' : ''
          }`}
        >
          <span className="text-[11px] font-semibold text-slate-400">
            {labelMeta.title} — Hidden in Visible Dynamic Sections (Click to edit in Theme)
          </span>
          <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-300">
            OFF
          </span>
        </div>
      );
    }

    const baseCanvasTextColor = themeState.textColor || '#FFF8EE';
    const defaultsBySection: Record<
      BuiltInSectionStyleKey,
      { bg: string; text: string; accent: string; eyebrow: string; heading: string }
    > = {
      championship: {
        bg: '#131728',
        text: baseCanvasTextColor,
        accent: themeState.accentColor || '#FDBF0F',
        eyebrow: 'LIVE SCOREBOARD',
        heading: 'Standings & Results Console',
      },
      results: {
        bg: '#18101C',
        text: baseCanvasTextColor,
        accent: themeState.accentColor || '#FDBF0F',
        eyebrow: 'OFFICIAL GAZETTE',
        heading: 'Latest Announced Results',
      },
      stages: {
        bg: '#141B2D',
        text: baseCanvasTextColor,
        accent: themeState.accentColor || '#FDBF0F',
        eyebrow: 'THEMED STAGES',
        heading: 'Festival Stages & Venues',
      },
      schedule: {
        bg: '#121826',
        text: baseCanvasTextColor,
        accent: themeState.accentColor || '#FDBF0F',
        eyebrow: 'TIMETABLE',
        heading: 'Upcoming Programme Schedule',
      },
      topScorers: {
        bg: '#1D1120',
        text: baseCanvasTextColor,
        accent: themeState.accentColor || '#FDBF0F',
        eyebrow: 'INDIVIDUAL HONOURS',
        heading: 'Category Top Scorers',
      },
      gallery: {
        bg: '#111824',
        text: baseCanvasTextColor,
        accent: themeState.accentColor || '#FDBF0F',
        eyebrow: 'MEDIA SHOWCASE',
        heading: 'Gallery & Official Posters',
      },
      directory: {
        bg: '#160D12',
        text: baseCanvasTextColor,
        accent: themeState.accentColor || '#FDBF0F',
        eyebrow: 'PROGRAMME INDEX',
        heading: 'Explore Competitions & Teams',
      },
    };

    const defs = defaultsBySection[key];
    const bgStart = secStyle.backgroundColor?.trim() || defs.bg;
    const bgEnd = secStyle.gradientEndColor?.trim();
    const txtColor = secStyle.textColor?.trim() || defs.text;
    const accColor = secStyle.accentColor?.trim() || defs.accent;
    const eyebrowText = secStyle.eyebrow?.trim() || defs.eyebrow;
    const headingText = secStyle.heading?.trim() || defs.heading;
    const stagesList =
      festivalStages.length > 0
        ? festivalStages.slice(0, 4)
        : [
            { id: 'preview-1', code: 'S1', name: 'Main Stage 01', venue: 'Central Auditorium' },
            { id: 'preview-2', code: 'S2', name: 'Stage 02 · Literary Hall', venue: 'North Wing' },
          ];
    const isMasonry = key === 'gallery' && themeState.galleryLayout === 'masonry';

    return (
      <section
        key={`canvas-builtin-${key}`}
        onClick={openBuiltInInspector}
        style={{
          ...(bgEnd
            ? { backgroundImage: `linear-gradient(135deg, ${bgStart}, ${bgEnd})` }
            : { backgroundColor: bgStart }),
          color: txtColor,
        }}
        className={`relative border-t border-white/10 px-5 sm:px-7 py-7 cursor-pointer transition ${
          isSelected ? 'ring-2 ring-inset ring-sky-400' : 'hover:ring-1 hover:ring-inset hover:ring-white/25'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="space-y-0.5 min-w-0">
            <span
              className="inline-block text-[10px] font-bold uppercase tracking-[0.2em]"
              style={{ color: accColor }}
            >
              {eyebrowText}
            </span>
            <h3
              className="text-base sm:text-lg font-extrabold tracking-tight break-words [overflow-wrap:anywhere]"
              style={{ fontFamily: 'var(--fest-heading-font)' }}
            >
              {headingText}
            </h3>
          </div>
          <span className="rounded-md bg-black/45 border border-white/15 px-2.5 py-0.5 text-[10px] font-bold text-slate-200">
            {labelMeta.title} · Click to style
          </span>
        </div>

        {key === 'championship' && (
          <div className={`grid gap-2.5 ${device === 'mobile' ? 'grid-cols-1' : 'grid-cols-3'}`}>
            {['Overall Standings', 'Group Points', 'Live Filter Bar'].map((cardTitle, idx) => (
              <div key={cardTitle} className="rounded-xl border border-white/15 bg-black/25 p-3 space-y-1">
                <p className="text-[10px] font-bold uppercase opacity-75">0{idx + 1}</p>
                <p className="text-xs font-bold">{cardTitle}</p>
                <p className="text-[11px] opacity-70">Live team scores &amp; category standings</p>
              </div>
            ))}
          </div>
        )}

        {key === 'results' && (
          <div className={`grid gap-2.5 ${device === 'mobile' ? 'grid-cols-1' : 'grid-cols-2'}`}>
            {['Competition Result Card #1', 'Competition Result Card #2'].map(item => (
              <div key={item} className="rounded-xl border border-white/15 bg-black/25 p-3 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold">{item}</p>
                  <p className="text-[11px] opacity-70">1st · 2nd · 3rd prizes &amp; points published live</p>
                </div>
                <span
                  className="rounded px-2 py-0.5 text-[10px] font-bold text-slate-950 shrink-0"
                  style={{ backgroundColor: accColor }}
                >
                  Published
                </span>
              </div>
            ))}
          </div>
        )}

        {key === 'stages' && (
          <div className={`grid gap-2.5 ${device === 'mobile' ? 'grid-cols-1' : 'grid-cols-2'}`}>
            {stagesList.map((stage, idx) => {
              const detail = themeState.stageDescriptions?.[stage.id];
              return (
                <div key={stage.id} className="rounded-xl border border-white/15 bg-black/25 p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase" style={{ color: accColor }}>
                      {String(idx + 1).padStart(2, '0')} · {stage.code || 'STAGE'}
                    </span>
                    <span className="text-[10px] opacity-70 truncate">{stage.venue}</span>
                  </div>
                  <p className="text-xs font-bold">{detail?.subtitle?.trim() || stage.name}</p>
                  <p className="text-[11px] opacity-75 line-clamp-2">
                    {detail?.description?.trim() || `${stage.name} live schedule, programmes & stage announcements.`}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {key === 'schedule' && (
          <div className="rounded-xl border border-white/15 bg-black/25 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold">Stage &amp; Day Timeline Preview</span>
            <span className="opacity-75">Shows live upcoming festival sessions in chronological order</span>
          </div>
        )}

        {key === 'topScorers' && (
          <div className={`grid gap-2.5 ${device === 'mobile' ? 'grid-cols-1' : 'grid-cols-3'}`}>
            {['Kalathilakam / Top Star', 'Sargaprathibha', 'Category Leader'].map(title => (
              <div key={title} className="rounded-xl border border-white/15 bg-black/25 p-3">
                <p className="text-xs font-bold" style={{ color: accColor }}>{title}</p>
                <p className="text-[11px] opacity-70 mt-0.5">Individual point leaders synced from results</p>
              </div>
            ))}
          </div>
        )}

        {key === 'gallery' && (
          <div className={isMasonry ? 'columns-2 sm:columns-3 gap-2.5 space-y-2.5' : `grid gap-2.5 ${device === 'mobile' ? 'grid-cols-2' : 'grid-cols-4'}`}>
            {[1, 2, 3, 4].map(n => (
              <div
                key={n}
                className={`rounded-xl border border-white/15 bg-black/30 flex items-center justify-center text-[11px] font-semibold opacity-80 ${
                  isMasonry ? (n % 2 === 0 ? 'h-24 break-inside-avoid' : 'h-16 break-inside-avoid') : 'h-20'
                }`}
              >
                {isMasonry ? `Masonry Poster ${n}` : `Poster ${n}`}
              </div>
            ))}
          </div>
        )}

        {key === 'directory' && (
          <div className="rounded-xl border border-white/15 bg-black/25 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold">Competition, Student &amp; Team Search Directory</span>
            <span
              className="rounded px-2.5 py-1 text-[10px] font-bold text-slate-950"
              style={{ backgroundColor: accColor }}
            >
              Browse All Events
            </span>
          </div>
        )}
      </section>
    );
  };

  const orderedMiddleSections = (() => {
    const baseOrder = ['schedule', 'stages', 'topScorers', 'gallery'] as const;
    const savedOrder = (themeState.sectionOrder || []).filter(
      (k): k is (typeof baseOrder)[number] => (baseOrder as readonly string[]).includes(k)
    );
    return [...savedOrder, ...baseOrder.filter(k => !savedOrder.includes(k))];
  })();

  return (
    <div dir="ltr" className="h-screen w-full flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      {/* Top Elementor Studio Toolbar (No Sidebar) */}
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3 sm:px-4 py-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href={resolvedBackHref}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{resolvedBackLabel}</span>
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs sm:text-sm font-bold text-white truncate">
                {festival?.name || localized.festivalName}
              </span>
              {festival?.slug && (
                <span className="hidden sm:inline rounded bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-sky-300">
                  {festival.isLegacyRoot ? '/public' : `/${festival.slug}`}
                </span>
              )}
              <FestioPlatformBadge tone="dark" compact prefix="" className="hidden xl:inline-flex" />
            </div>
            <p className="text-[10px] text-slate-400 hidden sm:block">
              {isFestAdminMode
                ? 'Festival Admin Elementor Page & Theme Builder'
                : 'Super Admin Elementor Page & Theme Builder'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-700 bg-slate-950 p-0.5">
            {(
              [
                ['desktop', Monitor, 'Desktop'],
                ['tablet', Tablet, 'Tablet'],
                ['mobile', Smartphone, 'Mobile'],
              ] as const
            ).map(([modeId, Icon, label]) => (
              <button
                key={modeId}
                type="button"
                onClick={() => setDevice(modeId)}
                aria-label={`${label} view`}
                className={`rounded-md p-1.5 cursor-pointer transition ${
                  device === modeId ? 'bg-pink-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>

          <div className="inline-flex items-center rounded-lg border border-slate-700 bg-slate-950 p-0.5">
            {SUPPORTED_FESTIVAL_LOCALES.map(loc => (
              <button
                key={loc}
                type="button"
                onClick={() => setCanvasLocale(loc)}
                className={`rounded-md px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                  canvasLocale === loc ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                {FESTIVAL_LOCALE_META[loc].nativeLabel}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setAnimationEpoch(e => e + 1)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs font-medium text-sky-300 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Replay Animations</span>
          </button>

          <button
            type="button"
            onClick={handleUndo}
            disabled={history.length === 0 || saving}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 disabled:opacity-40 cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Undo</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            disabled={saving}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 disabled:opacity-40 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Reset</span>
          </button>

          {festival && (
            <Link
              href={festival.isLegacyRoot ? '/public' : `/${encodeURIComponent(festival.slug || festival.id)}`}
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Preview Site</span>
            </Link>
          )}

          <button
            type="button"
            onClick={handlePublish}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50 cursor-pointer shadow-sm"
          >
            <Check className="h-3.5 w-3.5" />
            <span>{saving ? 'Publishing…' : 'Publish'}</span>
          </button>
        </div>
      </header>

      {statusMessage && (
        <div
          className={`shrink-0 px-4 py-2 text-xs font-semibold border-b ${
            statusMessage.tone === 'error'
              ? 'border-red-500/40 bg-red-500/15 text-red-200'
              : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* Elementor Two-Column Studio Workspace */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col lg:flex-row">
        {/* Left Elementor Drawer (340px) */}
        <aside className="w-full lg:w-[340px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-900 flex flex-col min-h-0 max-h-[44vh] lg:max-h-none">
          {/* Drawer Tabs */}
          <div className="grid grid-cols-4 border-b border-slate-800 bg-slate-950/60 text-[11px] font-bold">
            {(
              [
                ['hero', Sparkles, '1. Hero'],
                ['content', Type, '2. Content'],
                ['extra', Plus, '+ Extra'],
                ['global', Palette, 'Theme'],
              ] as const
            ).map(([tabId, Icon, label]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`flex flex-col items-center justify-center gap-1 py-2.5 border-b-2 cursor-pointer transition ${
                  activeTab === tabId
                    ? 'border-pink-500 text-pink-400 bg-slate-900'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {activeTab === 'hero' && (
              <div className="space-y-4">
                <div className="rounded-xl border border-amber-400/35 bg-gradient-to-br from-rose-950/60 via-slate-900 to-amber-950/35 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                      Section 1 · Hero Studio
                    </span>
                    <button
                      type="button"
                      onClick={handleApplyPublicSignaturePreset}
                      className="rounded bg-amber-400 hover:bg-amber-300 px-2 py-1 text-[10px] font-extrabold text-slate-950 cursor-pointer"
                    >
                      Load /public Style
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    Customize the Hero background image (replace dotted art), text, featured image &amp; animation.
                  </p>
                </div>

                {/* Header & Footer Festival Name (PNG or Text + Font) */}
                {renderHeaderFooterBrandCard()}

                {/* 1A. Hero Background */}
                <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                    Hero Background (Replace Dotted Art)
                  </p>
                  <div className="grid grid-cols-3 gap-1.5 text-[10px] font-bold">
                    {(
                      [
                        ['custom-image', 'Custom Image'],
                        ['halftone', 'Dotted Art'],
                        ['gradient', 'Gradient'],
                      ] as const
                    ).map(([mode, lbl]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() =>
                          commitChange(prev => ({
                            ...prev,
                            heroBackdropStyle: mode,
                          }))
                        }
                        className={`rounded-lg border px-2 py-1.5 cursor-pointer transition ${
                          (themeState.heroBackdropStyle || (festival?.isLegacyRoot ? 'halftone' : 'gradient')) === mode
                            ? 'border-pink-500 bg-pink-600/20 text-white'
                            : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  <p className="text-[10px] text-slate-400">
                    Choose <strong className="text-slate-200">Custom Image</strong> to replace the red dotted backdrop, or <strong className="text-slate-200">Gradient</strong> to apply your Theme Colors.
                  </p>

                  <div className="space-y-1.5 pt-1">
                    <label className="block text-[11px] text-slate-300">
                      Upload Hero Background Image (PNG/JPG/WebP)
                    </label>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      disabled={uploadingImage}
                      onChange={async e => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const url = await uploadBrandingAsset(file, 'hero-bg');
                        if (url) {
                          commitChange(prev => ({
                            ...prev,
                            heroBackdropStyle: 'custom-image',
                            heroBackgroundImageUrl: url,
                          }));
                        }
                      }}
                      className="block w-full text-[11px] text-slate-300 file:mr-2 file:rounded file:border-0 file:bg-pink-600 file:px-2.5 file:py-1 file:text-[11px] file:font-semibold file:text-white cursor-pointer"
                    />
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={themeState.heroBackgroundImageUrl || ''}
                        onChange={e =>
                          commitChange(prev => ({
                            ...prev,
                            heroBackdropStyle: e.target.value ? 'custom-image' : prev.heroBackdropStyle,
                            heroBackgroundImageUrl: e.target.value,
                          }))
                        }
                        placeholder="Or paste background image URL..."
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      />
                      {themeState.heroBackgroundImageUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            commitChange(prev => ({
                              ...prev,
                              heroBackgroundImageUrl: '',
                              heroBackdropStyle: 'halftone',
                            }))
                          }
                          className="shrink-0 rounded border border-slate-700 px-2 text-[10px] text-rose-300 hover:bg-slate-800 cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80">
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">Hero Height</span>
                      <select
                        value={themeState.heroHeightMode || 'standard'}
                        onChange={e =>
                          commitChange(prev => ({
                            ...prev,
                            heroHeightMode: e.target.value as PublicThemeSettings['heroHeightMode'],
                          }))
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="standard">Standard</option>
                        <option value="fullscreen">Full Screen Showcase</option>
                        <option value="compact">Compact</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">Scrim Overlay Tint</span>
                      <div className="flex gap-1">
                        <input
                          type="color"
                          value={isValidHexColor(themeState.heroOverlayColor) ? themeState.heroOverlayColor : '#140A0C'}
                          onChange={e => commitChange(prev => ({ ...prev, heroOverlayColor: e.target.value }))}
                          className="h-7 w-full rounded border border-slate-700 bg-slate-900 cursor-pointer"
                        />
                        {themeState.heroOverlayColor && (
                          <button
                            type="button"
                            onClick={() => commitChange(prev => ({ ...prev, heroOverlayColor: '' }))}
                            className="rounded border border-slate-700 px-1.5 text-[10px] text-slate-300"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </label>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-slate-400">
                      <span>Hero Overlay Dark Scrim ({themeState.heroOverlayOpacity ?? (themeState.heroBackdropStyle === 'custom-image' ? 55 : 0)}%)</span>
                      <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(themeState.heroNoiseTexture)}
                          onChange={e => commitChange(prev => ({ ...prev, heroNoiseTexture: e.target.checked }))}
                          className="accent-pink-500"
                        />
                        Grain Texture
                      </label>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={95}
                      step={5}
                      value={themeState.heroOverlayOpacity ?? (themeState.heroBackdropStyle === 'custom-image' ? 55 : 0)}
                      onChange={e => commitChange(prev => ({ ...prev, heroOverlayOpacity: Number(e.target.value) }))}
                      className="w-full accent-pink-500"
                    />
                  </div>
                </div>

                {/* 1B. Hero Texts & Title Artwork */}
                <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                      Hero Text ({FESTIVAL_LOCALE_META[canvasLocale].nativeLabel})
                    </p>
                    <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={themeState.showHeroBadge !== false}
                        onChange={e => commitChange(prev => ({ ...prev, showHeroBadge: e.target.checked }))}
                        className="accent-pink-500"
                      />
                      Show Badge
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-[10px] text-slate-400">Campus / Organization Badge</span>
                    <input
                      type="text"
                      dir={dir}
                      maxLength={150}
                      value={localized.institutionName || ''}
                      onChange={e => updateHeroLocalizedText('institutionName', e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[10px] text-slate-400">Hero Main Title</span>
                    <input
                      type="text"
                      dir={dir}
                      maxLength={100}
                      value={localized.festivalName || ''}
                      onChange={e => updateHeroLocalizedText('festivalName', e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                    />
                  </label>

                  <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-900/60 p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-300">Optional Hero Title Artwork (PNG/SVG)</span>
                      <div className="flex items-center gap-2">
                        {festival?.isLegacyRoot && !themeState.heroTitleImageUrl && (
                          <button
                            type="button"
                            onClick={() => commitChange(prev => ({ ...prev, heroTitleImageUrl: '/images/theme.png' }))}
                            className="text-[10px] text-amber-300 hover:underline cursor-pointer"
                          >
                            Use theme.png
                          </button>
                        )}
                        {themeState.heroTitleImageUrl && (
                          <button
                            type="button"
                            onClick={() => commitChange(prev => ({ ...prev, heroTitleImageUrl: '' }))}
                            className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                          >
                            Use Text Title
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      disabled={uploadingImage}
                      onChange={async e => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const url = await uploadBrandingAsset(file, 'hero-title');
                        if (url) commitChange(prev => ({ ...prev, heroTitleImageUrl: url }));
                      }}
                      className="block w-full text-[10px] text-slate-300 file:mr-2 file:rounded file:border-0 file:bg-amber-400 file:px-2 file:py-0.5 file:text-[10px] file:font-bold file:text-slate-950"
                    />
                  </div>

                  <label className="block space-y-1">
                    <span className="text-[10px] text-slate-400">Subtitle / Tagline</span>
                    <input
                      type="text"
                      dir={dir}
                      maxLength={200}
                      value={localized.tagline || ''}
                      onChange={e => updateHeroLocalizedText('tagline', e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[10px] text-slate-400">Hero Description</span>
                    <textarea
                      rows={2}
                      dir={dir}
                      maxLength={300}
                      value={localized.heroBannerText || ''}
                      onChange={e => updateHeroLocalizedText('heroBannerText', e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[10px] text-slate-400">Location / Venue</span>
                    <input
                      type="text"
                      dir={dir}
                      maxLength={150}
                      value={localized.location || ''}
                      onChange={e => updateHeroLocalizedText('location', e.target.value)}
                      placeholder="e.g. Vavoor, Malappuram, Kerala"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">Primary CTA Text</span>
                      <input
                        type="text"
                        maxLength={48}
                        value={themeState.heroPrimaryCtaLabel || ''}
                        onChange={e => commitChange(prev => ({ ...prev, heroPrimaryCtaLabel: e.target.value }))}
                        placeholder={t.exploreResults}
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">Primary CTA Link</span>
                      <input
                        type="text"
                        value={themeState.heroPrimaryCtaHref || ''}
                        onChange={e => commitChange(prev => ({ ...prev, heroPrimaryCtaHref: e.target.value }))}
                        placeholder="#results-directory"
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">Secondary CTA Text</span>
                      <input
                        type="text"
                        maxLength={48}
                        value={themeState.heroSecondaryCtaLabel || ''}
                        onChange={e => commitChange(prev => ({ ...prev, heroSecondaryCtaLabel: e.target.value }))}
                        placeholder={t.teamChampionship}
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">Secondary CTA Link</span>
                      <input
                        type="text"
                        value={themeState.heroSecondaryCtaHref || ''}
                        onChange={e => commitChange(prev => ({ ...prev, heroSecondaryCtaHref: e.target.value }))}
                        placeholder="#team-championship"
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">Secondary CTA Style</span>
                      <select
                        value={themeState.heroSecondaryCtaVariant || 'outline'}
                        onChange={e =>
                          commitChange(prev => ({
                            ...prev,
                            heroSecondaryCtaVariant: e.target.value as 'outline' | 'hand-drawn',
                          }))
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="outline">Crisp Outline</option>
                        <option value="hand-drawn">Editorial Organic Frame</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">Hero Accent / Malayalam Line</span>
                      <input
                        type="text"
                        maxLength={140}
                        value={themeState.heroAccentLine || ''}
                        onChange={e => commitChange(prev => ({ ...prev, heroAccentLine: e.target.value }))}
                        placeholder="e.g. കോശം മുതൽ ആകാശം വരെ"
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      />
                    </label>
                  </div>

                  {themeState.heroAccentLine?.trim() && (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="text-[10px] text-slate-400">Accent Line Gradient Start</span>
                        <input
                          type="color"
                          value={isValidHexColor(themeState.heroAccentGradientFrom) ? themeState.heroAccentGradientFrom : '#6EC27C'}
                          onChange={e => commitChange(prev => ({ ...prev, heroAccentGradientFrom: e.target.value }))}
                          className="h-7 w-full rounded border border-slate-700 bg-slate-900 cursor-pointer"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[10px] text-slate-400">Accent Line Gradient End</span>
                        <input
                          type="color"
                          value={isValidHexColor(themeState.heroAccentGradientTo) ? themeState.heroAccentGradientTo : '#FDBC5C'}
                          onChange={e => commitChange(prev => ({ ...prev, heroAccentGradientTo: e.target.value }))}
                          className="h-7 w-full rounded border border-slate-700 bg-slate-900 cursor-pointer"
                        />
                      </label>
                    </div>
                  )}

                  <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                      Hero Text &amp; Button Colors
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          ['heroTitleColor', 'Main Title Color', '#FFFFFF'],
                          ['heroTaglineColor', 'Tagline Color', themeState.accentColor || '#FDBF0F'],
                          ['heroBodyColor', 'Description / Chip Text', '#FFF8EE'],
                          ['heroBadgeTextColor', 'Host Badge Text', '#FFF8EE'],
                          ['heroBadgeBgColor', 'Host Badge Fill', themeState.primaryColor || '#4A0A1C'],
                          ['heroBadgeBorderColor', 'Host Badge Border', themeState.accentColor || '#FDBF0F'],
                          ['heroChipBgColor', 'Date / Venue Chip Fill', themeState.surfaceColor || '#1A080B'],
                          ['heroChipBorderColor', 'Date / Venue Chip Border', themeState.accentColor || '#FDBF0F'],
                          ['heroPrimaryCtaBgColor', 'Primary Button Fill', themeState.accentColor || '#FDBF0F'],
                          ['heroPrimaryCtaTextColor', 'Primary Button Text', '#1A080B'],
                          ['heroSecondaryCtaTextColor', 'Secondary Button Text', '#FFF8EE'],
                          ['heroSecondaryCtaBorderColor', 'Secondary Button Border', themeState.accentColor || '#FDBF0F'],
                        ] as const
                      ).map(([field, label, fallbackHex]) => {
                        const val = themeState[field];
                        return (
                          <div key={field} className="space-y-0.5">
                            <div className="flex items-center justify-between text-[10px] text-slate-400">
                              <span className="truncate">{label}</span>
                              {val && (
                                <button
                                  type="button"
                                  onClick={() => commitChange(prev => ({ ...prev, [field]: '' }))}
                                  className="text-rose-400 hover:underline cursor-pointer"
                                >
                                  Auto
                                </button>
                              )}
                            </div>
                            <input
                              type="color"
                              value={isValidHexColor(val) ? val : fallbackHex}
                              onChange={e => commitChange(prev => ({ ...prev, [field]: e.target.value }))}
                              className="h-7 w-full rounded border border-slate-700 bg-slate-900 cursor-pointer"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Hero Text Block Visibility, Position & Layering per Device */}
                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-bold text-slate-200">
                        Hero Text Position &amp; Visibility ({device.toUpperCase()})
                      </span>
                      {(activeHeroLayout.textOffsetX !== 0 ||
                        activeHeroLayout.textOffsetY !== 0 ||
                        activeHeroLayout.textZIndex !== 10) && (
                        <button
                          type="button"
                          onClick={() =>
                            updateHeroDeviceLayout({
                              heroTextOffsetX: device === 'desktop' ? 0 : undefined,
                              heroTextOffsetY: device === 'desktop' ? 0 : undefined,
                              heroTextZIndex: device === 'desktop' ? 10 : undefined,
                            })
                          }
                          className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                        >
                          {device === 'desktop' ? 'Reset' : 'Reset to Desktop'}
                        </button>
                      )}
                    </div>

                    <div className="space-y-1 rounded border border-slate-800 bg-slate-950/70 p-1.5">
                      <span className="text-[9px] font-semibold text-slate-400 block">
                        Show Hero Text Elements on {device.toUpperCase()}:
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {(
                          [
                            ['hideHeroText', 'All Text'],
                            ['hideHeroBadge', 'Badge'],
                            ['hideHeroTagline', 'Tagline'],
                            ['hideHeroBannerText', 'Paragraph'],
                            ['hideHeroChips', 'Date/Loc'],
                            ['hideHeroCtas', 'Buttons'],
                          ] as const
                        ).map(([flag, lbl]) => {
                          const isHidden = Boolean(themeState.responsive?.[device]?.[flag]);
                          return (
                            <button
                              key={flag}
                              type="button"
                              onClick={() => updateDeviceResponsive({ [flag]: !isHidden })}
                              className={`rounded border px-1.5 py-0.5 text-[9px] font-bold cursor-pointer ${
                                isHidden
                                  ? 'border-rose-500/50 bg-rose-950/50 text-rose-300 line-through'
                                  : 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
                              }`}
                            >
                              {lbl} {isHidden ? 'OFF' : 'ON'}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-0.5">
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>Move X (px)</span>
                          <span className="font-mono text-sky-300">{activeHeroLayout.textOffsetX}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <input
                            type="range"
                            min={-1200}
                            max={1200}
                            step={5}
                            value={activeHeroLayout.textOffsetX}
                            onChange={e =>
                              updateHeroDeviceLayout({
                                heroTextOffsetX: Number(e.target.value) || 0,
                              })
                            }
                            className="w-full accent-sky-400 cursor-pointer"
                          />
                          <input
                            type="number"
                            min={-1200}
                            max={1200}
                            value={activeHeroLayout.textOffsetX}
                            onChange={e =>
                              updateHeroDeviceLayout({
                                heroTextOffsetX: Number(e.target.value) || 0,
                              })
                            }
                            className="w-14 rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[10px] font-mono text-white"
                          />
                        </div>
                      </label>
                      <label className="block space-y-0.5">
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>Move Y (px)</span>
                          <span className="font-mono text-sky-300">{activeHeroLayout.textOffsetY}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <input
                            type="range"
                            min={-1200}
                            max={1200}
                            step={5}
                            value={activeHeroLayout.textOffsetY}
                            onChange={e =>
                              updateHeroDeviceLayout({
                                heroTextOffsetY: Number(e.target.value) || 0,
                              })
                            }
                            className="w-full accent-sky-400 cursor-pointer"
                          />
                          <input
                            type="number"
                            min={-1200}
                            max={1200}
                            value={activeHeroLayout.textOffsetY}
                            onChange={e =>
                              updateHeroDeviceLayout({
                                heroTextOffsetY: Number(e.target.value) || 0,
                              })
                            }
                            className="w-14 rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[10px] font-mono text-white"
                          />
                        </div>
                      </label>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[10px] text-slate-400">Text Layer Order (Z)</span>
                      <div className="flex items-center gap-1">
                        {[
                          { label: 'Behind', z: 2 },
                          { label: 'Normal', z: 10 },
                          { label: 'Front', z: 30 },
                        ].map(opt => (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => updateHeroDeviceLayout({ heroTextZIndex: opt.z })}
                            className={`rounded px-1.5 py-0.5 text-[9px] font-bold border cursor-pointer ${
                              activeHeroLayout.textZIndex === opt.z
                                ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                                : 'border-slate-700 bg-slate-950 text-slate-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                        <input
                          type="number"
                          min={-20}
                          max={100}
                          value={activeHeroLayout.textZIndex}
                          onChange={e =>
                            updateHeroDeviceLayout({
                              heroTextZIndex: Number(e.target.value) || 10,
                            })
                          }
                          className="w-11 rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[10px] font-mono text-white"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* 1C. Hero Featured Image (Right Column) & Animation */}
                <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                      Hero Image &amp; Animation (Right)
                    </p>
                    <div className="flex items-center gap-2">
                      {!themeState.heroArtworkUrl && (festival?.isLegacyRoot || themeState.hideHeroPrimaryArtwork) && (
                        <button
                          type="button"
                          onClick={() =>
                            commitChange(prev => ({
                              ...prev,
                              heroArtworkUrl: '/images/lamp.png',
                              hideHeroPrimaryArtwork: false,
                            }))
                          }
                          className="text-[10px] text-amber-300 hover:underline cursor-pointer"
                        >
                          Use lamp.png
                        </button>
                      )}
                      {themeState.hideHeroPrimaryArtwork ? (
                        <button
                          type="button"
                          onClick={() => commitChange(prev => ({ ...prev, hideHeroPrimaryArtwork: false }))}
                          className="rounded border border-emerald-400/50 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                        >
                          Restore Default
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            commitChange(prev => ({
                              ...prev,
                              heroArtworkUrl: '',
                              hideHeroPrimaryArtwork: true,
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded border border-rose-500/50 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" /> Remove Image
                        </button>
                      )}
                    </div>
                  </div>
                  {themeState.hideHeroPrimaryArtwork && (
                    <p className="rounded border border-slate-700 bg-slate-900/80 px-2 py-1 text-[10px] text-slate-300">
                      Primary Hero image is removed/hidden. Upload an image below or click Restore Default to show it again.
                    </p>
                  )}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    disabled={uploadingImage}
                    onChange={async e => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const url = await uploadBrandingAsset(file, 'hero-art');
                      if (url) commitChange(prev => ({ ...prev, heroArtworkUrl: url, hideHeroPrimaryArtwork: false }));
                    }}
                    className="block w-full text-[11px] text-slate-300 file:mr-2 file:rounded file:border-0 file:bg-pink-600 file:px-2.5 file:py-1 file:text-[11px] file:font-semibold file:text-white cursor-pointer"
                  />
                  <input
                    type="text"
                    value={themeState.heroArtworkUrl || ''}
                    onChange={e =>
                      commitChange(prev => ({
                        ...prev,
                        heroArtworkUrl: e.target.value,
                        ...(e.target.value.trim() ? { hideHeroPrimaryArtwork: false } : {}),
                      }))
                    }
                    placeholder="Or image URL (e.g. /images/lamp.png)"
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">
                        Image Animation ({ANIMATION_PRESET_OPTIONS.length - 1} Effects)
                      </span>
                      <select
                        value={themeState.heroArtworkAnimation?.preset || (festival?.isLegacyRoot ? 'swing-pendulum' : 'float-slow')}
                        onChange={e => {
                          const preset = e.target.value as WidgetAnimationPreset;
                          const opt = ANIMATION_PRESET_OPTIONS.find(o => o.id === preset);
                          commitChange(prev => ({
                            ...prev,
                            heroArtworkAnimation: {
                              preset,
                              durationMs: prev.heroArtworkAnimation?.durationMs || 3600,
                              delayMs: 0,
                              iteration: opt?.defaultIteration || 'infinite',
                            },
                          }));
                          setAnimationEpoch(n => n + 1);
                        }}
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      >
                        {ANIMATION_PRESET_OPTIONS.map(opt => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">Duration (ms)</span>
                      <input
                        type="number"
                        min={300}
                        max={8000}
                        step={200}
                        value={themeState.heroArtworkAnimation?.durationMs || 3600}
                        onChange={e =>
                          commitChange(prev => ({
                            ...prev,
                            heroArtworkAnimation: {
                              preset: prev.heroArtworkAnimation?.preset || 'float-slow',
                              durationMs: Number(e.target.value) || 3600,
                              delayMs: 0,
                              iteration: prev.heroArtworkAnimation?.iteration || 'infinite',
                            },
                          }))
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      />
                    </label>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-300">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={(themeState.heroArtworkAnimation?.iteration || 'infinite') === 'infinite'}
                        onChange={e =>
                          commitChange(prev => ({
                            ...prev,
                            heroArtworkAnimation: {
                              preset: prev.heroArtworkAnimation?.preset || (festival?.isLegacyRoot ? 'swing-pendulum' : 'float-slow'),
                              durationMs: prev.heroArtworkAnimation?.durationMs || 3600,
                              delayMs: 0,
                              iteration: e.target.checked ? 'infinite' : 'once',
                            },
                          }))
                        }
                        className="h-3.5 w-3.5 accent-amber-400"
                      />
                      <span>Loop Continuously (∞)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setAnimationEpoch(n => n + 1)}
                      className="inline-flex items-center gap-1 text-[10px] text-sky-300 hover:underline cursor-pointer"
                    >
                      <Play className="h-3 w-3" />
                      Replay
                    </button>
                  </div>
                  <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer pt-1">
                    <span>Golden Animated Halo Rings</span>
                    <input
                      type="checkbox"
                      checked={themeState.heroShowHalo ?? Boolean(festival?.isLegacyRoot)}
                      onChange={e => commitChange(prev => ({ ...prev, heroShowHalo: e.target.checked }))}
                      className="h-4 w-4 accent-amber-400"
                    />
                  </label>

                  {/* Primary Hero Image Size, Layering & Position Adjustment (Per-Device Aware) */}
                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-bold text-slate-200">
                        Primary Image ({device.toUpperCase()})
                      </span>
                      {(activeHeroLayout.artworkScalePercent !== 100 ||
                        activeHeroLayout.artworkOffsetX !== 0 ||
                        activeHeroLayout.artworkOffsetY !== 0 ||
                        activeHeroLayout.artworkLayer !== 'stage' ||
                        activeHeroLayout.artworkOpacity !== 100 ||
                        activeHeroLayout.artworkZIndex !== undefined) && (
                        <button
                          type="button"
                          onClick={() =>
                            updateHeroDeviceLayout({
                              heroArtworkLayer: device === 'desktop' ? 'stage' : undefined,
                              heroArtworkPosX: device === 'desktop' ? 50 : undefined,
                              heroArtworkPosY: device === 'desktop' ? 50 : undefined,
                              heroArtworkScalePercent: device === 'desktop' ? 100 : undefined,
                              heroArtworkOffsetX: device === 'desktop' ? 0 : undefined,
                              heroArtworkOffsetY: device === 'desktop' ? 0 : undefined,
                              heroArtworkOpacity: device === 'desktop' ? 100 : undefined,
                              heroArtworkZIndex: undefined,
                            })
                          }
                          className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                        >
                          {device === 'desktop' ? 'Reset All' : 'Reset to Desktop'}
                        </button>
                      )}
                    </div>

                    <DeviceVisibilityControl
                      label="Show Primary Image on Devices"
                      activeDevice={device}
                      value={{
                        hideOnDesktop: Boolean(themeState.responsive?.desktop?.hideHeroArtwork),
                        hideOnTablet: Boolean(themeState.responsive?.tablet?.hideHeroArtwork),
                        hideOnMobile: Boolean(themeState.responsive?.mobile?.hideHeroArtwork),
                      }}
                      onChange={visPatch =>
                        commitChange(prev => ({
                          ...prev,
                          responsive: {
                            ...(prev.responsive || {}),
                            ...(visPatch.hideOnDesktop !== undefined
                              ? {
                                  desktop: {
                                    ...(prev.responsive?.desktop || {}),
                                    hideHeroArtwork: visPatch.hideOnDesktop,
                                  },
                                }
                              : {}),
                            ...(visPatch.hideOnTablet !== undefined
                              ? {
                                  tablet: {
                                    ...(prev.responsive?.tablet || {}),
                                    hideHeroArtwork: visPatch.hideOnTablet,
                                  },
                                }
                              : {}),
                            ...(visPatch.hideOnMobile !== undefined
                              ? {
                                  mobile: {
                                    ...(prev.responsive?.mobile || {}),
                                    hideHeroArtwork: visPatch.hideOnMobile,
                                  },
                                }
                              : {}),
                          },
                        }))
                      }
                    />

                    {device !== 'desktop' && (
                      <p className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[9px] text-amber-200">
                        Editing {device.toUpperCase()} position/size only — Desktop stays unchanged.
                      </p>
                    )}

                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 block">Placement &amp; Depth Layer</span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            ['behind-text', 'Behind Text'],
                            ['stage', 'Right Stage'],
                            ['in-front', 'In Front'],
                          ] as const
                        ).map(([layerVal, layerLabel]) => {
                          const activeLayer = activeHeroLayout.artworkLayer || 'stage';
                          return (
                            <button
                              key={layerVal}
                              type="button"
                              onClick={() =>
                                updateHeroDeviceLayout({
                                  heroArtworkLayer: layerVal,
                                  heroArtworkPosX: activeHeroLayout.artworkPosX ?? 50,
                                  heroArtworkPosY: activeHeroLayout.artworkPosY ?? 50,
                                  heroArtworkZIndex:
                                    layerVal === 'behind-text' ? 4 : layerVal === 'in-front' ? 25 : 10,
                                })
                              }
                              className={`rounded border px-1.5 py-1 text-[10px] font-bold cursor-pointer ${
                                activeLayer === layerVal
                                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                                  : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                              }`}
                            >
                              {layerLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {(activeHeroLayout.artworkLayer === 'stage' || !activeHeroLayout.artworkLayer) && (
                      <button
                        type="button"
                        onClick={() =>
                          updateHeroDeviceLayout({
                            heroArtworkLayer: 'in-front',
                            heroArtworkPosX: 78,
                            heroArtworkPosY: 75,
                            heroArtworkOffsetX: 0,
                            heroArtworkOffsetY: 0,
                          })
                        }
                        className="w-full rounded border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-2 py-1 text-[9px] font-bold text-emerald-200 cursor-pointer"
                      >
                        Float Without Extra Space ({device.toUpperCase()})
                      </button>
                    )}

                    {(activeHeroLayout.artworkLayer === 'behind-text' ||
                      activeHeroLayout.artworkLayer === 'in-front') && (
                      <div className="grid grid-cols-2 gap-1.5 rounded border border-sky-500/30 bg-sky-950/20 p-1.5">
                        <label className="block space-y-0.5">
                          <div className="flex items-center justify-between text-[9px] text-slate-300">
                            <span>Canvas X (%)</span>
                            <span className="font-mono text-sky-300">{activeHeroLayout.artworkPosX}%</span>
                          </div>
                          <input
                            type="range"
                            min={-20}
                            max={120}
                            step={1}
                            value={activeHeroLayout.artworkPosX}
                            onChange={e =>
                              updateHeroDeviceLayout({
                                heroArtworkPosX: Number(e.target.value),
                              })
                            }
                            className="w-full accent-sky-400 cursor-pointer"
                          />
                        </label>
                        <label className="block space-y-0.5">
                          <div className="flex items-center justify-between text-[9px] text-slate-300">
                            <span>Canvas Y (%)</span>
                            <span className="font-mono text-sky-300">{activeHeroLayout.artworkPosY}%</span>
                          </div>
                          <input
                            type="range"
                            min={-20}
                            max={120}
                            step={1}
                            value={activeHeroLayout.artworkPosY}
                            onChange={e =>
                              updateHeroDeviceLayout({
                                heroArtworkPosY: Number(e.target.value),
                              })
                            }
                            className="w-full accent-sky-400 cursor-pointer"
                          />
                        </label>
                        <p className="col-span-2 text-[9px] text-sky-300/90">
                          Tip: Drag image directly on Hero {device} canvas to place anywhere.
                        </p>
                      </div>
                    )}

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>Size / Scale</span>
                        <span className="font-mono text-amber-300">{activeHeroLayout.artworkScalePercent}%</span>
                      </div>
                      <input
                        type="range"
                        min={30}
                        max={160}
                        step={5}
                        value={activeHeroLayout.artworkScalePercent}
                        onChange={e =>
                          updateHeroDeviceLayout({
                            heroArtworkScalePercent: Number(e.target.value) || 100,
                          })
                        }
                        className="w-full accent-amber-400 cursor-pointer"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>Move Left / Right (X)</span>
                        <span className="font-mono text-sky-300">{activeHeroLayout.artworkOffsetX}px</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateHeroDeviceLayout({
                              heroArtworkOffsetX: Math.max(-1200, activeHeroLayout.artworkOffsetX - 10),
                            })
                          }
                          aria-label="Move hero image left"
                          className="h-5 w-5 rounded border border-slate-700 bg-slate-950 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                        >
                          −
                        </button>
                        <input
                          type="range"
                          min={-1200}
                          max={1200}
                          step={5}
                          value={activeHeroLayout.artworkOffsetX}
                          onChange={e =>
                            updateHeroDeviceLayout({
                              heroArtworkOffsetX: Number(e.target.value) || 0,
                            })
                          }
                          className="flex-1 accent-sky-400 cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateHeroDeviceLayout({
                              heroArtworkOffsetX: Math.min(1200, activeHeroLayout.artworkOffsetX + 10),
                            })
                          }
                          aria-label="Move hero image right"
                          className="h-5 w-5 rounded border border-slate-700 bg-slate-950 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                        >
                          +
                        </button>
                        <input
                          type="number"
                          min={-1200}
                          max={1200}
                          value={activeHeroLayout.artworkOffsetX}
                          onChange={e =>
                            updateHeroDeviceLayout({
                              heroArtworkOffsetX: Number(e.target.value) || 0,
                            })
                          }
                          className="w-14 rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[10px] font-mono text-white"
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>Move Up / Down (Y)</span>
                        <span className="font-mono text-sky-300">{activeHeroLayout.artworkOffsetY}px</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateHeroDeviceLayout({
                              heroArtworkOffsetY: Math.max(-1200, activeHeroLayout.artworkOffsetY - 10),
                            })
                          }
                          aria-label="Move hero image up"
                          className="h-5 w-5 rounded border border-slate-700 bg-slate-950 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                        >
                          −
                        </button>
                        <input
                          type="range"
                          min={-1200}
                          max={1200}
                          step={5}
                          value={activeHeroLayout.artworkOffsetY}
                          onChange={e =>
                            updateHeroDeviceLayout({
                              heroArtworkOffsetY: Number(e.target.value) || 0,
                            })
                          }
                          className="flex-1 accent-sky-400 cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateHeroDeviceLayout({
                              heroArtworkOffsetY: Math.min(1200, activeHeroLayout.artworkOffsetY + 10),
                            })
                          }
                          aria-label="Move hero image down"
                          className="h-5 w-5 rounded border border-slate-700 bg-slate-950 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                        >
                          +
                        </button>
                        <input
                          type="number"
                          min={-1200}
                          max={1200}
                          value={activeHeroLayout.artworkOffsetY}
                          onChange={e =>
                            updateHeroDeviceLayout({
                              heroArtworkOffsetY: Number(e.target.value) || 0,
                            })
                          }
                          className="w-14 rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[10px] font-mono text-white"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 pt-1">
                      <label className="block space-y-0.5">
                        <span className="text-[9px] text-slate-400">
                          Opacity ({activeHeroLayout.artworkOpacity}%)
                        </span>
                        <input
                          type="range"
                          min={10}
                          max={100}
                          step={5}
                          value={activeHeroLayout.artworkOpacity}
                          onChange={e =>
                            updateHeroDeviceLayout({
                              heroArtworkOpacity: Number(e.target.value) || 100,
                            })
                          }
                          className="w-full accent-amber-400 cursor-pointer"
                        />
                      </label>
                      <label className="block space-y-0.5">
                        <span className="text-[9px] text-slate-400">Z-Index (-20..100)</span>
                        <input
                          type="number"
                          min={-20}
                          max={100}
                          value={
                            activeHeroLayout.artworkZIndex ??
                            (activeHeroLayout.artworkLayer === 'behind-text'
                              ? 4
                              : activeHeroLayout.artworkLayer === 'in-front'
                                ? 25
                                : 10)
                          }
                          onChange={e =>
                            updateHeroDeviceLayout({
                              heroArtworkZIndex: Number(e.target.value) || 0,
                            })
                          }
                          className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] font-mono text-white"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-4 gap-1 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          const others = [
                            ...(themeState.heroArtworks || []).map(it => it.zIndex ?? 10),
                            ...sections
                              .filter(s => s.placement === 'hero-right')
                              .flatMap(s => s.widgets.map(w => w.zIndex ?? 10)),
                          ];
                          const minZ = others.length ? Math.min(...others) : 0;
                          updateHeroDeviceLayout({ heroArtworkZIndex: Math.max(-20, Math.min(0, minZ - 1)) });
                        }}
                        className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[9px] font-bold text-slate-300 hover:border-sky-400 cursor-pointer"
                      >
                        To Back
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const cur =
                            activeHeroLayout.artworkZIndex ??
                            (activeHeroLayout.artworkLayer === 'behind-text'
                              ? 4
                              : activeHeroLayout.artworkLayer === 'in-front'
                                ? 25
                                : 10);
                          updateHeroDeviceLayout({ heroArtworkZIndex: Math.max(-20, cur - 1) });
                        }}
                        className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[9px] font-bold text-slate-300 hover:border-sky-400 cursor-pointer"
                      >
                        Back -1
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const cur =
                            activeHeroLayout.artworkZIndex ??
                            (activeHeroLayout.artworkLayer === 'behind-text'
                              ? 4
                              : activeHeroLayout.artworkLayer === 'in-front'
                                ? 25
                                : 10);
                          updateHeroDeviceLayout({ heroArtworkZIndex: Math.min(100, cur + 1) });
                        }}
                        className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[9px] font-bold text-slate-300 hover:border-amber-400 cursor-pointer"
                      >
                        Fwd +1
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const others = [
                            ...(themeState.heroArtworks || []).map(it => it.zIndex ?? 10),
                            ...sections
                              .filter(s => s.placement === 'hero-right')
                              .flatMap(s => s.widgets.map(w => w.zIndex ?? 10)),
                          ];
                          const maxZ = others.length ? Math.max(...others) : 25;
                          updateHeroDeviceLayout({ heroArtworkZIndex: Math.min(100, Math.max(25, maxZ + 1)) });
                        }}
                        className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[9px] font-bold text-slate-300 hover:border-amber-400 cursor-pointer"
                      >
                        To Front
                      </button>
                    </div>
                  </div>

                  {/* Multi-Image Layers inside Hero Section */}
                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-pink-300">
                          Hero Multi-Image Layers ({(themeState.heroArtworks || []).length})
                        </p>
                        <p className="text-[9px] text-slate-400">
                          Add multiple animated images anywhere (behind or above text)
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const nextItem: HeroArtworkItem = {
                            id: makeId('hart'),
                            url: '/images/lamp.png',
                            alt: `${localized.festivalName || 'Festival'} Art`,
                            layer: 'stage',
                            posX: 50,
                            posY: 50,
                            widthPct: 60,
                            maxHeightPx: 240,
                            offsetX: 0,
                            offsetY: 0,
                            zIndex: 10,
                            opacity: 100,
                            dropShadow: true,
                            animation: {
                              preset: 'float-slow',
                              durationMs: 3600,
                              delayMs: 0,
                              iteration: 'infinite',
                            },
                          };
                          commitChange(prev => ({
                            ...prev,
                            heroArtworks: [...(prev.heroArtworks || []), nextItem],
                          }));
                        }}
                        className="inline-flex items-center gap-1 rounded bg-pink-600 hover:bg-pink-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                      >
                        <Plus className="h-3 w-3" /> Add Image
                      </button>
                    </div>

                    <label className="block">
                      <span className="text-[10px] text-slate-400 block mb-1">
                        Or Upload Multiple Images at Once
                      </span>
                      <input
                        type="file"
                        multiple
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        disabled={uploadingImage}
                        onChange={async e => {
                          const files = Array.from(e.target.files || []);
                          if (files.length === 0) return;
                          const uploaded: HeroArtworkItem[] = [];
                          for (const file of files.slice(0, 6)) {
                            const url = await uploadBrandingAsset(file, 'hero-multi');
                            if (url) {
                              uploaded.push({
                                id: makeId('hart'),
                                url,
                                alt: file.name.replace(/\.[^.]+$/, ''),
                                layer: 'stage',
                                posX: 50,
                                posY: 50,
                                widthPct: 60,
                                maxHeightPx: 240,
                                offsetX: 0,
                                offsetY: 0,
                                zIndex: 10,
                                opacity: 100,
                                dropShadow: true,
                                animation: {
                                  preset: 'float-slow',
                                  durationMs: 3600,
                                  delayMs: 0,
                                  iteration: 'infinite',
                                },
                              });
                            }
                          }
                          if (uploaded.length > 0) {
                            commitChange(prev => ({
                              ...prev,
                              heroArtworks: [...(prev.heroArtworks || []), ...uploaded],
                            }));
                            setAnimationEpoch(n => n + 1);
                          }
                          e.target.value = '';
                        }}
                        className="block w-full text-[10px] text-slate-300 file:mr-2 file:rounded file:border-0 file:bg-sky-500 file:px-2 file:py-0.5 file:text-[10px] file:font-bold file:text-slate-950 cursor-pointer"
                      />
                    </label>

                    {(themeState.heroArtworks || []).map((art, artIdx) => {
                      const updateHeroArt = (patch: Partial<HeroArtworkItem>) => {
                        commitChange(prev => ({
                          ...prev,
                          heroArtworks: (prev.heroArtworks || []).map(item =>
                            item.id === art.id ? { ...item, ...patch } : item
                          ),
                        }));
                      };
                      const removeHeroArt = () => {
                        commitChange(prev => ({
                          ...prev,
                          heroArtworks: (prev.heroArtworks || []).filter(item => item.id !== art.id),
                        }));
                      };
                      const moveHeroArt = (dir: -1 | 1) => {
                        commitChange(prev => {
                          const list = [...(prev.heroArtworks || [])];
                          const nextIdx = artIdx + dir;
                          if (nextIdx < 0 || nextIdx >= list.length) return prev;
                          [list[artIdx], list[nextIdx]] = [list[nextIdx], list[artIdx]];
                          return { ...prev, heroArtworks: list };
                        });
                      };
                      const artVisPatch = (vis: Partial<ResponsiveVisibilityFlags>) => updateHeroArt(vis);
                      const artResolved = resolveResponsivePosition(art, device);
                      const artLayer = artResolved.layer || 'stage';
                      const artWidthPct = artResolved.widthPct ?? art.widthPct ?? 85;
                      const artMaxH = artResolved.maxHeightPx ?? art.maxHeightPx ?? 320;
                      const artPosX = artResolved.posX ?? 50;
                      const artPosY = artResolved.posY ?? 50;
                      const artOffX = artResolved.offsetX ?? 0;
                      const artOffY = artResolved.offsetY ?? 0;
                      const artOp = artResolved.opacity ?? 100;
                      const artZ = artResolved.zIndex ?? (artLayer === 'behind-text' ? 4 : artLayer === 'in-front' ? 25 : 10);
                      const updateHeroArtLayout = (layoutPatch: Partial<HeroArtworkItem>) => {
                        commitChange(prev => ({
                          ...prev,
                          heroArtworks: (prev.heroArtworks || []).map(item =>
                            item.id === art.id ? patchItemForDevice(item, device, layoutPatch) : item
                          ),
                        }));
                      };
                      const hasArtDevOverride = device !== 'desktop' && Boolean(art.responsiveOverrides?.[device]);

                      return (
                        <div key={art.id} className="rounded-lg border border-slate-700 bg-slate-950/80 p-2 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold text-amber-300">
                              Hero Image #{artIdx + 1} · {device.toUpperCase()}
                            </span>
                            <div className="flex items-center gap-1">
                              {hasArtDevOverride && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    commitChange(prev => ({
                                      ...prev,
                                      heroArtworks: (prev.heroArtworks || []).map(it =>
                                        it.id === art.id ? clearItemDeviceOverride(it, device as 'tablet' | 'mobile') : it
                                      ),
                                    }))
                                  }
                                  className="text-[9px] text-rose-400 hover:underline mr-1 cursor-pointer"
                                >
                                  Reset {device}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => moveHeroArt(-1)}
                                disabled={artIdx === 0}
                                className="rounded p-0.5 text-slate-300 hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                                title="Move Up"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveHeroArt(1)}
                                disabled={artIdx === (themeState.heroArtworks || []).length - 1}
                                className="rounded p-0.5 text-slate-300 hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                                title="Move Down"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={removeHeroArt}
                                className="rounded p-0.5 text-rose-400 hover:bg-slate-800 cursor-pointer"
                                title="Remove Image"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>

                          <DeviceVisibilityControl
                            value={art}
                            activeDevice={device}
                            onChange={artVisPatch}
                          />

                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/svg+xml"
                            disabled={uploadingImage}
                            onChange={async e => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const url = await uploadBrandingAsset(file, `hero-art-${artIdx + 1}`);
                              if (url) updateHeroArt({ url });
                            }}
                            className="block w-full text-[10px] text-slate-300 file:mr-2 file:rounded file:border-0 file:bg-pink-600 file:px-2 file:py-0.5 file:text-[10px] file:font-semibold file:text-white cursor-pointer"
                          />
                          <input
                            type="text"
                            value={art.url || ''}
                            onChange={e => updateHeroArt({ url: e.target.value })}
                            placeholder="Image URL..."
                            className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-white"
                          />

                          {/* Layer Selection */}
                          <div className="grid grid-cols-3 gap-1">
                            {(
                              [
                                ['behind-text', 'Behind Text'],
                                ['stage', 'Right Stage'],
                                ['in-front', 'In Front'],
                              ] as const
                            ).map(([lv, lbl]) => (
                              <button
                                key={lv}
                                type="button"
                                onClick={() =>
                                  updateHeroArtLayout({
                                    layer: lv,
                                    posX: artPosX,
                                    posY: artPosY,
                                    zIndex: lv === 'behind-text' ? 4 : lv === 'in-front' ? 25 : 10,
                                  })
                                }
                                className={`rounded border px-1 py-0.5 text-[9px] font-bold cursor-pointer ${
                                  artLayer === lv
                                    ? 'border-pink-400 bg-pink-500/20 text-pink-200'
                                    : 'border-slate-700 bg-slate-900 text-slate-300'
                                }`}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>

                          {artLayer === 'stage' && (
                            <button
                              type="button"
                              onClick={() =>
                                updateHeroArtLayout({
                                  layer: 'in-front',
                                  posX: 78,
                                  posY: 75,
                                  offsetX: 0,
                                  offsetY: 0,
                                  zIndex: 25,
                                })
                              }
                              className="w-full rounded border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-2 py-1 text-[9px] font-bold text-emerald-200 cursor-pointer"
                            >
                              Float Without Extra Space ({device.toUpperCase()})
                            </button>
                          )}

                          {(artLayer === 'behind-text' || artLayer === 'in-front') && (
                            <div className="grid grid-cols-2 gap-1.5 rounded border border-pink-500/30 bg-pink-950/20 p-1.5">
                              <label className="block space-y-0.5">
                                <span className="text-[9px] text-slate-300">Canvas X ({artPosX}%)</span>
                                <input
                                  type="range"
                                  min={-20}
                                  max={120}
                                  step={1}
                                  value={artPosX}
                                  onChange={e => updateHeroArtLayout({ posX: Number(e.target.value) })}
                                  className="w-full accent-pink-400 cursor-pointer"
                                />
                              </label>
                              <label className="block space-y-0.5">
                                <span className="text-[9px] text-slate-300">Canvas Y ({artPosY}%)</span>
                                <input
                                  type="range"
                                  min={-20}
                                  max={120}
                                  step={1}
                                  value={artPosY}
                                  onChange={e => updateHeroArtLayout({ posY: Number(e.target.value) })}
                                  className="w-full accent-pink-400 cursor-pointer"
                                />
                              </label>
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-1.5">
                            <label className="block space-y-0.5">
                              <span className="text-[9px] text-slate-400">Width ({artWidthPct}%)</span>
                              <input
                                type="range"
                                min={10}
                                max={140}
                                step={5}
                                value={artWidthPct}
                                onChange={e => updateHeroArtLayout({ widthPct: Number(e.target.value) || 85 })}
                                className="w-full accent-pink-500 cursor-pointer"
                              />
                            </label>
                            <label className="block space-y-0.5">
                              <span className="text-[9px] text-slate-400">Max H ({artMaxH}px)</span>
                              <input
                                type="range"
                                min={40}
                                max={900}
                                step={10}
                                value={artMaxH}
                                onChange={e => updateHeroArtLayout({ maxHeightPx: Number(e.target.value) || 320 })}
                                className="w-full accent-pink-500 cursor-pointer"
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <div className="space-y-0.5">
                              <div className="flex items-center justify-between text-[9px] text-slate-400">
                                <span>Offset X</span>
                                <span className="font-mono text-sky-300">{artOffX}px</span>
                              </div>
                              <div className="flex items-center gap-1">
                                <input
                                  type="range"
                                  min={-1200}
                                  max={1200}
                                  step={5}
                                  value={artOffX}
                                  onChange={e => updateHeroArtLayout({ offsetX: Number(e.target.value) || 0 })}
                                  className="w-full accent-sky-400 cursor-pointer"
                                />
                                <input
                                  type="number"
                                  min={-1200}
                                  max={1200}
                                  value={artOffX}
                                  onChange={e => updateHeroArtLayout({ offsetX: Number(e.target.value) || 0 })}
                                  className="w-12 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[9px] font-mono text-white"
                                />
                              </div>
                            </div>
                            <div className="space-y-0.5">
                              <div className="flex items-center justify-between text-[9px] text-slate-400">
                                <span>Offset Y</span>
                                <span className="font-mono text-sky-300">{artOffY}px</span>
                              </div>
                              <div className="flex items-center gap-1">
                                <input
                                  type="range"
                                  min={-1200}
                                  max={1200}
                                  step={5}
                                  value={artOffY}
                                  onChange={e => updateHeroArtLayout({ offsetY: Number(e.target.value) || 0 })}
                                  className="w-full accent-sky-400 cursor-pointer"
                                />
                                <input
                                  type="number"
                                  min={-1200}
                                  max={1200}
                                  value={artOffY}
                                  onChange={e => updateHeroArtLayout({ offsetY: Number(e.target.value) || 0 })}
                                  className="w-12 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[9px] font-mono text-white"
                                />
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <label className="block space-y-0.5">
                              <span className="text-[9px] text-slate-400">Opacity ({artOp}%)</span>
                              <input
                                type="range"
                                min={10}
                                max={100}
                                step={5}
                                value={artOp}
                                onChange={e => updateHeroArtLayout({ opacity: Number(e.target.value) || 100 })}
                                className="w-full accent-amber-400 cursor-pointer"
                              />
                            </label>
                            <label className="block space-y-0.5">
                              <span className="text-[9px] text-slate-400">Z-Index (-20..100)</span>
                              <input
                                type="number"
                                min={-20}
                                max={100}
                                value={artZ}
                                onChange={e => updateHeroArtLayout({ zIndex: Number(e.target.value) || 0 })}
                                className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[9px] font-mono text-white"
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-4 gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const otherZs = [
                                  activeHeroLayout.artworkZIndex ?? 10,
                                  ...(themeState.heroArtworks || [])
                                    .filter(it => it.id !== art.id)
                                    .map(it => resolveResponsivePosition(it, device).zIndex ?? 10),
                                ];
                                const minZ = otherZs.length ? Math.min(...otherZs) : 0;
                                updateHeroArtLayout({ zIndex: Math.max(-20, Math.min(0, minZ - 1)) });
                              }}
                              className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[9px] font-bold text-slate-300 hover:border-sky-400 cursor-pointer"
                            >
                              To Back
                            </button>
                            <button
                              type="button"
                              onClick={() => updateHeroArtLayout({ zIndex: Math.max(-20, artZ - 1) })}
                              className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[9px] font-bold text-slate-300 hover:border-sky-400 cursor-pointer"
                            >
                              Back -1
                            </button>
                            <button
                              type="button"
                              onClick={() => updateHeroArtLayout({ zIndex: Math.min(100, artZ + 1) })}
                              className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[9px] font-bold text-slate-300 hover:border-pink-400 cursor-pointer"
                            >
                              Fwd +1
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const otherZs = [
                                  activeHeroLayout.artworkZIndex ?? 10,
                                  ...(themeState.heroArtworks || [])
                                    .filter(it => it.id !== art.id)
                                    .map(it => resolveResponsivePosition(it, device).zIndex ?? 10),
                                ];
                                const maxZ = otherZs.length ? Math.max(...otherZs) : 25;
                                updateHeroArtLayout({ zIndex: Math.min(100, Math.max(25, maxZ + 1)) });
                              }}
                              className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[9px] font-bold text-slate-300 hover:border-pink-400 cursor-pointer"
                            >
                              To Front
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <label className="block space-y-0.5">
                              <span className="text-[9px] text-slate-400">Animation</span>
                              <select
                                value={art.animation?.preset || 'float-slow'}
                                onChange={e => {
                                  const preset = e.target.value as WidgetAnimationPreset;
                                  const opt = ANIMATION_PRESET_OPTIONS.find(o => o.id === preset);
                                  updateHeroArt({
                                    animation: {
                                      preset,
                                      durationMs: art.animation?.durationMs || 3600,
                                      delayMs: art.animation?.delayMs || 0,
                                      iteration: opt?.defaultIteration || 'infinite',
                                    },
                                  });
                                  setAnimationEpoch(n => n + 1);
                                }}
                                className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[10px] text-white"
                              >
                                {ANIMATION_PRESET_OPTIONS.map(opt => (
                                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                                ))}
                              </select>
                            </label>
                            <label className="block space-y-0.5">
                              <span className="text-[9px] text-slate-400">Duration (ms)</span>
                              <input
                                type="number"
                                min={200}
                                max={8000}
                                step={200}
                                value={art.animation?.durationMs || 3600}
                                onChange={e =>
                                  updateHeroArt({
                                    animation: {
                                      preset: art.animation?.preset || 'float-slow',
                                      durationMs: Number(e.target.value) || 3600,
                                      delayMs: art.animation?.delayMs || 0,
                                      iteration: art.animation?.iteration || 'infinite',
                                    },
                                  })
                                }
                                className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[10px] text-white"
                              />
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 1D. Scroll Ribbon */}
                <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <label className="flex items-center justify-between text-xs font-semibold text-slate-200 cursor-pointer">
                    <span>Animated Scrolling Ribbon (3 Strips)</span>
                    <input
                      type="checkbox"
                      checked={Boolean(themeState.heroRibbonEnabled)}
                      onChange={e => commitChange(prev => ({ ...prev, heroRibbonEnabled: e.target.checked }))}
                      className="h-4 w-4 accent-amber-400"
                    />
                  </label>
                  {themeState.heroRibbonEnabled && (
                    <div className="space-y-2.5">
                      <label className="block space-y-1">
                        <span className="text-[10px] text-slate-400">Fallback Text (used when a strip has no PNG)</span>
                        <input
                          type="text"
                          maxLength={120}
                          value={themeState.heroRibbonText || ''}
                          onChange={e => commitChange(prev => ({ ...prev, heroRibbonText: e.target.value }))}
                          placeholder="Ribbon text (e.g. INSPIRAATH 25 · SUFFA CAMPUS)"
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                        />
                      </label>

                      <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 space-y-1.5">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-bold text-slate-200">Overall Ribbon Zoom / Scale</span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-amber-300">
                              {themeState.heroRibbonScalePercent ?? 100}%
                            </span>
                            {(themeState.heroRibbonScalePercent ?? 100) !== 100 && (
                              <button
                                type="button"
                                onClick={() => commitChange(prev => ({ ...prev, heroRibbonScalePercent: 100 }))}
                                className="text-[10px] text-slate-400 hover:underline cursor-pointer"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              commitChange(prev => ({
                                ...prev,
                                heroRibbonScalePercent: Math.max(50, (prev.heroRibbonScalePercent ?? 100) - 10),
                              }))
                            }
                            aria-label="Zoom out all ribbons"
                            className="h-6 w-6 rounded border border-slate-700 bg-slate-950 text-xs font-bold text-slate-200 hover:border-amber-400 cursor-pointer"
                          >
                            −
                          </button>
                          <input
                            type="range"
                            min={50}
                            max={220}
                            step={5}
                            value={themeState.heroRibbonScalePercent ?? 100}
                            onChange={e =>
                              commitChange(prev => ({
                                ...prev,
                                heroRibbonScalePercent: Number(e.target.value) || 100,
                              }))
                            }
                            className="flex-1 accent-amber-400 cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              commitChange(prev => ({
                                ...prev,
                                heroRibbonScalePercent: Math.min(220, (prev.heroRibbonScalePercent ?? 100) + 10),
                              }))
                            }
                            aria-label="Zoom in all ribbons"
                            className="h-6 w-6 rounded border border-slate-700 bg-slate-950 text-xs font-bold text-slate-200 hover:border-amber-400 cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 space-y-2">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-bold text-slate-200">Overall Ribbon Position (X / Y)</span>
                          {((themeState.heroRibbonOffsetX ?? 0) !== 0 || (themeState.heroRibbonOffsetY ?? 0) !== 0) && (
                            <button
                              type="button"
                              onClick={() =>
                                commitChange(prev => ({ ...prev, heroRibbonOffsetX: 0, heroRibbonOffsetY: 0 }))
                              }
                              className="text-[10px] text-slate-400 hover:underline cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] text-slate-400">
                            <span>Horizontal (Left / Right)</span>
                            <span className="font-mono text-sky-300">{themeState.heroRibbonOffsetX ?? 0}px</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                commitChange(prev => ({
                                  ...prev,
                                  heroRibbonOffsetX: Math.max(-200, (prev.heroRibbonOffsetX ?? 0) - 10),
                                }))
                              }
                              aria-label="Move ribbons left"
                              className="h-5 w-5 rounded border border-slate-700 bg-slate-950 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                            >
                              −
                            </button>
                            <input
                              type="range"
                              min={-200}
                              max={200}
                              step={5}
                              value={themeState.heroRibbonOffsetX ?? 0}
                              onChange={e =>
                                commitChange(prev => ({
                                  ...prev,
                                  heroRibbonOffsetX: Number(e.target.value) || 0,
                                }))
                              }
                              className="flex-1 accent-sky-400 cursor-pointer"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                commitChange(prev => ({
                                  ...prev,
                                  heroRibbonOffsetX: Math.min(200, (prev.heroRibbonOffsetX ?? 0) + 10),
                                }))
                              }
                              aria-label="Move ribbons right"
                              className="h-5 w-5 rounded border border-slate-700 bg-slate-950 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] text-slate-400">
                            <span>Vertical (Up / Down)</span>
                            <span className="font-mono text-sky-300">{themeState.heroRibbonOffsetY ?? 0}px</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                commitChange(prev => ({
                                  ...prev,
                                  heroRibbonOffsetY: Math.max(-200, (prev.heroRibbonOffsetY ?? 0) - 10),
                                }))
                              }
                              aria-label="Move ribbons up"
                              className="h-5 w-5 rounded border border-slate-700 bg-slate-950 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                            >
                              −
                            </button>
                            <input
                              type="range"
                              min={-200}
                              max={200}
                              step={5}
                              value={themeState.heroRibbonOffsetY ?? 0}
                              onChange={e =>
                                commitChange(prev => ({
                                  ...prev,
                                  heroRibbonOffsetY: Number(e.target.value) || 0,
                                }))
                              }
                              className="flex-1 accent-sky-400 cursor-pointer"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                commitChange(prev => ({
                                  ...prev,
                                  heroRibbonOffsetY: Math.min(200, (prev.heroRibbonOffsetY ?? 0) + 10),
                                }))
                              }
                              aria-label="Move ribbons down"
                              className="h-5 w-5 rounded border border-slate-700 bg-slate-950 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
                          Per-Ribbon Color &amp; Looping PNG
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            commitChange(prev => ({
                              ...prev,
                              heroRibbonTracks: [
                                { backgroundColor: '#BA200F', imageUrl: '/images/brand-ribbon-gold.png' },
                                { backgroundColor: '#2A0C0C', imageUrl: '/images/brand-ribbon-gold.png' },
                                { backgroundColor: '#FDBF0F', imageUrl: '/images/brand-ribbon-yellow.png' },
                              ],
                            }))
                          }
                          className="text-[10px] text-amber-300 hover:underline cursor-pointer"
                        >
                          Use Classic PNGs
                        </button>
                      </div>

                      {(
                        [
                          { idx: 0 as const, title: 'Ribbon 1 (Bottom)', defaultBg: '#BA1912', defaultFg: '#FFF8EE', defaultDeg: 1.5 },
                          { idx: 1 as const, title: 'Ribbon 2 (Middle)', defaultBg: '#2A0C0C', defaultFg: '#FDBF0F', defaultDeg: 0.4 },
                          { idx: 2 as const, title: 'Ribbon 3 (Top)', defaultBg: '#FDBF0F', defaultFg: '#1B090B', defaultDeg: -1.9 },
                        ] as const
                      ).map(strip => {
                        const track = themeState.heroRibbonTracks?.[strip.idx] || {};
                        const isTrackEnabled = track.enabled !== false;
                        return (
                          <div
                            key={strip.idx}
                            className={`space-y-1.5 rounded-lg border border-slate-800 bg-slate-900/70 p-2 transition ${
                              isTrackEnabled ? '' : 'opacity-65'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={isTrackEnabled}
                                  onChange={e =>
                                    updateRibbonTrack(strip.idx, { enabled: e.target.checked })
                                  }
                                  className="h-3.5 w-3.5 accent-amber-400 cursor-pointer"
                                />
                                <span className="text-[10px] font-bold text-slate-200">{strip.title}</span>
                              </label>
                              <div className="flex items-center gap-2">
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                    isTrackEnabled
                                      ? 'bg-emerald-500/15 text-emerald-300'
                                      : 'bg-slate-800 text-slate-400'
                                  }`}
                                >
                                  {isTrackEnabled ? 'ON' : 'OFF'}
                                </span>
                                {isTrackEnabled && track.imageUrl && (
                                  <button
                                    type="button"
                                    onClick={() => updateRibbonTrack(strip.idx, { imageUrl: '' })}
                                    className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                                  >
                                    Clear PNG
                                  </button>
                                )}
                                {isTrackEnabled && (track.backgroundColor || track.textColor) && (
                                  <button
                                    type="button"
                                    onClick={() => updateRibbonTrack(strip.idx, { backgroundColor: '', textColor: '' })}
                                    className="text-[10px] text-slate-400 hover:underline cursor-pointer"
                                  >
                                    Reset Colors
                                  </button>
                                )}
                              </div>
                            </div>

                            {isTrackEnabled && (
                              <>
                            <div className="grid grid-cols-2 gap-1.5">
                              <label className="flex items-center justify-between gap-1.5 rounded border border-slate-700 bg-slate-950/70 px-1.5 py-1 text-[10px] text-slate-300">
                                <span>Ribbon Color</span>
                                <input
                                  type="color"
                                  value={
                                    isValidHexColor(track.backgroundColor)
                                      ? track.backgroundColor!
                                      : strip.defaultBg
                                  }
                                  onChange={e => updateRibbonTrack(strip.idx, { backgroundColor: e.target.value })}
                                  className="h-5 w-7 rounded border border-slate-700 bg-transparent cursor-pointer"
                                />
                              </label>
                              <label className="flex items-center justify-between gap-1.5 rounded border border-slate-700 bg-slate-950/70 px-1.5 py-1 text-[10px] text-slate-300">
                                <span>Text Color</span>
                                <input
                                  type="color"
                                  value={
                                    isValidHexColor(track.textColor)
                                      ? track.textColor!
                                      : strip.defaultFg
                                  }
                                  onChange={e => updateRibbonTrack(strip.idx, { textColor: e.target.value })}
                                  className="h-5 w-7 rounded border border-slate-700 bg-transparent cursor-pointer"
                                />
                              </label>
                            </div>

                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/svg+xml"
                              disabled={uploadingImage}
                              onChange={async e => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const url = await uploadBrandingAsset(file, `ribbon-${strip.idx + 1}`);
                                if (url) updateRibbonTrack(strip.idx, { imageUrl: url });
                              }}
                              className="block w-full text-[10px] text-slate-300 file:mr-2 file:rounded file:border-0 file:bg-pink-600 file:px-2 file:py-0.5 file:text-[10px] file:font-semibold file:text-white cursor-pointer"
                            />
                            <input
                              type="text"
                              value={track.imageUrl || ''}
                              onChange={e => updateRibbonTrack(strip.idx, { imageUrl: e.target.value })}
                              placeholder="Or PNG URL (loops across this strip)"
                              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[10px] text-white"
                            />
                            <div className="rounded border border-slate-800 bg-slate-950/70 px-2 py-1.5 space-y-1">
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="text-slate-300">Strip Zoom / Scale</span>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-sky-300">
                                    {track.scalePercent ?? 100}%
                                  </span>
                                  {(track.scalePercent ?? 100) !== 100 && (
                                    <button
                                      type="button"
                                      onClick={() => updateRibbonTrack(strip.idx, { scalePercent: 100 })}
                                      className="text-[10px] text-slate-400 hover:underline cursor-pointer"
                                    >
                                      Reset
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateRibbonTrack(strip.idx, {
                                      scalePercent: Math.max(50, (track.scalePercent ?? 100) - 10),
                                    })
                                  }
                                  aria-label={`Zoom out ${strip.title}`}
                                  className="h-5 w-5 rounded border border-slate-700 bg-slate-900 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                                >
                                  −
                                </button>
                                <input
                                  type="range"
                                  min={50}
                                  max={220}
                                  step={5}
                                  value={track.scalePercent ?? 100}
                                  onChange={e =>
                                    updateRibbonTrack(strip.idx, {
                                      scalePercent: Number(e.target.value) || 100,
                                    })
                                  }
                                  className="flex-1 accent-sky-400 cursor-pointer"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateRibbonTrack(strip.idx, {
                                      scalePercent: Math.min(220, (track.scalePercent ?? 100) + 10),
                                    })
                                  }
                                  aria-label={`Zoom in ${strip.title}`}
                                  className="h-5 w-5 rounded border border-slate-700 bg-slate-900 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                                >
                                  +
                                </button>
                              </div>
                            </div>

                            {(() => {
                              const activeDeg = track.rotationDeg ?? strip.defaultDeg;
                              const isCustomDeg = track.rotationDeg !== undefined && track.rotationDeg !== strip.defaultDeg;
                              return (
                                <div className="rounded border border-slate-800 bg-slate-950/70 px-2 py-1.5 space-y-1">
                                  <div className="flex items-center justify-between text-[10px]">
                                    <span className="text-slate-300">Strip Tilt / Angle</span>
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono font-bold text-amber-300">
                                        {activeDeg > 0 ? `+${activeDeg}` : activeDeg}°
                                      </span>
                                      {isCustomDeg && (
                                        <button
                                          type="button"
                                          onClick={() => updateRibbonTrack(strip.idx, { rotationDeg: strip.defaultDeg })}
                                          className="text-[10px] text-slate-400 hover:underline cursor-pointer"
                                        >
                                          Reset
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateRibbonTrack(strip.idx, {
                                          rotationDeg: Math.round(Math.max(-15, activeDeg - 0.5) * 10) / 10,
                                        })
                                      }
                                      aria-label={`Tilt ${strip.title} counter-clockwise`}
                                      className="h-5 w-5 rounded border border-slate-700 bg-slate-900 text-[11px] font-bold text-slate-200 hover:border-amber-400 cursor-pointer"
                                    >
                                      −
                                    </button>
                                    <input
                                      type="range"
                                      min={-15}
                                      max={15}
                                      step={0.5}
                                      value={activeDeg}
                                      onChange={e =>
                                        updateRibbonTrack(strip.idx, {
                                          rotationDeg: Number(e.target.value),
                                        })
                                      }
                                      className="flex-1 accent-amber-400 cursor-pointer"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateRibbonTrack(strip.idx, {
                                          rotationDeg: Math.round(Math.min(15, activeDeg + 0.5) * 10) / 10,
                                        })
                                      }
                                      aria-label={`Tilt ${strip.title} clockwise`}
                                      className="h-5 w-5 rounded border border-slate-700 bg-slate-900 text-[11px] font-bold text-slate-200 hover:border-amber-400 cursor-pointer"
                                    >
                                      +
                                    </button>
                                  </div>
                                </div>
                              );
                            })()}

                            {/* Per-Ribbon Horizontal & Vertical Position */}
                            <div className="rounded border border-slate-800 bg-slate-950/70 px-2 py-1.5 space-y-1.5">
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="text-slate-300">Strip Position (Left/Right &amp; Up/Down)</span>
                                {((track.offsetX ?? 0) !== 0 || (track.offsetY ?? 0) !== 0) && (
                                  <button
                                    type="button"
                                    onClick={() => updateRibbonTrack(strip.idx, { offsetX: 0, offsetY: 0 })}
                                    className="text-[10px] text-slate-400 hover:underline cursor-pointer"
                                  >
                                    Reset
                                  </button>
                                )}
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[9px] text-slate-400">
                                  <span>Sideways (X)</span>
                                  <span className="font-mono text-sky-300">{track.offsetX ?? 0}px</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateRibbonTrack(strip.idx, {
                                        offsetX: Math.max(-200, (track.offsetX ?? 0) - 10),
                                      })
                                    }
                                    aria-label={`Move ${strip.title} left`}
                                    className="h-5 w-5 rounded border border-slate-700 bg-slate-900 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                                  >
                                    −
                                  </button>
                                  <input
                                    type="range"
                                    min={-200}
                                    max={200}
                                    step={5}
                                    value={track.offsetX ?? 0}
                                    onChange={e =>
                                      updateRibbonTrack(strip.idx, { offsetX: Number(e.target.value) || 0 })
                                    }
                                    className="flex-1 accent-sky-400 cursor-pointer"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateRibbonTrack(strip.idx, {
                                        offsetX: Math.min(200, (track.offsetX ?? 0) + 10),
                                      })
                                    }
                                    aria-label={`Move ${strip.title} right`}
                                    className="h-5 w-5 rounded border border-slate-700 bg-slate-900 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[9px] text-slate-400">
                                  <span>Up / Down (Y)</span>
                                  <span className="font-mono text-sky-300">{track.offsetY ?? 0}px</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateRibbonTrack(strip.idx, {
                                        offsetY: Math.max(-200, (track.offsetY ?? 0) - 10),
                                      })
                                    }
                                    aria-label={`Move ${strip.title} up`}
                                    className="h-5 w-5 rounded border border-slate-700 bg-slate-900 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                                  >
                                    −
                                  </button>
                                  <input
                                    type="range"
                                    min={-200}
                                    max={200}
                                    step={5}
                                    value={track.offsetY ?? 0}
                                    onChange={e =>
                                      updateRibbonTrack(strip.idx, { offsetY: Number(e.target.value) || 0 })
                                    }
                                    className="flex-1 accent-sky-400 cursor-pointer"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateRibbonTrack(strip.idx, {
                                        offsetY: Math.min(200, (track.offsetY ?? 0) + 10),
                                      })
                                    }
                                    aria-label={`Move ${strip.title} down`}
                                    className="h-5 w-5 rounded border border-slate-700 bg-slate-900 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 1E. Hero Typography & Responsive (Desktop / Tablet / Mobile) */}
                <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                      Hero Fonts &amp; Responsive ({device.toUpperCase()})
                    </p>
                    <div className="flex rounded-md border border-slate-700 bg-slate-900 p-0.5 text-[10px]">
                      {(['desktop', 'tablet', 'mobile'] as const).map(d => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setDevice(d)}
                          className={`px-2 py-0.5 rounded capitalize cursor-pointer ${
                            device === d ? 'bg-pink-600 text-white font-bold' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>

                  <FestivalFontPicker
                    variant="dark"
                    testId="hero-title-font-picker"
                    label="Hero Title Font"
                    previewLabel=""
                    value={themeState.festivalNameFont || DEFAULT_FESTIVAL_NAME_FONT}
                    previewName={localized.festivalName || 'Festival'}
                    onChange={font => commitChange(prev => ({ ...prev, festivalNameFont: font }))}
                  />

                  <FestivalFontPicker
                    variant="dark"
                    testId="hero-body-font-picker"
                    label="Hero Body & UI Font"
                    previewLabel=""
                    value={themeState.bodyFont || 'Sora'}
                    previewName={localized.tagline || 'Official Portal'}
                    onChange={font => commitChange(prev => ({ ...prev, bodyFont: font, fontFamily: font }))}
                  />

                  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800/80">
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">
                        Title Size on {device} (px)
                      </span>
                      <input
                        type="number"
                        min={18}
                        max={96}
                        value={
                          themeState.responsive?.[device]?.heroTitleSizePx ??
                          (device === 'mobile' ? 30 : device === 'tablet' ? 42 : 56)
                        }
                        onChange={e =>
                          updateDeviceResponsive({ heroTitleSizePx: Number(e.target.value) || undefined })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">
                        Body Size on {device} (px)
                      </span>
                      <input
                        type="number"
                        min={12}
                        max={32}
                        value={
                          themeState.responsive?.[device]?.heroBodySizePx ??
                          (device === 'mobile' ? 14 : device === 'tablet' ? 15 : 16)
                        }
                        onChange={e =>
                          updateDeviceResponsive({ heroBodySizePx: Number(e.target.value) || undefined })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">{device} Alignment</span>
                      <select
                        value={themeState.responsive?.[device]?.heroTextAlign || (themeState.heroLayout === 'centered' ? 'center' : 'left')}
                        onChange={e =>
                          updateDeviceResponsive({
                            heroTextAlign: e.target.value as 'left' | 'center',
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">{device} Padding</span>
                      <select
                        value={themeState.responsive?.[device]?.heroPadding || 'normal'}
                        onChange={e =>
                          updateDeviceResponsive({
                            heroPadding: e.target.value as 'compact' | 'normal' | 'spacious',
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="compact">Compact</option>
                        <option value="normal">Normal</option>
                        <option value="spacious">Spacious</option>
                      </select>
                    </label>
                  </div>

                  {/* Per-Side Hero Padding (Top / Bottom / Left / Right in px) for Current Device */}
                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 space-y-1.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-bold text-slate-200">
                        Custom Padding by Side · {device.toUpperCase()} (px)
                      </span>
                      {(themeState.responsive?.[device]?.heroPadTopPx !== undefined ||
                        themeState.responsive?.[device]?.heroPadBottomPx !== undefined ||
                        themeState.responsive?.[device]?.heroPadLeftPx !== undefined ||
                        themeState.responsive?.[device]?.heroPadRightPx !== undefined) && (
                        <button
                          type="button"
                          onClick={() =>
                            updateDeviceResponsive({
                              heroPadTopPx: undefined,
                              heroPadBottomPx: undefined,
                              heroPadLeftPx: undefined,
                              heroPadRightPx: undefined,
                            })
                          }
                          className="text-[9px] text-rose-400 hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        [
                          ['heroPadTopPx', 'Top'],
                          ['heroPadBottomPx', 'Bottom'],
                          ['heroPadLeftPx', 'Left'],
                          ['heroPadRightPx', 'Right'],
                        ] as const
                      ).map(([field, label]) => (
                        <label key={field} className="block space-y-0.5">
                          <span className="text-[9px] text-slate-400 block text-center">{label}</span>
                          <input
                            type="number"
                            min={-240}
                            max={240}
                            placeholder="Auto"
                            value={themeState.responsive?.[device]?.[field] ?? ''}
                            onChange={e =>
                              updateDeviceResponsive({
                                [field]: e.target.value === '' ? undefined : Number(e.target.value),
                              })
                            }
                            className="w-full rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[10px] font-mono text-white text-center"
                          />
                        </label>
                      ))}
                    </div>
                    <p className="text-[9px] text-slate-400">
                      0+ adds padding · Negative (-1 to -240) reduces extra space.
                    </p>
                  </div>

                  <div className="flex flex-col gap-1.5 pt-1">
                    <label className="flex items-center justify-between text-[11px] text-slate-300 cursor-pointer">
                      <span>Hide Hero Right Image on {device}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(themeState.responsive?.[device]?.hideHeroArtwork)}
                        onChange={e => updateDeviceResponsive({ hideHeroArtwork: e.target.checked })}
                        className="h-3.5 w-3.5 accent-amber-400"
                      />
                    </label>
                    <label className="flex items-center justify-between text-[11px] text-slate-300 cursor-pointer">
                      <span>Hide Scroll Ribbon on {device}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(themeState.responsive?.[device]?.hideHeroRibbon)}
                        onChange={e => updateDeviceResponsive({ hideHeroRibbon: e.target.checked })}
                        className="h-3.5 w-3.5 accent-amber-400"
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'content' && (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                      Section 2 · Below-Hero Content
                    </p>
                    <button
                      type="button"
                      onClick={() => contentSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                      className="rounded bg-slate-800 hover:bg-slate-700 px-2 py-0.5 text-[10px] font-bold text-sky-300 cursor-pointer"
                    >
                      Focus Preview ↓
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    Main content showcase directly below the Hero section. Long text wraps cleanly inside the page on mobile, tablet &amp; desktop.
                  </p>
                  <label className="flex items-center justify-between text-xs font-semibold text-white cursor-pointer pt-1">
                    <span>Show Section 2 Content Band</span>
                    <input
                      type="checkbox"
                      checked={festival?.isLegacyRoot ? themeState.themeExposition?.enabled !== false : Boolean(themeState.themeExposition?.enabled)}
                      onChange={e =>
                        commitChange(prev => ({
                          ...prev,
                          themeExposition: {
                            ...(prev.themeExposition || {}),
                            enabled: e.target.checked,
                          },
                        }))
                      }
                      className="h-4 w-4 accent-amber-400"
                    />
                  </label>
                </div>

                <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-400">Small Eyebrow Badge</span>
                    <input
                      type="text"
                      maxLength={80}
                      value={themeState.themeExposition?.eyebrow || ''}
                      onChange={e =>
                        commitChange(prev => ({
                          ...prev,
                          themeExposition: { ...(prev.themeExposition || {}), eyebrow: e.target.value },
                        }))
                      }
                      placeholder="The Idea Behind the Theme"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-400">Section Heading</span>
                    <input
                      type="text"
                      maxLength={140}
                      value={themeState.themeExposition?.heading || ''}
                      onChange={e =>
                        commitChange(prev => ({
                          ...prev,
                          themeExposition: { ...(prev.themeExposition || {}), heading: e.target.value },
                        }))
                      }
                      placeholder="e.g. Proactive Paradigms"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-400">Main Content Body</span>
                    <textarea
                      rows={5}
                      maxLength={1200}
                      value={themeState.themeExposition?.body || ''}
                      onChange={e =>
                        commitChange(prev => ({
                          ...prev,
                          themeExposition: { ...(prev.themeExposition || {}), body: e.target.value },
                        }))
                      }
                      placeholder="Write the main story, theme philosophy, or festival welcome content..."
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white leading-relaxed"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] text-slate-400 space-y-1">
                      <span>Container Width</span>
                      <select
                        value={themeState.themeExposition?.containerWidth || 'medium'}
                        onChange={e =>
                          commitChange(prev => ({
                            ...prev,
                            themeExposition: {
                              ...(prev.themeExposition || {}),
                              containerWidth: e.target.value as 'narrow' | 'medium' | 'wide',
                            },
                          }))
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="narrow">Narrow (672px)</option>
                        <option value="medium">Medium (896px)</option>
                        <option value="wide">Wide (1152px)</option>
                      </select>
                    </label>
                    <label className="text-[11px] text-slate-400 space-y-1">
                      <span>Text Alignment</span>
                      <select
                        value={themeState.themeExposition?.textAlign || 'center'}
                        onChange={e =>
                          commitChange(prev => ({
                            ...prev,
                            themeExposition: {
                              ...(prev.themeExposition || {}),
                              textAlign: e.target.value as 'left' | 'center' | 'right',
                            },
                          }))
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                        <option value="right">Right</option>
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] text-slate-400 space-y-1">
                      <span>Background Color</span>
                      <input
                        type="color"
                        value={
                          isValidHexColor(themeState.themeExposition?.backgroundColor)
                            ? themeState.themeExposition!.backgroundColor!
                            : '#FDBF0F'
                        }
                        onChange={e =>
                          commitChange(prev => ({
                            ...prev,
                            themeExposition: { ...(prev.themeExposition || {}), backgroundColor: e.target.value },
                          }))
                        }
                        className="h-8 w-full rounded border border-slate-700 bg-slate-900 cursor-pointer"
                      />
                    </label>
                    <label className="text-[11px] text-slate-400 space-y-1">
                      <span>Text Color</span>
                      <input
                        type="color"
                        value={
                          isValidHexColor(themeState.themeExposition?.textColor)
                            ? themeState.themeExposition!.textColor!
                            : '#1A080B'
                        }
                        onChange={e =>
                          commitChange(prev => ({
                            ...prev,
                            themeExposition: { ...(prev.themeExposition || {}), textColor: e.target.value },
                          }))
                        }
                        className="h-8 w-full rounded border border-slate-700 bg-slate-900 cursor-pointer"
                      />
                    </label>
                  </div>
                </div>

                {/* Section 2 Typography & Per-Device Responsive Tuning */}
                <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                      Section 2 Fonts &amp; Responsive ({device.toUpperCase()})
                    </p>
                    <div className="flex rounded-md border border-slate-700 bg-slate-900 p-0.5 text-[10px]">
                      {(['desktop', 'tablet', 'mobile'] as const).map(d => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setDevice(d)}
                          className={`px-2 py-0.5 rounded capitalize cursor-pointer ${
                            device === d ? 'bg-pink-600 text-white font-bold' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-slate-400">Section 2 Headings Font</span>
                      {themeState.themeExposition?.headingFont && (
                        <button
                          type="button"
                          onClick={() =>
                            commitChange(prev => ({
                              ...prev,
                              themeExposition: { ...(prev.themeExposition || {}), headingFont: '' },
                            }))
                          }
                          className="text-[10px] text-amber-300 hover:underline cursor-pointer"
                        >
                          Use Global
                        </button>
                      )}
                    </div>
                    <FestivalFontPicker
                      variant="dark"
                      testId="section2-heading-font-picker"
                      label=""
                      previewLabel=""
                      value={themeState.themeExposition?.headingFont || themeState.headingFont || DEFAULT_FESTIVAL_NAME_FONT}
                      previewName={themeState.themeExposition?.heading || 'Heading'}
                      onChange={font =>
                        commitChange(prev => ({
                          ...prev,
                          themeExposition: { ...(prev.themeExposition || {}), headingFont: font },
                        }))
                      }
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-slate-400">Section 2 Body Font</span>
                      {themeState.themeExposition?.bodyFont && (
                        <button
                          type="button"
                          onClick={() =>
                            commitChange(prev => ({
                              ...prev,
                              themeExposition: { ...(prev.themeExposition || {}), bodyFont: '' },
                            }))
                          }
                          className="text-[10px] text-amber-300 hover:underline cursor-pointer"
                        >
                          Use Global
                        </button>
                      )}
                    </div>
                    <FestivalFontPicker
                      variant="dark"
                      testId="section2-body-font-picker"
                      label=""
                      previewLabel=""
                      value={themeState.themeExposition?.bodyFont || themeState.bodyFont || 'Sora'}
                      previewName={themeState.themeExposition?.body || 'Body content'}
                      onChange={font =>
                        commitChange(prev => ({
                          ...prev,
                          themeExposition: { ...(prev.themeExposition || {}), bodyFont: font },
                        }))
                      }
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-slate-800/80">
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">Head ({device})</span>
                      <input
                        type="number"
                        min={16}
                        max={72}
                        value={
                          themeState.responsive?.[device]?.section2HeadingSizePx ??
                          (device === 'mobile' ? 22 : device === 'tablet' ? 28 : 34)
                        }
                        onChange={e =>
                          updateDeviceResponsive({ section2HeadingSizePx: Number(e.target.value) || undefined })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[11px] text-white"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">Body ({device})</span>
                      <input
                        type="number"
                        min={12}
                        max={32}
                        value={
                          themeState.responsive?.[device]?.section2BodySizePx ??
                          (device === 'mobile' ? 15 : device === 'tablet' ? 16 : 17)
                        }
                        onChange={e =>
                          updateDeviceResponsive({ section2BodySizePx: Number(e.target.value) || undefined })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[11px] text-white"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-400">Align ({device})</span>
                      <select
                        value={
                          themeState.responsive?.[device]?.section2TextAlign ||
                          themeState.themeExposition?.textAlign ||
                          'center'
                        }
                        onChange={e =>
                          updateDeviceResponsive({
                            section2TextAlign: e.target.value as 'left' | 'center' | 'right',
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[11px] text-white"
                      >
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                        <option value="right">Right</option>
                      </select>
                    </label>
                  </div>
                </div>

                {/* Section 2 Extra Text Containers */}
                <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                      Section 2 Text Containers ({(themeState.themeExposition?.blocks || []).length})
                    </p>
                    <button
                      type="button"
                      onClick={addSection2TextContainer}
                      className="inline-flex items-center gap-1 rounded bg-emerald-500 hover:bg-emerald-400 px-2 py-1 text-[10px] font-extrabold text-slate-950 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      Add Text Container
                    </button>
                  </div>

                  {(themeState.themeExposition?.blocks || []).length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      Add separate wrapped text cards/containers inside Section 2 so multiple notes never overflow the page.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {(themeState.themeExposition?.blocks || []).map((blk, idx) => {
                        const blkResolved = resolveResponsivePosition(blk, device);
                        const blkAlign = blkResolved.align || blk.align || 'center';
                        const blkOffX = blkResolved.offsetX ?? 0;
                        const blkOffY = blkResolved.offsetY ?? 0;
                        const blkZ = blkResolved.zIndex ?? 10;
                        const updateBlkLayout = (patch: Parameters<typeof patchItemForDevice>[2]) =>
                          commitChange(prev => ({
                            ...prev,
                            themeExposition: {
                              ...(prev.themeExposition || {}),
                              blocks: (prev.themeExposition?.blocks || []).map(b =>
                                b.id === blk.id ? patchItemForDevice(b, device, patch) : b
                              ),
                            },
                          }));

                        return (
                        <div
                          key={blk.id}
                          className="space-y-2 rounded-lg border border-slate-700 bg-slate-900/80 p-2.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-slate-200">
                              Text Container #{idx + 1} · {device.toUpperCase()}
                            </span>
                            <div className="flex items-center gap-1">
                              {device !== 'desktop' && blk.responsiveOverrides?.[device] && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    commitChange(prev => ({
                                      ...prev,
                                      themeExposition: {
                                        ...(prev.themeExposition || {}),
                                        blocks: (prev.themeExposition?.blocks || []).map(b =>
                                          b.id === blk.id
                                            ? clearItemDeviceOverride(b, device as 'tablet' | 'mobile')
                                            : b
                                        ),
                                      },
                                    }))
                                  }
                                  className="text-[9px] text-rose-400 hover:underline mr-1 cursor-pointer"
                                >
                                  Reset {device}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => moveSection2Block(blk.id, 'up')}
                                className="rounded p-0.5 text-slate-300 hover:bg-slate-800 cursor-pointer"
                                title="Move Up"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveSection2Block(blk.id, 'down')}
                                className="rounded p-0.5 text-slate-300 hover:bg-slate-800 cursor-pointer"
                                title="Move Down"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteSection2Block(blk.id)}
                                className="rounded p-0.5 text-rose-400 hover:bg-slate-800 cursor-pointer"
                                title="Delete"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                          <DeviceVisibilityControl
                            value={blk}
                            activeDevice={device}
                            onChange={visPatch => updateSection2Block(blk.id, visPatch)}
                          />
                          <input
                            type="text"
                            maxLength={140}
                            value={blk.heading || ''}
                            onChange={e => updateSection2Block(blk.id, { heading: e.target.value })}
                            placeholder="Container heading..."
                            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                          />
                          <textarea
                            rows={3}
                            maxLength={1200}
                            value={blk.body || ''}
                            onChange={e => updateSection2Block(blk.id, { body: e.target.value })}
                            placeholder="Wrapped text content..."
                            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white leading-relaxed"
                          />
                          <div className="grid grid-cols-3 gap-1.5">
                            <select
                              value={blkAlign}
                              onChange={e =>
                                updateBlkLayout({
                                  align: e.target.value as 'left' | 'center' | 'right',
                                })
                              }
                              className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-[10px] text-white"
                            >
                              <option value="left">Left</option>
                              <option value="center">Center</option>
                              <option value="right">Right</option>
                            </select>
                            <label className="flex items-center justify-between gap-1 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-300">
                              <span>BG</span>
                              <input
                                type="color"
                                value={isValidHexColor(blk.backgroundColor) ? blk.backgroundColor! : '#FFFDF7'}
                                onChange={e => updateSection2Block(blk.id, { backgroundColor: e.target.value })}
                                className="h-4 w-5 bg-transparent cursor-pointer"
                              />
                            </label>
                            <label className="flex items-center justify-between gap-1 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-300">
                              <span>Text</span>
                              <input
                                type="color"
                                value={isValidHexColor(blk.textColor) ? blk.textColor! : '#1A080B'}
                                onChange={e => updateSection2Block(blk.id, { textColor: e.target.value })}
                                className="h-4 w-5 bg-transparent cursor-pointer"
                              />
                            </label>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <label className="block space-y-0.5">
                              <span className="text-[9px] text-slate-400">Move X (px)</span>
                              <input
                                type="number"
                                min={-1200}
                                max={1200}
                                value={blkOffX}
                                onChange={e => updateBlkLayout({ offsetX: Number(e.target.value) || 0 })}
                                className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] font-mono text-white"
                              />
                            </label>
                            <label className="block space-y-0.5">
                              <span className="text-[9px] text-slate-400">Move Y (px)</span>
                              <input
                                type="number"
                                min={-1200}
                                max={1200}
                                value={blkOffY}
                                onChange={e => updateBlkLayout({ offsetY: Number(e.target.value) || 0 })}
                                className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] font-mono text-white"
                              />
                            </label>
                            <label className="block space-y-0.5">
                              <span className="text-[9px] text-slate-400">Layer (Z)</span>
                              <input
                                type="number"
                                min={-20}
                                max={100}
                                value={blkZ}
                                onChange={e => updateBlkLayout({ zIndex: Number(e.target.value) || 0 })}
                                className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] font-mono text-white"
                              />
                            </label>
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-800 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      handleApplyStarterBlock('announcement');
                      setActiveTab('extra');
                      setExtraSubTab('inspect');
                    }}
                    className="w-full rounded-xl border border-dashed border-sky-400/50 bg-sky-500/10 hover:bg-sky-500/20 px-3 py-2.5 text-xs font-bold text-sky-300 cursor-pointer transition"
                  >
                    + Add Optional Extra Section Below
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'extra' && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-950 p-1 text-[11px] font-bold">
                  {(
                    [
                      ['add', 'Add Blocks'],
                      ['inspect', 'Inspector'],
                      ['layers', `Layers (${sections.length})`],
                    ] as const
                  ).map(([sub, label]) => (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => setExtraSubTab(sub)}
                      className={`rounded-md py-1.5 cursor-pointer transition ${
                        extraSubTab === sub ? 'bg-pink-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {extraSubTab === 'add' && (
                  <>
                <div className="space-y-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Placement for Extra Section
                    </span>
                    <select
                      value={targetPlacement}
                      onChange={e => setTargetPlacement(e.target.value as ThemeBuilderSectionPlacement)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                    >
                      {(Object.keys(PLACEMENT_LABELS) as ThemeBuilderSectionPlacement[]).map(p => (
                        <option key={p} value={p}>
                          {PLACEMENT_LABELS[p]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                    Add Elementor Widgets {selectedSection ? `→ ${selectedSection.title}` : ''}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['image', ImagePlus, 'Image / Art'],
                        ['heading', Heading, 'Heading'],
                        ['text', Type, 'Extra Text'],
                        ['button', MousePointerClick, 'CTA Button'],
                        ['feature-card', LayoutGrid, 'Stage / Card'],
                        ['video', Video, 'Video / Live'],
                        ['countdown', Clock, 'Countdown'],
                        ['badge', Tag, 'Badge Pill'],
                        ['divider', Minus, 'Divider'],
                        ['spacer', Box, 'Spacer'],
                      ] as const
                    ).map(([wType, Icon, label]) => (
                      <button
                        key={wType}
                        type="button"
                        onClick={() => handleAddWidget(wType)}
                        className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/70 p-3 text-xs font-semibold text-slate-200 hover:border-pink-500 hover:bg-slate-800 cursor-pointer transition"
                      >
                        <Icon className="h-5 w-5 text-pink-400" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                    Add Empty Container
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {([1, 2, 3] as const).map(cols => (
                      <button
                        key={cols}
                        type="button"
                        onClick={() => handleAddSection(cols, targetPlacement)}
                        className="flex flex-col items-center gap-1 rounded-xl border border-slate-700 bg-slate-950/70 py-2.5 text-[11px] font-semibold text-slate-200 hover:border-sky-400 cursor-pointer"
                      >
                        <Columns className="h-4 w-4 text-sky-400" />
                        <span>{cols} Col</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-800 pt-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Quick Animated Starter Blocks
                  </p>
                  <button
                    type="button"
                    onClick={() => handleApplyStarterBlock('hero-art')}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950/80 p-3 text-left hover:border-amber-400 cursor-pointer"
                  >
                    <p className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5" /> Floating Hero Artwork Stage
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Animated floating PNG/SVG artwork + title placed in Hero Right Stage
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyStarterBlock('announcement')}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950/80 p-3 text-left hover:border-amber-400 cursor-pointer"
                  >
                    <p className="text-xs font-bold text-white">Animated Heading + Extra Text + Button</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Adds a centered showcase container right below the hero banner
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyStarterBlock('feature-duo')}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950/80 p-3 text-left hover:border-amber-400 cursor-pointer"
                  >
                    <p className="text-xs font-bold text-white">2-Column Image + Story Container</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Side-by-side uploaded image &amp; extra description text block
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyStarterBlock('live-stream')}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950/80 p-3 text-left hover:border-emerald-400 cursor-pointer"
                  >
                    <p className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                      <Video className="h-3.5 w-3.5" /> Live Stage Streams (2-Col)
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Side-by-side YouTube / Vimeo embeds with pulsing LIVE stage badges
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyStarterBlock('news-bulletin')}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950/80 p-3 text-left hover:border-sky-400 cursor-pointer"
                  >
                    <p className="text-xs font-bold text-sky-300">News &amp; Bulletin Editorial Cards</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Horizontal update cards with eyebrow date, headline, summary &amp; link
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyStarterBlock('countdown-banner')}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950/80 p-3 text-left hover:border-pink-400 cursor-pointer"
                  >
                    <p className="text-xs font-bold text-pink-300 flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" /> Live Countdown Banner
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Live days/hours/mins timer counting down to your festival date
                    </p>
                  </button>
                </div>
              </>
            )}

            {extraSubTab === 'inspect' && (
              <div className="space-y-4">
                {selectedWidget && selectedSection ? (
                  <>
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-pink-400">
                          Editing {selectedWidget.type} Widget
                        </span>
                        <p className="text-xs font-semibold text-white">{selectedSection.title}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteWidget(selectedSection.id, selectedWidget.id)}
                        className="rounded-lg bg-red-500/15 px-2 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/25 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>

                    {(selectedWidget.type === 'heading' ||
                      selectedWidget.type === 'text' ||
                      selectedWidget.type === 'button' ||
                      selectedWidget.type === 'badge') && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-slate-300">
                            Content ({FESTIVAL_LOCALE_META[canvasLocale].nativeLabel})
                          </span>
                          <span className="text-[10px] text-amber-300">
                            {canvasLocale === 'ar' ? 'RTL Active' : canvasLocale.toUpperCase()}
                          </span>
                        </div>
                        <textarea
                          dir={dir}
                          rows={selectedWidget.type === 'text' ? 4 : 2}
                          value={
                            selectedWidget.localizedText?.[canvasLocale] ??
                            selectedWidget.text ??
                            ''
                          }
                          onChange={e => {
                            const val = e.target.value;
                            updateSelectedWidget({
                              ...(canvasLocale === 'en' ? { text: val } : {}),
                              localizedText: {
                                ...(selectedWidget.localizedText || {}),
                                [canvasLocale]: val,
                              },
                            });
                          }}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                        />

                        {selectedWidget.type === 'heading' && (
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">HTML Tag</span>
                            <select
                              value={selectedWidget.headingTag || 'h2'}
                              onChange={e =>
                                updateSelectedWidget({
                                  headingTag: e.target.value as 'h1' | 'h2' | 'h3',
                                })
                              }
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                            >
                              <option value="h1">H1</option>
                              <option value="h2">H2</option>
                              <option value="h3">H3</option>
                            </select>
                          </label>
                        )}

                        {selectedWidget.type !== 'badge' && (
                          <div className="grid grid-cols-2 gap-2">
                            <label className="block space-y-1">
                              <span className="text-[11px] text-slate-400">Font Size</span>
                              <select
                                value={selectedWidget.fontSize || (selectedWidget.type === 'heading' ? '2xl' : 'base')}
                                onChange={e =>
                                  updateSelectedWidget({
                                    fontSize: e.target.value as ThemeBuilderWidget['fontSize'],
                                  })
                                }
                                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                              >
                                {(['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl'] as const).map(s => (
                                  <option key={s} value={s}>{s.toUpperCase()}</option>
                                ))}
                              </select>
                            </label>
                            <label className="block space-y-1">
                              <span className="text-[11px] text-slate-400">Font Weight</span>
                              <select
                                value={selectedWidget.fontWeight || (selectedWidget.type === 'text' ? '400' : '700')}
                                onChange={e =>
                                  updateSelectedWidget({
                                    fontWeight: e.target.value as ThemeBuilderWidget['fontWeight'],
                                  })
                                }
                                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                              >
                                <option value="400">Regular (400)</option>
                                <option value="600">Semibold (600)</option>
                                <option value="700">Bold (700)</option>
                                <option value="800">ExtraBold (800)</option>
                              </select>
                            </label>
                          </div>
                        )}

                        {selectedWidget.type === 'button' && (
                          <div className="grid grid-cols-2 gap-2">
                            <label className="block space-y-1">
                              <span className="text-[11px] text-slate-400">Link / Anchor</span>
                              <input
                                type="text"
                                value={selectedWidget.href || '#results-directory'}
                                onChange={e => updateSelectedWidget({ href: e.target.value })}
                                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="text-[11px] text-slate-400">Button Style</span>
                              <select
                                value={selectedWidget.buttonVariant || 'solid'}
                                onChange={e =>
                                  updateSelectedWidget({
                                    buttonVariant: e.target.value as 'solid' | 'outline' | 'glow',
                                  })
                                }
                                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                              >
                                <option value="solid">Solid Accent</option>
                                <option value="glow">Accent Halo Glow</option>
                                <option value="outline">Outline</option>
                              </select>
                            </label>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2">
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">Text Color</span>
                            <input
                              type="color"
                              value={isValidHexColor(selectedWidget.textColor) ? selectedWidget.textColor : '#FFFFFF'}
                              onChange={e => updateSelectedWidget({ textColor: e.target.value })}
                              className="h-8 w-full rounded border border-slate-700 bg-slate-950 cursor-pointer"
                            />
                          </label>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-slate-400">
                              <span>{selectedWidget.type === 'button' ? 'Button Fill' : 'Background'}</span>
                              {selectedWidget.backgroundColor && (
                                <button
                                  type="button"
                                  onClick={() => updateSelectedWidget({ backgroundColor: '' })}
                                  className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                            <input
                              type="color"
                              value={isValidHexColor(selectedWidget.backgroundColor) ? selectedWidget.backgroundColor : '#1B090B'}
                              onChange={e => updateSelectedWidget({ backgroundColor: e.target.value })}
                              className="h-8 w-full rounded border border-slate-700 bg-slate-950 cursor-pointer"
                            />
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-slate-400">
                              <span>{selectedWidget.textGradient ? 'Gradient End' : 'Border Color'}</span>
                              {selectedWidget.borderColor && (
                                <button
                                  type="button"
                                  onClick={() => updateSelectedWidget({ borderColor: '' })}
                                  className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                            <input
                              type="color"
                              value={isValidHexColor(selectedWidget.borderColor) ? selectedWidget.borderColor : '#FDBF0F'}
                              onChange={e => updateSelectedWidget({ borderColor: e.target.value })}
                              className="h-8 w-full rounded border border-slate-700 bg-slate-950 cursor-pointer"
                            />
                          </div>
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">Alignment</span>
                            <select
                              value={selectedWidget.align || 'center'}
                              onChange={e =>
                                updateSelectedWidget({
                                  align: e.target.value as 'left' | 'center' | 'right',
                                })
                              }
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                            >
                              <option value="left">Left</option>
                              <option value="center">Center</option>
                              <option value="right">Right</option>
                            </select>
                          </label>
                        </div>

                        {(selectedWidget.type === 'heading' || selectedWidget.type === 'text') && (
                          <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                            <span>2-Color Gradient Text Effect</span>
                            <input
                              type="checkbox"
                              checked={Boolean(selectedWidget.textGradient)}
                              onChange={e => updateSelectedWidget({ textGradient: e.target.checked })}
                              className="h-4 w-4 accent-pink-500"
                            />
                          </label>
                        )}

                        <div className="grid grid-cols-2 gap-2">
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">Padding</span>
                            <select
                              value={selectedWidget.padding || 'sm'}
                              onChange={e =>
                                updateSelectedWidget({
                                  padding: e.target.value as ThemeBuilderWidget['padding'],
                                })
                              }
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                            >
                              <option value="none">None</option>
                              <option value="sm">Compact</option>
                              <option value="md">Medium</option>
                              <option value="lg">Spacious</option>
                            </select>
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">Corner Radius</span>
                            <select
                              value={selectedWidget.borderRadius || 'md'}
                              onChange={e =>
                                updateSelectedWidget({
                                  borderRadius: e.target.value as ThemeBuilderWidget['borderRadius'],
                                })
                              }
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                            >
                              <option value="none">Sharp</option>
                              <option value="md">Soft</option>
                              <option value="xl">Rounded</option>
                              <option value="full">Pill</option>
                            </select>
                          </label>
                        </div>

                        <div className="space-y-1 pt-1 border-t border-slate-800/80">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] text-slate-400">
                              Widget Font Family (Optional Override)
                            </span>
                            {selectedWidget.fontFamily && (
                              <button
                                type="button"
                                onClick={() => updateSelectedWidget({ fontFamily: '' })}
                                className="text-[10px] text-amber-300 hover:underline cursor-pointer"
                              >
                                Use Global
                              </button>
                            )}
                          </div>
                          <FestivalFontPicker
                            variant="dark"
                            testId="widget-font-picker"
                            label=""
                            previewLabel=""
                            value={
                              selectedWidget.fontFamily ||
                              (selectedWidget.type === 'heading'
                                ? themeState.headingFont || DEFAULT_FESTIVAL_NAME_FONT
                                : themeState.bodyFont || 'Sora')
                            }
                            previewName={
                              selectedWidget.localizedText?.[canvasLocale] ||
                              selectedWidget.text ||
                              'Sample Text'
                            }
                            onChange={font => updateSelectedWidget({ fontFamily: font })}
                          />
                        </div>
                      </div>
                    )}

                    {selectedWidget.type === 'video' && (
                      <div className="space-y-3">
                        <label className="block space-y-1">
                          <span className="text-[11px] text-slate-400">YouTube / Vimeo URL</span>
                          <input
                            type="url"
                            value={selectedWidget.videoUrl || ''}
                            onChange={e => updateSelectedWidget({ videoUrl: e.target.value })}
                            placeholder="https://youtube.com/watch?v=... or https://youtu.be/..."
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                          />
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">Video Title</span>
                            <input
                              type="text"
                              value={selectedWidget.videoTitle || ''}
                              onChange={e => updateSelectedWidget({ videoTitle: e.target.value })}
                              placeholder="Day 01 Main Stage"
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">Stage / Tag Label</span>
                            <input
                              type="text"
                              value={selectedWidget.videoBadge || ''}
                              onChange={e => updateSelectedWidget({ videoBadge: e.target.value })}
                              placeholder="Stage 01"
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                            />
                          </label>
                        </div>
                        <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                          <span>Show Pulsing LIVE Indicator</span>
                          <input
                            type="checkbox"
                            checked={Boolean(selectedWidget.isLiveBadge)}
                            onChange={e => updateSelectedWidget({ isLiveBadge: e.target.checked })}
                            className="h-4 w-4 accent-emerald-500"
                          />
                        </label>
                      </div>
                    )}

                    {selectedWidget.type === 'feature-card' && (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">Eyebrow / Number</span>
                            <input
                              type="text"
                              value={selectedWidget.eyebrow || ''}
                              onChange={e => updateSelectedWidget({ eyebrow: e.target.value })}
                              placeholder="01 · STAGE / DATE"
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">Card Layout</span>
                            <select
                              value={selectedWidget.cardLayout || 'vertical'}
                              onChange={e =>
                                updateSelectedWidget({ cardLayout: e.target.value as 'vertical' | 'horizontal' })
                              }
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                            >
                              <option value="vertical">Vertical Card</option>
                              <option value="horizontal">Horizontal Bulletin</option>
                            </select>
                          </label>
                        </div>
                        <label className="block space-y-1">
                          <span className="text-[11px] text-slate-400">Card Headline</span>
                          <input
                            type="text"
                            value={selectedWidget.subtitle || ''}
                            onChange={e => updateSelectedWidget({ subtitle: e.target.value })}
                            placeholder="Stage Name or News Headline"
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[11px] text-slate-400">
                            Description ({FESTIVAL_LOCALE_META[canvasLocale].nativeLabel})
                          </span>
                          <textarea
                            dir={dir}
                            rows={3}
                            value={selectedWidget.localizedText?.[canvasLocale] ?? selectedWidget.text ?? ''}
                            onChange={e => {
                              const val = e.target.value;
                              updateSelectedWidget({
                                ...(canvasLocale === 'en' ? { text: val } : {}),
                                localizedText: { ...(selectedWidget.localizedText || {}), [canvasLocale]: val },
                              });
                            }}
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                          />
                        </label>
                        <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950 p-2.5">
                          <label className="block text-[10px] font-bold uppercase text-sky-300">
                            Optional Card Thumbnail
                          </label>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/svg+xml"
                            disabled={uploadingImage}
                            onChange={e => {
                              const file = e.target.files?.[0];
                              if (file) handleUploadImageForWidget(file);
                            }}
                            className="block w-full text-[10px] text-slate-300 file:mr-2 file:rounded file:border-0 file:bg-sky-500 file:px-2 file:py-0.5 file:font-bold file:text-slate-950"
                          />
                          <input
                            type="text"
                            value={selectedWidget.imageUrl || ''}
                            onChange={e => updateSelectedWidget({ imageUrl: e.target.value })}
                            placeholder="Or paste thumbnail URL..."
                            className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">Link Label</span>
                            <input
                              type="text"
                              value={selectedWidget.ctaLabel || ''}
                              onChange={e => updateSelectedWidget({ ctaLabel: e.target.value })}
                              placeholder="Read More"
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">Link URL</span>
                            <input
                              type="text"
                              value={selectedWidget.href || ''}
                              onChange={e => updateSelectedWidget({ href: e.target.value })}
                              placeholder="#results-directory"
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                            />
                          </label>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <label className="block space-y-1">
                            <span className="text-[10px] text-slate-400">Text</span>
                            <input
                              type="color"
                              value={isValidHexColor(selectedWidget.textColor) ? selectedWidget.textColor : '#FFF8EE'}
                              onChange={e => updateSelectedWidget({ textColor: e.target.value })}
                              className="h-7 w-full rounded border border-slate-700 bg-slate-950 cursor-pointer"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[10px] text-slate-400">Card Fill</span>
                            <input
                              type="color"
                              value={isValidHexColor(selectedWidget.backgroundColor) ? selectedWidget.backgroundColor : '#1E1B19'}
                              onChange={e => updateSelectedWidget({ backgroundColor: e.target.value })}
                              className="h-7 w-full rounded border border-slate-700 bg-slate-950 cursor-pointer"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[10px] text-slate-400">Border</span>
                            <input
                              type="color"
                              value={isValidHexColor(selectedWidget.borderColor) ? selectedWidget.borderColor : '#FDBF0F'}
                              onChange={e => updateSelectedWidget({ borderColor: e.target.value })}
                              className="h-7 w-full rounded border border-slate-700 bg-slate-950 cursor-pointer"
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    {selectedWidget.type === 'countdown' && (
                      <div className="space-y-3">
                        <label className="block space-y-1">
                          <span className="text-[11px] text-slate-400">Countdown Title</span>
                          <input
                            type="text"
                            value={selectedWidget.countdownLabel || ''}
                            onChange={e => updateSelectedWidget({ countdownLabel: e.target.value })}
                            placeholder="Festival Countdown"
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[11px] text-slate-400">Target Date</span>
                          <input
                            type="date"
                            value={selectedWidget.targetDate || ''}
                            onChange={e => updateSelectedWidget({ targetDate: e.target.value })}
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                          />
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block space-y-1">
                            <span className="text-[10px] text-slate-400">Text Color</span>
                            <input
                              type="color"
                              value={isValidHexColor(selectedWidget.textColor) ? selectedWidget.textColor : '#FFF8EE'}
                              onChange={e => updateSelectedWidget({ textColor: e.target.value })}
                              className="h-7 w-full rounded border border-slate-700 bg-slate-950 cursor-pointer"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[10px] text-slate-400">Box Fill</span>
                            <input
                              type="color"
                              value={isValidHexColor(selectedWidget.backgroundColor) ? selectedWidget.backgroundColor : '#1B090B'}
                              onChange={e => updateSelectedWidget({ backgroundColor: e.target.value })}
                              className="h-7 w-full rounded border border-slate-700 bg-slate-950 cursor-pointer"
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    {selectedWidget.type === 'divider' && (
                      <label className="block space-y-1">
                        <span className="text-[11px] text-slate-400">Divider Line Color</span>
                        <input
                          type="color"
                          value={isValidHexColor(selectedWidget.textColor) ? selectedWidget.textColor : '#FDBF0F'}
                          onChange={e => updateSelectedWidget({ textColor: e.target.value })}
                          className="h-8 w-full rounded border border-slate-700 bg-slate-950 cursor-pointer"
                        />
                      </label>
                    )}

                    {selectedWidget.type === 'image' && (
                      <div className="space-y-3">
                        <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 space-y-2">
                          <label className="block text-[11px] font-bold text-sky-300">
                            Upload Artwork / Image (PNG, JPG, WebP, SVG)
                          </label>
                          <label className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-sky-500 hover:bg-sky-400 px-3 py-2 text-xs font-bold text-slate-950 cursor-pointer">
                            <Upload className="h-3.5 w-3.5" />
                            <span>{uploadingImage ? 'Uploading…' : 'Choose Image File'}</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/svg+xml"
                              className="sr-only"
                              disabled={uploadingImage}
                              onChange={e => {
                                const file = e.target.files?.[0];
                                if (file) handleUploadImageForWidget(file);
                              }}
                            />
                          </label>
                        </div>

                        <label className="block space-y-1">
                          <span className="text-[11px] text-slate-400">Or Direct Image URL</span>
                          <input
                            type="text"
                            value={selectedWidget.imageUrl || ''}
                            onChange={e => updateSelectedWidget({ imageUrl: e.target.value })}
                            placeholder="https://... or /images/lamp.png"
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[11px] text-slate-400">Image Alt Text</span>
                          <input
                            type="text"
                            maxLength={150}
                            value={selectedWidget.imageAlt || ''}
                            onChange={e => updateSelectedWidget({ imageAlt: e.target.value })}
                            placeholder="Descriptive artwork label"
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                          />
                        </label>

                        <div className="grid grid-cols-2 gap-2">
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">
                              Width · {device.toUpperCase()} ({selectedWidgetResolved?.widthPct ?? selectedWidget.imageWidthPct ?? 100}%)
                            </span>
                            <input
                              type="range"
                              min={15}
                              max={100}
                              value={selectedWidgetResolved?.widthPct ?? selectedWidget.imageWidthPct ?? 100}
                              onChange={e => {
                                const val = Number(e.target.value);
                                if (device === 'desktop') {
                                  updateSelectedWidget({ imageWidthPct: val });
                                } else {
                                  updateSelectedWidgetLayout({ widthPct: val });
                                }
                              }}
                              className="w-full accent-pink-500"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">
                              Max H · {device.toUpperCase()} ({selectedWidgetResolved?.maxHeightPx ?? selectedWidget.imageMaxHeightPx ?? 360}px)
                            </span>
                            <input
                              type="range"
                              min={40}
                              max={720}
                              step={10}
                              value={selectedWidgetResolved?.maxHeightPx ?? selectedWidget.imageMaxHeightPx ?? 360}
                              onChange={e => {
                                const val = Number(e.target.value);
                                if (device === 'desktop') {
                                  updateSelectedWidget({ imageMaxHeightPx: val });
                                } else {
                                  updateSelectedWidgetLayout({ maxHeightPx: val });
                                }
                              }}
                              className="w-full accent-pink-500"
                            />
                          </label>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">Fit</span>
                            <select
                              value={selectedWidget.objectFit || 'contain'}
                              onChange={e =>
                                updateSelectedWidget({ objectFit: e.target.value as 'contain' | 'cover' })
                              }
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                            >
                              <option value="contain">Contain (Full Artwork)</option>
                              <option value="cover">Cover (Crop Fill)</option>
                            </select>
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] text-slate-400">Corners</span>
                            <select
                              value={selectedWidget.borderRadius || 'xl'}
                              onChange={e =>
                                updateSelectedWidget({
                                  borderRadius: e.target.value as 'none' | 'md' | 'xl' | 'full',
                                })
                              }
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                            >
                              <option value="none">Square</option>
                              <option value="md">Soft</option>
                              <option value="xl">Rounded</option>
                              <option value="full">Circle / Pill</option>
                            </select>
                          </label>
                        </div>

                        <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                          <span>Drop Shadow Glow</span>
                          <input
                            type="checkbox"
                            checked={Boolean(selectedWidget.dropShadow)}
                            onChange={e => updateSelectedWidget({ dropShadow: e.target.checked })}
                            className="h-4 w-4 accent-pink-500"
                          />
                        </label>
                      </div>
                    )}

                    {selectedWidget.type === 'spacer' && (
                      <label className="block space-y-1">
                        <span className="text-[11px] text-slate-400">
                          Height ({selectedWidget.spacerHeightPx ?? 32}px)
                        </span>
                        <input
                          type="range"
                          min={8}
                          max={200}
                          value={selectedWidget.spacerHeightPx ?? 32}
                          onChange={e => updateSelectedWidget({ spacerHeightPx: Number(e.target.value) })}
                          className="w-full accent-pink-500"
                        />
                      </label>
                    )}

                    {/* Universal Position, Free Placement, Device Visibility & Depth Layer (Z) for ALL Widgets */}
                    {(() => {
                      const wMode = selectedWidgetResolved?.positionMode ?? selectedWidget.positionMode ?? 'flow';
                      const wPosX = selectedWidgetResolved?.posX ?? 50;
                      const wPosY = selectedWidgetResolved?.posY ?? 50;
                      const wOffX = selectedWidgetResolved?.offsetX ?? 0;
                      const wOffY = selectedWidgetResolved?.offsetY ?? 0;
                      const wZ = selectedWidgetResolved?.zIndex ?? 10;
                      const wOp = selectedWidgetResolved?.opacity ?? 100;
                      const hasDevOvr = device !== 'desktop' && Boolean(selectedWidget.responsiveOverrides?.[device]);
                      return (
                    <div className="rounded-xl border border-slate-700 bg-slate-950/80 p-3 space-y-2.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-sky-300">
                          Position, Visibility &amp; Layer ({device.toUpperCase()})
                        </span>
                        {(hasDevOvr ||
                          (device === 'desktop' &&
                            ((selectedWidget.positionMode && selectedWidget.positionMode !== 'flow') ||
                              (selectedWidget.offsetX ?? 0) !== 0 ||
                              (selectedWidget.offsetY ?? 0) !== 0 ||
                              selectedWidget.zIndex !== undefined ||
                              (selectedWidget.opacity ?? 100) !== 100))) && (
                          <button
                            type="button"
                            onClick={() => {
                              if (device === 'desktop') {
                                updateSelectedWidget({
                                  positionMode: 'flow',
                                  posX: 50,
                                  posY: 50,
                                  offsetX: 0,
                                  offsetY: 0,
                                  zIndex: undefined,
                                  opacity: 100,
                                });
                              } else {
                                updateSections(prev =>
                                  prev.map(s =>
                                    s.id === selectedSection?.id
                                      ? {
                                          ...s,
                                          widgets: s.widgets.map(w =>
                                            w.id === selectedWidget.id
                                              ? clearItemDeviceOverride(w, device as 'tablet' | 'mobile')
                                              : w
                                          ),
                                        }
                                      : s
                                  )
                                );
                              }
                            }}
                            className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                          >
                            {device === 'desktop' ? 'Reset' : `Reset ${device}`}
                          </button>
                        )}
                      </div>

                      <DeviceVisibilityControl
                        label="Show Element on Devices"
                        value={selectedWidget}
                        activeDevice={device}
                        onChange={visPatch => updateSelectedWidget(visPatch)}
                      />

                      {device !== 'desktop' && (
                        <p className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[9px] text-amber-200">
                          Editing {device.toUpperCase()} layout only — Desktop/Laptop stays untouched.
                        </p>
                      )}

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateSelectedWidgetLayout({ positionMode: 'flow' })}
                          className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${
                            wMode === 'flow'
                              ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                              : 'border-slate-700 bg-slate-900 text-slate-300'
                          }`}
                        >
                          Grid Flow
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedWidgetLayout({
                              positionMode: 'free',
                              posX: wPosX,
                              posY: wPosY,
                            })
                          }
                          className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${
                            wMode === 'free'
                              ? 'border-pink-400 bg-pink-500/20 text-pink-200'
                              : 'border-slate-700 bg-slate-900 text-slate-300'
                          }`}
                        >
                          Free Anywhere (%)
                        </button>
                      </div>

                      {wMode === 'free' && (
                        <div className="rounded-lg border border-pink-500/30 bg-pink-950/20 p-2 space-y-1.5">
                          <div className="grid grid-cols-2 gap-2">
                            <label className="block space-y-0.5">
                              <span className="text-[10px] text-slate-300">
                                Canvas X ({wPosX}%)
                              </span>
                              <input
                                type="range"
                                min={-20}
                                max={120}
                                step={1}
                                value={wPosX}
                                onChange={e => updateSelectedWidgetLayout({ posX: Number(e.target.value) })}
                                className="w-full accent-pink-400 cursor-pointer"
                              />
                            </label>
                            <label className="block space-y-0.5">
                              <span className="text-[10px] text-slate-300">
                                Canvas Y ({wPosY}%)
                              </span>
                              <input
                                type="range"
                                min={-20}
                                max={120}
                                step={1}
                                value={wPosY}
                                onChange={e => updateSelectedWidgetLayout({ posY: Number(e.target.value) })}
                                className="w-full accent-pink-400 cursor-pointer"
                              />
                            </label>
                          </div>
                          <p className="text-[9px] text-pink-200/80">
                            Drag this item directly inside the {device} preview to move it anywhere!
                          </p>
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[10px] text-slate-400">Depth vs Text (Z)</span>
                          <div className="flex items-center gap-1">
                            {[
                              { label: 'Behind Text', z: 0 },
                              { label: 'Normal', z: 10 },
                              { label: 'In Front', z: 25 },
                            ].map(preset => (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => updateSelectedWidgetLayout({ zIndex: preset.z })}
                                className={`rounded border px-1.5 py-0.5 text-[9px] font-bold cursor-pointer ${
                                  wZ === preset.z
                                    ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                                    : 'border-slate-700 bg-slate-900 text-slate-300'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                            <input
                              type="number"
                              min={-20}
                              max={100}
                              value={wZ}
                              onChange={e => updateSelectedWidgetLayout({ zIndex: Number(e.target.value) || 0 })}
                              className="w-11 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[10px] font-mono text-white"
                            />
                          </div>
                        </div>
                        <div className="space-y-1">
                          <span className="text-[9px] text-slate-400 block">
                            Order vs Other Images &amp; Elements (Which Image On Top)
                          </span>
                          <div className="grid grid-cols-4 gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const allSiblingZs = sections
                                  .flatMap(sec => sec.widgets)
                                  .filter(w => w.id !== selectedWidget.id)
                                  .map(w => resolveResponsivePosition(w, device).zIndex ?? 10);
                                const minZ = allSiblingZs.length ? Math.min(...allSiblingZs) : 0;
                                updateSelectedWidgetLayout({ zIndex: Math.max(-20, Math.min(-1, minZ - 1)) });
                              }}
                              className="rounded border border-slate-700 bg-slate-900 px-1 py-1 text-[9px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                            >
                              To Back
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateSelectedWidgetLayout({
                                  zIndex: Math.max(-20, wZ - 1),
                                })
                              }
                              className="rounded border border-slate-700 bg-slate-900 px-1 py-1 text-[9px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                            >
                              Back -1
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateSelectedWidgetLayout({
                                  zIndex: Math.min(100, wZ + 1),
                                })
                              }
                              className="rounded border border-slate-700 bg-slate-900 px-1 py-1 text-[9px] font-bold text-slate-200 hover:border-pink-400 cursor-pointer"
                            >
                              Fwd +1
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const allSiblingZs = sections
                                  .flatMap(sec => sec.widgets)
                                  .filter(w => w.id !== selectedWidget.id)
                                  .map(w => resolveResponsivePosition(w, device).zIndex ?? 10);
                                const maxZ = allSiblingZs.length ? Math.max(...allSiblingZs) : 25;
                                updateSelectedWidgetLayout({ zIndex: Math.min(100, Math.max(25, maxZ + 1)) });
                              }}
                              className="rounded border border-slate-700 bg-slate-900 px-1 py-1 text-[9px] font-bold text-slate-200 hover:border-pink-400 cursor-pointer"
                            >
                              To Front
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-0.5">
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>Opacity</span>
                          <span className="font-mono text-amber-300">{wOp}%</span>
                        </div>
                        <input
                          type="range"
                          min={10}
                          max={100}
                          step={5}
                          value={wOp}
                          onChange={e => updateSelectedWidgetLayout({ opacity: Number(e.target.value) || 100 })}
                          className="w-full accent-amber-400 cursor-pointer"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>Move Left / Right (X)</span>
                          <span className="font-mono text-sky-300">{wOffX}px</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              updateSelectedWidgetLayout({
                                offsetX: Math.max(-1200, wOffX - 10),
                              })
                            }
                            aria-label="Move widget left"
                            className="h-5 w-5 rounded border border-slate-700 bg-slate-900 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                          >
                            −
                          </button>
                          <input
                            type="range"
                            min={-1200}
                            max={1200}
                            step={5}
                            value={wOffX}
                            onChange={e => updateSelectedWidgetLayout({ offsetX: Number(e.target.value) || 0 })}
                            className="flex-1 accent-sky-400 cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateSelectedWidgetLayout({
                                offsetX: Math.min(1200, wOffX + 10),
                              })
                            }
                            aria-label="Move widget right"
                            className="h-5 w-5 rounded border border-slate-700 bg-slate-900 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                          >
                            +
                          </button>
                          <input
                            type="number"
                            min={-1200}
                            max={1200}
                            value={wOffX}
                            onChange={e => updateSelectedWidgetLayout({ offsetX: Number(e.target.value) || 0 })}
                            className="w-14 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[10px] font-mono text-white"
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>Move Up / Down (Y)</span>
                          <span className="font-mono text-sky-300">{wOffY}px</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              updateSelectedWidgetLayout({
                                offsetY: Math.max(-1200, wOffY - 10),
                              })
                            }
                            aria-label="Move widget up"
                            className="h-5 w-5 rounded border border-slate-700 bg-slate-900 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                          >
                            −
                          </button>
                          <input
                            type="range"
                            min={-1200}
                            max={1200}
                            step={5}
                            value={wOffY}
                            onChange={e => updateSelectedWidgetLayout({ offsetY: Number(e.target.value) || 0 })}
                            className="flex-1 accent-sky-400 cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateSelectedWidgetLayout({
                                offsetY: Math.min(1200, wOffY + 10),
                              })
                            }
                            aria-label="Move widget down"
                            className="h-5 w-5 rounded border border-slate-700 bg-slate-900 text-[11px] font-bold text-slate-200 hover:border-sky-400 cursor-pointer"
                          >
                            +
                          </button>
                          <input
                            type="number"
                            min={-1200}
                            max={1200}
                            value={wOffY}
                            onChange={e => updateSelectedWidgetLayout({ offsetY: Number(e.target.value) || 0 })}
                            className="w-14 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[10px] font-mono text-white"
                          />
                        </div>
                      </div>
                    </div>
                      );
                    })()}

                    {/* Per-Widget Animation Settings */}
                    {selectedWidget.type !== 'spacer' && selectedWidget.type !== 'divider' && (
                      <div className="rounded-xl border border-slate-700 bg-slate-950/80 p-3 space-y-3">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5" /> Motion &amp; Animation
                        </p>

                        <label className="block space-y-1">
                          <span className="text-[11px] text-slate-400">Animation Effect</span>
                          <select
                            value={selectedWidget.animation?.preset || 'none'}
                            onChange={e => {
                              const preset = e.target.value as WidgetAnimationPreset;
                              const meta = ANIMATION_PRESET_OPTIONS.find(o => o.id === preset);
                              updateSelectedWidget({
                                animation: {
                                  preset,
                                  durationMs:
                                    meta?.defaultIteration === 'infinite'
                                      ? 3600
                                      : selectedWidget.animation?.durationMs || 800,
                                  delayMs: selectedWidget.animation?.delayMs || 0,
                                  iteration: meta?.defaultIteration || 'once',
                                },
                              });
                              setAnimationEpoch(n => n + 1);
                            }}
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                          >
                            {ANIMATION_PRESET_OPTIONS.map(opt => (
                              <option key={opt.id} value={opt.id}>{opt.label}</option>
                            ))}
                          </select>
                        </label>

                        {selectedWidget.animation?.preset && selectedWidget.animation.preset !== 'none' && (
                          <div className="grid grid-cols-3 gap-2">
                            <label className="block space-y-1">
                              <span className="text-[10px] text-slate-400">Duration (ms)</span>
                              <input
                                type="number"
                                min={200}
                                max={8000}
                                step={100}
                                value={selectedWidget.animation.durationMs ?? 800}
                                onChange={e =>
                                  updateSelectedWidget({
                                    animation: {
                                      ...selectedWidget.animation!,
                                      durationMs: Number(e.target.value) || 800,
                                    },
                                  })
                                }
                                className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="text-[10px] text-slate-400">Delay (ms)</span>
                              <input
                                type="number"
                                min={0}
                                max={5000}
                                step={100}
                                value={selectedWidget.animation.delayMs ?? 0}
                                onChange={e =>
                                  updateSelectedWidget({
                                    animation: {
                                      ...selectedWidget.animation!,
                                      delayMs: Number(e.target.value) || 0,
                                    },
                                  })
                                }
                                className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="text-[10px] text-slate-400">Repeat</span>
                              <select
                                value={selectedWidget.animation.iteration || 'once'}
                                onChange={e =>
                                  updateSelectedWidget({
                                    animation: {
                                      ...selectedWidget.animation!,
                                      iteration: e.target.value as 'once' | 'infinite',
                                    },
                                  })
                                }
                                className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-xs text-white"
                              >
                                <option value="once">Once</option>
                                <option value="infinite">Loop</option>
                              </select>
                            </label>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : selectedSection ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
                          Container Section
                        </span>
                        <p className="text-xs font-bold text-white">{selectedSection.title}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteSection(selectedSection.id)}
                        className="rounded-lg bg-red-500/15 px-2 py-1 text-[11px] font-semibold text-red-300 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-[11px] text-slate-400">Container Name</span>
                      <input
                        type="text"
                        value={selectedSection.title}
                        onChange={e => updateSelectedSection({ title: e.target.value })}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                      />
                    </label>

                    <DeviceVisibilityControl
                      label="Show Container on Devices"
                      value={selectedSection}
                      activeDevice={device}
                      onChange={visPatch => updateSelectedSection(visPatch)}
                    />

                    <label className="block space-y-1">
                      <span className="text-[11px] text-slate-400">Page Placement</span>
                      <select
                        value={selectedSection.placement}
                        onChange={e =>
                          updateSelectedSection({
                            placement: e.target.value as ThemeBuilderSectionPlacement,
                          })
                        }
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                      >
                        {(Object.keys(PLACEMENT_LABELS) as ThemeBuilderSectionPlacement[]).map(p => (
                          <option key={p} value={p}>{PLACEMENT_LABELS[p]}</option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="text-[11px] text-slate-400">Columns</span>
                        <select
                          value={selectedSection.columns}
                          onChange={e =>
                            updateSelectedSection({ columns: Number(e.target.value) as 1 | 2 | 3 })
                          }
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                        >
                          <option value={1}>1 Column</option>
                          <option value={2}>2 Columns</option>
                          <option value={3}>3 Columns</option>
                        </select>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] text-slate-400">Background</span>
                        <div className="flex gap-1">
                          <input
                            type="color"
                            value={
                              isValidHexColor(selectedSection.backgroundColor)
                                ? selectedSection.backgroundColor
                                : '#1B090B'
                            }
                            onChange={e => updateSelectedSection({ backgroundColor: e.target.value })}
                            className="h-8 w-full rounded border border-slate-700 bg-slate-950 cursor-pointer"
                          />
                          {selectedSection.backgroundColor && (
                            <button
                              type="button"
                              onClick={() => updateSelectedSection({ backgroundColor: undefined, gradientEndColor: undefined })}
                              className="rounded border border-slate-700 px-2 text-[10px] text-slate-300"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] text-slate-400">Gradient End</span>
                        <div className="flex gap-1">
                          <input
                            type="color"
                            value={
                              isValidHexColor(selectedSection.gradientEndColor)
                                ? selectedSection.gradientEndColor
                                : '#0F172A'
                            }
                            onChange={e => updateSelectedSection({ gradientEndColor: e.target.value })}
                            className="h-8 w-full rounded border border-slate-700 bg-slate-950 cursor-pointer"
                          />
                          {selectedSection.gradientEndColor && (
                            <button
                              type="button"
                              onClick={() => updateSelectedSection({ gradientEndColor: undefined })}
                              className="rounded border border-slate-700 px-2 text-[10px] text-slate-300"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] text-slate-400">Section Text Color</span>
                        <div className="flex gap-1">
                          <input
                            type="color"
                            value={
                              isValidHexColor(selectedSection.textColor)
                                ? selectedSection.textColor
                                : '#FFF8EE'
                            }
                            onChange={e => updateSelectedSection({ textColor: e.target.value })}
                            className="h-8 w-full rounded border border-slate-700 bg-slate-950 cursor-pointer"
                          />
                          {selectedSection.textColor && (
                            <button
                              type="button"
                              onClick={() => updateSelectedSection({ textColor: undefined })}
                              className="rounded border border-slate-700 px-2 text-[10px] text-slate-300"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] text-slate-400">Border Color</span>
                        <div className="flex gap-1">
                          <input
                            type="color"
                            value={
                              isValidHexColor(selectedSection.borderColor)
                                ? selectedSection.borderColor
                                : '#FDBF0F'
                            }
                            onChange={e => updateSelectedSection({ borderColor: e.target.value })}
                            className="h-8 w-full rounded border border-slate-700 bg-slate-950 cursor-pointer"
                          />
                          {selectedSection.borderColor && (
                            <button
                              type="button"
                              onClick={() => updateSelectedSection({ borderColor: undefined })}
                              className="rounded border border-slate-700 px-2 text-[10px] text-slate-300"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="text-[11px] text-slate-400">Width</span>
                        <select
                          value={selectedSection.maxWidth || 'wide'}
                          onChange={e =>
                            updateSelectedSection({
                              maxWidth: e.target.value as NonNullable<ThemeBuilderSection['maxWidth']>,
                            })
                          }
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                        >
                          <option value="narrow">Narrow</option>
                          <option value="medium">Medium</option>
                          <option value="wide">Wide (Default)</option>
                          <option value="full">Full Bleed</option>
                        </select>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] text-slate-400">Padding</span>
                        <select
                          value={selectedSection.padding || 'md'}
                          onChange={e =>
                            updateSelectedSection({
                              padding: e.target.value as NonNullable<ThemeBuilderSection['padding']>,
                            })
                          }
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                        >
                          <option value="sm">Compact</option>
                          <option value="md">Normal</option>
                          <option value="lg">Spacious</option>
                        </select>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] text-slate-400">Corners</span>
                        <select
                          value={selectedSection.borderRadius || 'xl'}
                          onChange={e =>
                            updateSelectedSection({
                              borderRadius: e.target.value as NonNullable<ThemeBuilderSection['borderRadius']>,
                            })
                          }
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                        >
                          <option value="none">Square</option>
                          <option value="md">Soft</option>
                          <option value="xl">Rounded</option>
                          <option value="2xl">Large</option>
                        </select>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] text-slate-400">Grid Gap</span>
                        <select
                          value={selectedSection.gap || 'md'}
                          onChange={e =>
                            updateSelectedSection({
                              gap: e.target.value as NonNullable<ThemeBuilderSection['gap']>,
                            })
                          }
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                        >
                          <option value="sm">Tight</option>
                          <option value="md">Normal</option>
                          <option value="lg">Wide</option>
                        </select>
                      </label>
                    </div>

                    <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                      <span>Animate Section on Scroll (Fade &amp; Slide)</span>
                      <input
                        type="checkbox"
                        checked={Boolean(selectedSection.animateOnScroll)}
                        onChange={e => updateSelectedSection({ animateOnScroll: e.target.checked })}
                        className="h-4 w-4 accent-pink-500"
                      />
                    </label>

                    {/* Per-Device Container Padding by Side */}
                    {(() => {
                      const secPadRes = resolveResponsivePosition(selectedSection, device);
                      const hasSecPad =
                        secPadRes.padTopPx !== undefined ||
                        secPadRes.padBottomPx !== undefined ||
                        secPadRes.padLeftPx !== undefined ||
                        secPadRes.padRightPx !== undefined;
                      const updateSecPad = (padPatch: {
                        padTopPx?: number;
                        padBottomPx?: number;
                        padLeftPx?: number;
                        padRightPx?: number;
                      }) => {
                        updateSections(prev =>
                          prev.map(s =>
                            s.id === selectedSection.id ? patchItemForDevice(s, device, padPatch) : s
                          )
                        );
                      };
                      return (
                        <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="font-bold text-sky-300">
                              Container Padding by Side · {device.toUpperCase()} (px)
                            </span>
                            {hasSecPad && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateSecPad({
                                    padTopPx: undefined,
                                    padBottomPx: undefined,
                                    padLeftPx: undefined,
                                    padRightPx: undefined,
                                  })
                                }
                                className="text-[9px] text-rose-400 hover:underline cursor-pointer"
                              >
                                Auto
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-4 gap-1.5">
                            {(
                              [
                                ['padTopPx', 'Top'],
                                ['padBottomPx', 'Bottom'],
                                ['padLeftPx', 'Left'],
                                ['padRightPx', 'Right'],
                              ] as const
                            ).map(([field, lbl]) => (
                              <label key={field} className="block space-y-0.5">
                                <span className="text-[9px] text-slate-400 block text-center">{lbl}</span>
                                <input
                                  type="number"
                                  min={-240}
                                  max={240}
                                  placeholder="Auto"
                                  value={secPadRes[field] ?? ''}
                                  onChange={e =>
                                    updateSecPad({
                                      [field]: e.target.value === '' ? undefined : Number(e.target.value),
                                    })
                                  }
                                  className="w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[10px] font-mono text-white text-center"
                                />
                              </label>
                            ))}
                          </div>
                          <p className="text-[9px] text-slate-400">
                            0+ adds padding · Negative (-1 to -240) pulls tighter.
                          </p>
                        </div>
                      );
                    })()}

                    <div className="pt-2 border-t border-slate-800 space-y-2">
                      <p className="text-[11px] font-bold text-slate-300">Add Widget Inside Container</p>
                      <div className="flex flex-wrap gap-1.5">
                        {(['image', 'heading', 'text', 'button', 'feature-card', 'video', 'countdown', 'badge', 'divider'] as const).map(wType => (
                          <button
                            key={wType}
                            type="button"
                            onClick={() => handleAddWidget(wType, selectedSection.id)}
                            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-semibold text-white hover:border-pink-500 cursor-pointer"
                          >
                            + {wType}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 py-8 text-center">
                    Click any Container or Widget on the Elementor canvas to inspect &amp; animate it.
                  </p>
                )}
              </div>
            )}

            {extraSubTab === 'layers' && (
              <div className="space-y-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Page Layers &amp; Tree ({sections.length} Containers)
                </p>
                {sections.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">
                    No optional extra sections yet. Switch to Add Blocks above if you want extra sections.
                  </p>
                ) : (
                  sections.map(sec => (
                    <div key={sec.id} className="rounded-xl border border-slate-800 bg-slate-950/75 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSectionId(sec.id);
                            setSelectedWidgetId(null);
                            setActiveTab('extra');
                            setExtraSubTab('inspect');
                            scrollToPreviewSection(sec.id);
                          }}
                          className="text-left text-xs font-bold text-sky-300 truncate cursor-pointer"
                        >
                          {sec.title} ({sec.placement})
                        </button>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              updateSections(prev =>
                                prev.map(s => (s.id === sec.id ? { ...s, visible: s.visible === false } : s))
                              )
                            }
                            className="p-1 text-slate-400 hover:text-white cursor-pointer"
                          >
                            {sec.visible === false ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicateSection(sec.id)}
                            className="p-1 text-slate-400 hover:text-white cursor-pointer"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSection(sec.id)}
                            className="p-1 text-slate-400 hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1 pl-3 border-l border-slate-800">
                        {sec.widgets.map(w => {
                          const wRes = resolveResponsivePosition(w, device);
                          const wHiddenNow = isHiddenOnDevice(w, device);
                          return (
                          <div key={w.id} className="flex items-center justify-between gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSectionId(sec.id);
                                setSelectedWidgetId(w.id);
                                setActiveTab('extra');
                                setExtraSubTab('inspect');
                                scrollToPreviewSection(sec.id);
                              }}
                              className={`truncate text-left cursor-pointer ${
                                wHiddenNow ? 'opacity-50 line-through' : ''
                              } ${
                                selectedWidgetId === w.id ? 'text-pink-400 font-bold' : 'text-slate-300'
                              }`}
                            >
                              [{w.type}] {w.text?.slice(0, 22) || w.imageAlt || w.id}
                              {wHiddenNow ? ` (${device} OFF)` : ''}
                            </button>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <span className="rounded bg-slate-900 border border-slate-700 px-1 py-0.5 text-[9px] font-mono text-amber-300">
                                Z:{wRes.zIndex ?? 10}
                              </span>
                              <button
                                type="button"
                                title="Send Backward (Z - 1)"
                                onClick={() =>
                                  updateSections(prev =>
                                    prev.map(s =>
                                      s.id === sec.id
                                        ? {
                                            ...s,
                                            widgets: s.widgets.map(item =>
                                              item.id === w.id
                                                ? patchItemForDevice(item, device, {
                                                    zIndex: Math.max(-20, (wRes.zIndex ?? 10) - 1),
                                                  })
                                                : item
                                            ),
                                          }
                                        : s
                                    )
                                  )
                                }
                                className="rounded border border-slate-700 px-1 text-[9px] font-bold text-slate-300 hover:border-sky-400 cursor-pointer"
                              >
                                −
                              </button>
                              <button
                                type="button"
                                title="Bring Forward (Z + 1)"
                                onClick={() =>
                                  updateSections(prev =>
                                    prev.map(s =>
                                      s.id === sec.id
                                        ? {
                                            ...s,
                                            widgets: s.widgets.map(item =>
                                              item.id === w.id
                                                ? patchItemForDevice(item, device, {
                                                    zIndex: Math.min(100, (wRes.zIndex ?? 10) + 1),
                                                  })
                                                : item
                                            ),
                                          }
                                        : s
                                    )
                                  )
                                }
                                className="rounded border border-slate-700 px-1 text-[9px] font-bold text-slate-300 hover:border-pink-400 cursor-pointer"
                              >
                                +
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMoveWidget(sec.id, w.id, 'up')}
                                className="p-0.5 text-slate-400 hover:text-white cursor-pointer"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMoveWidget(sec.id, w.id, 'down')}
                                className="p-0.5 text-slate-400 hover:text-white cursor-pointer"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
              </div>
            )}

            {activeTab === 'global' && (
              <div className="space-y-4">
                <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
                      Editorial 2026 Upgrade
                    </span>
                    <span className="rounded bg-emerald-400/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                      New Preset
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    Apply the upgraded charcoal editorial preset with torn-edge accents, midnight navy standings &amp; crimson stages. Fully editable afterwards.
                  </p>
                  <button
                    type="button"
                    onClick={handleApplyEditorial2026Preset}
                    className="w-full rounded-lg bg-emerald-400 hover:bg-emerald-300 px-3 py-2 text-xs font-extrabold text-slate-950 transition cursor-pointer"
                  >
                    Apply Editorial 2026 Preset
                  </button>
                </div>

                <div className="rounded-xl border border-amber-400/40 bg-gradient-to-br from-rose-950/70 via-slate-900 to-amber-950/40 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                      /public Signature Studio
                    </span>
                    <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                      1-Click
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    Load the exact Sahithyolsav /public layout: Halftone Hero, Concentric Halo Rings, Swinging Artwork, 3-Track Scroll Ribbon &amp; Editorial Exposition.
                  </p>
                  <button
                    type="button"
                    onClick={handleApplyPublicSignaturePreset}
                    className="w-full rounded-lg bg-amber-400 hover:bg-amber-300 px-3 py-2 text-xs font-extrabold text-slate-950 transition cursor-pointer"
                  >
                    Load /public Signature Layout
                  </button>
                </div>

                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                    Theme Presets
                  </p>
                  <div className="space-y-1.5">
                    {CANVA_THEME_TEMPLATES.map(tpl => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() =>
                          commitChange(prev => ({
                            ...prev,
                            navCtaBgColor: '',
                            navCtaTextColor: '',
                            navCtaBorderColor: '',
                            ...tpl.patch,
                          }))
                        }
                        className="w-full flex items-center justify-between rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 hover:border-pink-500 cursor-pointer"
                      >
                        <span className="font-semibold">{tpl.name}</span>
                        <span className="flex gap-1">
                          <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: tpl.patch.primaryColor }} />
                          <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: tpl.patch.secondaryColor }} />
                          <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: tpl.patch.accentColor }} />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                    Color Palette
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['primaryColor', 'Primary'],
                        ['secondaryColor', 'Secondary'],
                        ['accentColor', 'Accent'],
                        ['surfaceColor', 'Background Surface'],
                      ] as const
                    ).map(([field, label]) => (
                      <label key={field} className="block space-y-1">
                        <span className="text-[11px] text-slate-400">{label}</span>
                        <input
                          type="color"
                          value={isValidHexColor(themeState[field]) ? themeState[field] : '#86152C'}
                          onChange={e => {
                            const val = e.target.value;
                            commitChange(prev => ({
                              ...prev,
                              [field]: val,
                              ...(field === 'primaryColor'
                                ? { surfaceColor: deriveSurfaceFromPrimary(val) }
                                : {}),
                            }));
                          }}
                          className="h-8 w-full rounded border border-slate-700 bg-slate-950 cursor-pointer"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {CURATED_COLOR_PRESETS.map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          commitChange(prev => ({
                            ...prev,
                            primaryColor: p.primaryColor,
                            secondaryColor: p.secondaryColor,
                            accentColor: p.accentColor,
                            surfaceColor: p.surfaceColor,
                            navCtaBgColor: '',
                            navCtaTextColor: '',
                            navCtaBorderColor: '',
                          }))
                        }
                        className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[10px] text-slate-300 hover:border-white/40 cursor-pointer"
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    Text, Header &amp; Card Colors
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['textColor', 'Global Text', '#FFF8EE'],
                        ['mutedTextColor', 'Muted Text', '#C5BBAE'],
                        ['sectionHeadingColor', 'Section Headings', '#FFF8EE'],
                        ['sectionBodyColor', 'Section Body', '#D6CEC2'],
                        ['cardBgColor', 'Card Fill', '#230D0F'],
                        ['cardTextColor', 'Card Text', '#FFF8EE'],
                        ['cardBorderColor', 'Card Border', '#FDBF0F'],
                        ['navBgColor', 'Header Bar Fill', themeState.surfaceColor || '#1B090B'],
                        ['navTextColor', 'Header Link Text', '#F2F3E6'],
                        ['navActiveColor', 'Header Active / Date', themeState.accentColor || '#FDBF0F'],
                      ] as const
                    ).map(([field, label, fallbackHex]) => {
                      const val = themeState[field];
                      return (
                        <div key={field} className="space-y-0.5">
                          <div className="flex items-center justify-between text-[10px] text-slate-400">
                            <span className="truncate">{label}</span>
                            {val && (
                              <button
                                type="button"
                                onClick={() => commitChange(prev => ({ ...prev, [field]: '' }))}
                                className="text-rose-400 hover:underline cursor-pointer"
                              >
                                Auto
                              </button>
                            )}
                          </div>
                          <input
                            type="color"
                            value={isValidHexColor(val) ? val : fallbackHex}
                            onChange={e => commitChange(prev => ({ ...prev, [field]: e.target.value }))}
                            className="h-7 w-full rounded border border-slate-700 bg-slate-900 cursor-pointer"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                      Participant Login Icon &amp; Button Style
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        commitChange(prev => ({
                          ...prev,
                          navCtaBgColor: '',
                          navCtaTextColor: '',
                          navCtaBorderColor: '',
                          navCtaStyle: 'solid',
                          navCtaShape: 'default',
                          navCtaDisplay: 'icon-and-label',
                        }))
                      }
                      className="text-[10px] font-semibold text-amber-300 hover:underline cursor-pointer"
                    >
                      Match Theme (Auto)
                    </button>
                  </div>

                  {/* Live 1:1 CTA Preview */}
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-black/35 px-3 py-2">
                    <span className="text-[10px] text-slate-400">Live Header Preview</span>
                    <span
                      className={`inline-flex max-w-full items-center justify-center gap-1.5 min-h-8 ${
                        ctaAppearance.showDesktopLabel ? 'px-3 py-1' : 'w-8 h-8'
                      } ${ctaAppearance.previewShapeClass} font-bold text-[10px] uppercase tracking-[0.12em] leading-snug text-center`}
                      style={ctaAppearance.inlineStyle}
                    >
                      <UserRound className="w-3.5 h-3.5 shrink-0" />
                      {ctaAppearance.showDesktopLabel && <span>{t.participantLogin}</span>}
                    </span>
                  </div>

                  {/* Quick Style Presets */}
                  <div className="space-y-1">
                    <span className="text-[10px] text-slate-400">Quick Presets</span>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          {
                            label: 'Theme Default',
                            patch: { navCtaStyle: 'solid', navCtaBgColor: '', navCtaTextColor: '', navCtaBorderColor: '' },
                          },
                          {
                            label: 'Primary Fill',
                            patch: { navCtaStyle: 'solid', navCtaBgColor: themeState.primaryColor || '#86152C', navCtaTextColor: '', navCtaBorderColor: '' },
                          },
                          {
                            label: 'Accent Gold',
                            patch: { navCtaStyle: 'solid', navCtaBgColor: themeState.accentColor || '#FDBF0F', navCtaTextColor: '', navCtaBorderColor: '' },
                          },
                          {
                            label: 'Outline Accent',
                            patch: { navCtaStyle: 'outline', navCtaBgColor: themeState.accentColor || '#FDBF0F', navCtaTextColor: themeState.accentColor || '#FDBF0F', navCtaBorderColor: themeState.accentColor || '#FDBF0F' },
                          },
                          {
                            label: 'Soft Tint',
                            patch: { navCtaStyle: 'soft', navCtaBgColor: '', navCtaTextColor: '', navCtaBorderColor: '' },
                          },
                          {
                            label: 'Frosted Glass',
                            patch: { navCtaStyle: 'glass', navCtaBgColor: '', navCtaTextColor: '', navCtaBorderColor: '' },
                          },
                        ] as const
                      ).map(preset => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => commitChange(prev => ({ ...prev, ...preset.patch }))}
                          className="rounded border border-slate-700 bg-slate-900 hover:border-sky-400 px-2 py-1 text-[10px] text-slate-200 cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Style Variant, Shape & Display Mode */}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-400">Style</span>
                      <select
                        value={ctaAppearance.styleMode}
                        onChange={e =>
                          commitChange(prev => ({
                            ...prev,
                            navCtaStyle: e.target.value as 'solid' | 'outline' | 'glass' | 'soft',
                          }))
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] text-white"
                      >
                        <option value="solid">Solid Fill</option>
                        <option value="outline">Outline Border</option>
                        <option value="soft">Soft Tint</option>
                        <option value="glass">Frosted Glass</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-400">Shape</span>
                      <select
                        value={ctaAppearance.shapeMode}
                        onChange={e =>
                          commitChange(prev => ({
                            ...prev,
                            navCtaShape: e.target.value as 'default' | 'pill' | 'rounded' | 'square',
                          }))
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] text-white"
                      >
                        <option value="default">Default (Mobile Circle / Desktop Button)</option>
                        <option value="pill">Pill (Full Round)</option>
                        <option value="rounded">Rounded Box</option>
                        <option value="square">Crisp Square</option>
                      </select>
                    </label>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[10px] text-slate-400">Header Display</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          ['icon-and-label', 'Icon + Text'],
                          ['icon-only', 'Icon Only'],
                        ] as const
                      ).map(([modeKey, modeLabel]) => {
                        const active = ctaAppearance.displayMode === modeKey;
                        return (
                          <button
                            key={modeKey}
                            type="button"
                            onClick={() => commitChange(prev => ({ ...prev, navCtaDisplay: modeKey }))}
                            className={`rounded border px-2 py-1.5 text-[10px] font-semibold cursor-pointer ${
                              active
                                ? 'border-sky-400 bg-sky-500/20 text-white'
                                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                            }`}
                          >
                            {modeLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Participant Login Custom Colors */}
                  <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-800">
                    {(
                      [
                        ['navCtaBgColor', 'Fill', ctaAppearance.defaultFillHex],
                        ['navCtaTextColor', 'Icon / Text', ctaAppearance.defaultTextHex],
                        ['navCtaBorderColor', 'Border', ctaAppearance.defaultBorderHex],
                      ] as const
                    ).map(([field, label, fallbackHex]) => {
                      const val = themeState[field];
                      return (
                        <div key={field} className="space-y-0.5">
                          <div className="flex items-center justify-between text-[10px] text-slate-400">
                            <span className="truncate">{label}</span>
                            {val && (
                              <button
                                type="button"
                                onClick={() => commitChange(prev => ({ ...prev, [field]: '' }))}
                                className="text-rose-400 hover:underline cursor-pointer"
                              >
                                Auto
                              </button>
                            )}
                          </div>
                          <input
                            type="color"
                            value={isValidHexColor(val) ? val : fallbackHex}
                            onChange={e => commitChange(prev => ({ ...prev, [field]: e.target.value }))}
                            className="h-7 w-full rounded border border-slate-700 bg-slate-900 cursor-pointer"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {(() => {
                  const idPalette = resolveIdCardPalette(themeState);
                  return (
                    <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                          Participant ID Card Colors
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            commitChange(prev => ({
                              ...prev,
                              idCardPreset: 'match-theme',
                              idCardHeaderColor: '',
                              idCardAccentColor: '',
                              idCardFooterColor: '',
                              idCardBgColor: '',
                            }))
                          }
                          className="text-[10px] font-semibold text-amber-300 hover:underline cursor-pointer"
                        >
                          Match Festival Theme
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-black/35 px-3 py-2">
                        <span className="text-[10px] text-slate-400">74×105mm Badge Preview</span>
                        <div className="flex items-center gap-1.5">
                          <span
                            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold"
                            style={{
                              background: `linear-gradient(180deg, ${idPalette.headerStart}, ${idPalette.headerEnd})`,
                              color: idPalette.headerText,
                            }}
                          >
                            <span>PASS</span>
                            <span style={{ color: idPalette.nameHighlight }}>★</span>
                          </span>
                          <span
                            className="inline-block h-4 w-4 rounded border border-white/20"
                            style={{ backgroundColor: idPalette.cardBg }}
                            title="Card Background"
                          />
                          <span
                            className="inline-block h-4 w-2 rounded"
                            style={{ backgroundColor: idPalette.footerStrip }}
                            title="Footer Strip"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {ID_CARD_COLOR_PRESETS.map(preset => {
                          const active = (themeState.idCardPreset || 'crimson') === preset.id;
                          const swatchHex =
                            preset.id === 'match-theme'
                              ? themeState.primaryColor || preset.headerColor
                              : preset.headerColor;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() =>
                                commitChange(prev => ({
                                  ...prev,
                                  idCardPreset: preset.id,
                                  idCardHeaderColor: '',
                                  idCardAccentColor: '',
                                  idCardFooterColor: '',
                                  idCardBgColor: '',
                                }))
                              }
                              className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[10px] cursor-pointer ${
                                active
                                  ? 'border-rose-400 bg-rose-500/20 text-white font-semibold'
                                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                              }`}
                            >
                              <span
                                className="h-2.5 w-2.5 rounded-full border border-white/20"
                                style={{ backgroundColor: swatchHex }}
                              />
                              <span>{preset.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800">
                        {(
                          [
                            ['idCardHeaderColor', 'ID Header', idPalette.headerStart],
                            ['idCardAccentColor', 'ID Name / Star', idPalette.nameHighlight],
                            ['idCardFooterColor', 'ID Footer Strip', idPalette.footerStrip],
                            ['idCardBgColor', 'ID Card Base', idPalette.cardBg],
                          ] as const
                        ).map(([field, label, fallbackHex]) => {
                          const val = themeState[field];
                          return (
                            <div key={field} className="space-y-0.5">
                              <div className="flex items-center justify-between text-[10px] text-slate-400">
                                <span className="truncate">{label}</span>
                                {val && (
                                  <button
                                    type="button"
                                    onClick={() => commitChange(prev => ({ ...prev, [field]: '' }))}
                                    className="text-rose-400 hover:underline cursor-pointer"
                                  >
                                    Auto
                                  </button>
                                )}
                              </div>
                              <input
                                type="color"
                                value={isValidHexColor(val) ? val : fallbackHex}
                                onChange={e =>
                                  commitChange(prev => ({
                                    ...prev,
                                    idCardPreset: 'custom',
                                    [field]: e.target.value,
                                  }))
                                }
                                className="h-7 w-full rounded border border-slate-700 bg-slate-900 cursor-pointer"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                    Global Font Family &amp; Typography
                  </p>
                  {renderHeaderFooterBrandCard()}

                  <div className="rounded-lg border border-amber-400/35 bg-amber-500/10 p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-amber-300">
                        Global Public Site Font Family
                      </span>
                      <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-200">
                        All Pages
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-300 leading-relaxed">
                      Applies across Home, Directory, Championship, Gallery, Scorecard, Headings, Body, and Buttons.
                    </p>
                    <FestivalFontPicker
                      variant="dark"
                      testId="global-font-picker"
                      label=""
                      previewLabel="Global Font Preview"
                      value={themeState.fontFamily || themeState.bodyFont || 'Sora'}
                      previewName={`${themeState.festivalName || 'Festival'} — Results & Showcase`}
                      onChange={font =>
                        commitChange(prev => ({
                          ...prev,
                          fontFamily: font,
                          bodyFont: font,
                          headingFont: font,
                        }))
                      }
                    />
                    <button
                      type="button"
                      onClick={() =>
                        commitChange(prev => {
                          const globalFont = prev.fontFamily || prev.bodyFont || DEFAULT_FESTIVAL_NAME_FONT;
                          return {
                            ...prev,
                            festivalNameFont: globalFont,
                            headingFont: globalFont,
                            bodyFont: globalFont,
                            fontFamily: globalFont,
                            ...(prev.themeExposition
                              ? {
                                  themeExposition: {
                                    ...prev.themeExposition,
                                    headingFont: '',
                                    bodyFont: '',
                                  },
                                }
                              : {}),
                          };
                        })
                      }
                      className="w-full rounded border border-amber-400/40 bg-slate-900 hover:bg-slate-800 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                    >
                      Apply Global Font to Festival Title &amp; Section 2 Too
                    </button>
                  </div>

                  <FestivalFontPicker
                    variant="dark"
                    testId="festival-font-picker"
                    label="Festival Name / Hero Title Font"
                    previewLabel="Title Preview"
                    value={themeState.festivalNameFont || DEFAULT_FESTIVAL_NAME_FONT}
                    previewName={themeState.festivalName || 'Festival'}
                    onChange={font => commitChange(prev => ({ ...prev, festivalNameFont: font }))}
                  />
                  <FestivalFontPicker
                    variant="dark"
                    testId="heading-font-picker"
                    label="Global Headings Font"
                    previewLabel="Heading Preview"
                    value={themeState.headingFont || DEFAULT_FESTIVAL_NAME_FONT}
                    previewName={themeState.themeExposition?.heading || 'Official Showcase'}
                    onChange={font => commitChange(prev => ({ ...prev, headingFont: font }))}
                  />
                  <FestivalFontPicker
                    variant="dark"
                    testId="body-font-picker"
                    label="Global Body & UI Font"
                    previewLabel="Body Preview"
                    value={themeState.bodyFont || 'Sora'}
                    previewName={themeState.heroBannerText || 'Welcome to the Official Portal'}
                    onChange={font => commitChange(prev => ({ ...prev, bodyFont: font, fontFamily: font }))}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-400">Container Mode</span>
                    <select
                      value={themeState.containerMode || 'full-bleed'}
                      onChange={e =>
                        commitChange(prev => ({
                          ...prev,
                          containerMode: e.target.value as PublicThemeSettings['containerMode'],
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                    >
                      <option value="full-bleed">Full Width</option>
                      <option value="boxed">Boxed</option>
                      <option value="floating">Floating</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-400">Hero Alignment</span>
                    <select
                      value={themeState.heroLayout || 'split'}
                      onChange={e =>
                        commitChange(prev => ({
                          ...prev,
                          heroLayout: e.target.value as PublicThemeSettings['heroLayout'],
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                    >
                      <option value="split">Split Stage</option>
                      <option value="centered">Centered</option>
                      <option value="compact">Compact</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-400">Header / Nav Style</span>
                    <select
                      value={themeState.navStyle || 'solid'}
                      onChange={e =>
                        commitChange(prev => ({
                          ...prev,
                          navStyle: e.target.value as PublicThemeSettings['navStyle'],
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                    >
                      <option value="solid">Sticky Solid Bar</option>
                      <option value="transparent-overlay">Transparent Hero Overlay</option>
                      <option value="glass">Frosted Glass Sticky</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-400">Gallery Layout</span>
                    <select
                      value={themeState.galleryLayout || 'grid'}
                      onChange={e =>
                        commitChange(prev => ({
                          ...prev,
                          galleryLayout: e.target.value as 'grid' | 'masonry',
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                    >
                      <option value="grid">Standard Showcase Card</option>
                      <option value="masonry">Masonry Photo Strip</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-400">Background Style</span>
                    <select
                      value={themeState.backgroundStyle || 'clean-white'}
                      onChange={e =>
                        commitChange(prev => ({
                          ...prev,
                          backgroundStyle: e.target.value as PublicThemeSettings['backgroundStyle'],
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                    >
                      <option value="clean-white">Crisp Classic</option>
                      <option value="subtle-pattern">Subtle Halftone Dots</option>
                      <option value="festive-aurora">Festive Aurora</option>
                      <option value="gradient-mesh">Gradient Mesh</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-400">Card Style</span>
                    <select
                      value={themeState.cardStyle || 'elevated'}
                      onChange={e =>
                        commitChange(prev => ({
                          ...prev,
                          cardStyle: e.target.value as PublicThemeSettings['cardStyle'],
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                    >
                      <option value="elevated">Elevated</option>
                      <option value="glassmorphism">Glassmorphism</option>
                      <option value="bordered">Sharp Bordered</option>
                      <option value="minimal">Minimal Flat</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-400">Corner Radius</span>
                    <select
                      value={themeState.containerRadius || 'rounded'}
                      onChange={e =>
                        commitChange(prev => ({
                          ...prev,
                          containerRadius: e.target.value as PublicThemeSettings['containerRadius'],
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                    >
                      <option value="sharp">Sharp</option>
                      <option value="rounded">Rounded</option>
                      <option value="pill">Pill</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-400">Border Style</span>
                    <select
                      value={themeState.containerBorderStyle || 'accent'}
                      onChange={e =>
                        commitChange(prev => ({
                          ...prev,
                          containerBorderStyle: e.target.value as PublicThemeSettings['containerBorderStyle'],
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                    >
                      <option value="accent">Accent Highlight</option>
                      <option value="subtle">Subtle Neutral</option>
                      <option value="none">Borderless</option>
                    </select>
                  </label>
                </div>

                <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                      Per-Section Atmosphere &amp; Labels
                    </p>
                    <select
                      value={selectedSectionStyleKey}
                      onChange={e =>
                        setSelectedSectionStyleKey(
                          e.target.value as typeof selectedSectionStyleKey
                        )
                      }
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-white"
                    >
                      <option value="championship">Standings Console</option>
                      <option value="results">Results Gazette</option>
                      <option value="stages">Stages Showcase</option>
                      <option value="schedule">Schedule</option>
                      <option value="topScorers">Top Scorers</option>
                      <option value="gallery">Gallery &amp; Posters</option>
                      <option value="directory">Directory Banner</option>
                    </select>
                  </div>
                  {(() => {
                    const secStyle = themeState.sectionStyles?.[selectedSectionStyleKey] || {};
                    const updateSecStyle = (patch: Record<string, string>) =>
                      commitChange(prev => ({
                        ...prev,
                        sectionStyles: {
                          ...(prev.sectionStyles || {}),
                          [selectedSectionStyleKey]: {
                            ...(prev.sectionStyles?.[selectedSectionStyleKey] || {}),
                            ...patch,
                          },
                        },
                      }));
                    return (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          {(
                            [
                              ['backgroundColor', 'BG Start', '#1B223C'],
                              ['gradientEndColor', 'BG Gradient End', '#111629'],
                              ['textColor', 'Heading / Text', '#FFF8EE'],
                              ['accentColor', 'Accent Highlight', themeState.accentColor || '#FDBF0F'],
                            ] as const
                          ).map(([f, lbl, defHex]) => (
                            <div key={f} className="space-y-0.5">
                              <div className="flex items-center justify-between text-[10px] text-slate-400">
                                <span>{lbl}</span>
                                {secStyle[f] && (
                                  <button
                                    type="button"
                                    onClick={() => updateSecStyle({ [f]: '' })}
                                    className="text-rose-400 hover:underline cursor-pointer"
                                  >
                                    Reset
                                  </button>
                                )}
                              </div>
                              <input
                                type="color"
                                value={isValidHexColor(secStyle[f]) ? secStyle[f] : defHex}
                                onChange={e => updateSecStyle({ [f]: e.target.value })}
                                className="h-7 w-full rounded border border-slate-700 bg-slate-900 cursor-pointer"
                              />
                            </div>
                          ))}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            maxLength={80}
                            value={secStyle.eyebrow || ''}
                            onChange={e => updateSecStyle({ eyebrow: e.target.value })}
                            placeholder="Custom eyebrow..."
                            className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                          />
                          <input
                            type="text"
                            maxLength={120}
                            value={secStyle.heading || ''}
                            onChange={e => updateSecStyle({ heading: e.target.value })}
                            placeholder="Custom heading..."
                            className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                          />
                        </div>
                      </div>
                    );
                  })()}
                </div>

                <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                    Section Display Order
                  </p>
                  {(() => {
                    const baseOrder = ['schedule', 'stages', 'topScorers', 'gallery'] as const;
                    const savedOrder = (themeState.sectionOrder || []).filter(
                      (k): k is (typeof baseOrder)[number] => (baseOrder as readonly string[]).includes(k)
                    );
                    const ordered = [...savedOrder, ...baseOrder.filter(k => !savedOrder.includes(k))];
                    const moveOrder = (idx: number, dir: -1 | 1) => {
                      const nextIdx = idx + dir;
                      if (nextIdx < 0 || nextIdx >= ordered.length) return;
                      const copy = [...ordered];
                      [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
                      commitChange(prev => ({ ...prev, sectionOrder: copy }));
                    };
                    return (
                      <div className="space-y-1.5">
                        {ordered.map((key, idx) => (
                          <div
                            key={key}
                            className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="font-semibold text-slate-200">{PUBLIC_SECTION_LABELS[key].title}</span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveOrder(idx, -1)}
                                className="rounded p-0.5 text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer"
                                title="Move Up"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === ordered.length - 1}
                                onClick={() => moveOrder(idx, 1)}
                                className="rounded p-0.5 text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer"
                                title="Move Down"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                      Themed Stages Copy
                    </p>
                    <span className="text-[10px] text-slate-400">{festivalStages.length} Stages</span>
                  </div>
                  {festivalStages.length === 0 ? (
                    <p className="text-[10px] text-slate-400 leading-relaxed">
                      Add stages under Admin &rarr; Schedule/Stages to set custom editorial subtitles &amp; descriptions here.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {festivalStages.map((stage, idx) => {
                        const detail = themeState.stageDescriptions?.[stage.id] || {};
                        const updateStageDetail = (patch: { subtitle?: string; description?: string }) =>
                          commitChange(prev => ({
                            ...prev,
                            stageDescriptions: {
                              ...(prev.stageDescriptions || {}),
                              [stage.id]: {
                                ...(prev.stageDescriptions?.[stage.id] || {}),
                                ...patch,
                              },
                            },
                          }));
                        return (
                          <div key={stage.id} className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 space-y-1.5">
                            <p className="text-[11px] font-bold text-amber-300">
                              {String(idx + 1).padStart(2, '0')} · {stage.name}
                            </p>
                            <input
                              type="text"
                              maxLength={100}
                              value={detail.subtitle || ''}
                              onChange={e => updateStageDetail({ subtitle: e.target.value })}
                              placeholder="Stage subtitle (e.g. The Origin)"
                              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white"
                            />
                            <textarea
                              rows={2}
                              maxLength={400}
                              value={detail.description || ''}
                              onChange={e => updateStageDetail({ description: e.target.value })}
                              placeholder="Editorial description for this stage..."
                              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {renderCustomNavLinksEditor(
                  'headerCustomLinks',
                  'Header Custom Navigation Links',
                  'text-sky-300',
                  'Up to 6 custom links added alongside built-in Header links & Mobile More menu.'
                )}

                <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    Footer Colors, Organizer Note &amp; Copyright
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['footerBgColor', 'Footer BG', '#120507'],
                        ['footerTextColor', 'Footer Text', '#F2F3E6'],
                        ['footerAccentColor', 'Footer Accent', themeState.accentColor || '#FDBF0F'],
                      ] as const
                    ).map(([field, label, defHex]) => (
                      <div key={field} className="space-y-0.5">
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span className="truncate">{label}</span>
                          {themeState[field] && (
                            <button
                              type="button"
                              onClick={() => commitChange(prev => ({ ...prev, [field]: '' }))}
                              className="text-rose-400 hover:underline cursor-pointer"
                            >
                              Auto
                            </button>
                          )}
                        </div>
                        <input
                          type="color"
                          value={isValidHexColor(themeState[field]) ? themeState[field] : defHex}
                          onChange={e => commitChange(prev => ({ ...prev, [field]: e.target.value }))}
                          className="h-7 w-full rounded border border-slate-700 bg-slate-900 cursor-pointer"
                        />
                      </div>
                    ))}
                  </div>
                  <input
                    type="text"
                    maxLength={240}
                    value={themeState.footerOrganizerNote || ''}
                    onChange={e => commitChange(prev => ({ ...prev, footerOrganizerNote: e.target.value }))}
                    placeholder="Organizer bio / venue address shown in footer..."
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] text-white"
                  />
                  <div className="space-y-1">
                    <label className="block text-[10px] text-slate-400">
                      Footer Copyright Text (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      value={themeState.footerCopyrightText || ''}
                      onChange={e => commitChange(prev => ({ ...prev, footerCopyrightText: e.target.value }))}
                      placeholder={`© ${new Date().getFullYear()} ${localized.festivalName || 'Festival'}. All rights reserved.`}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] text-white"
                    />
                  </div>
                </div>

                {renderCustomNavLinksEditor(
                  'footerCustomLinks',
                  'Footer Custom Links',
                  'text-amber-300',
                  'Up to 6 custom links shown under Footer Explore links.'
                )}

                <div className="space-y-2 border-t border-slate-800 pt-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Default Public Language
                    </span>
                    <select
                      value={themeState.defaultLocale || 'en'}
                      onChange={e => {
                        const nextLoc = e.target.value as FestivalLocale;
                        setCanvasLocale(nextLoc);
                        commitChange(prev => ({
                          ...prev,
                          defaultLocale: nextLoc,
                          enabledLocales: Array.from(new Set([nextLoc, ...(prev.enabledLocales || ['en'])])),
                        }));
                      }}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                    >
                      {SUPPORTED_FESTIVAL_LOCALES.map(loc => (
                        <option key={loc} value={loc}>
                          {FESTIVAL_LOCALE_META[loc].label} ({FESTIVAL_LOCALE_META[loc].nativeLabel})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Location / Venue
                    </span>
                    <input
                      type="text"
                      maxLength={150}
                      value={themeState.location || ''}
                      onChange={e => commitChange(prev => ({ ...prev, location: e.target.value }))}
                      placeholder="e.g. Vavoor, Malappuram, Kerala"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                    />
                  </label>
                </div>

                {/* Hero Showcase & Section 2 Content are dedicated tabs: 1. Hero and 2. Content */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 flex items-center justify-between gap-2 text-[11px] text-slate-300">
                  <span>Edit Hero BG &amp; Text in <strong>1. Hero</strong> or Section 2 in <strong>2. Content</strong>.</span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('hero')}
                    className="shrink-0 rounded bg-slate-800 hover:bg-slate-700 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                  >
                    Go to Hero
                  </button>
                </div>

                <div className="space-y-2.5 border-t border-slate-800 pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                      Footer Social Links (ON/OFF &amp; URL)
                    </p>
                  </div>
                  <p className="text-[10px] text-slate-400">
                    Enable or turn off Instagram, YouTube, Facebook &amp; X and set your custom link for each icon.
                  </p>
                  <div className="space-y-2">
                    {SOCIAL_PLATFORM_META.map(meta => {
                      const isLegacy = Boolean(festival?.isLegacyRoot);
                      const entry = themeState.socialLinks?.[meta.id];
                      const isEnabled =
                        entry?.enabled !== undefined
                          ? Boolean(entry.enabled)
                          : isLegacy && Boolean(meta.legacyDefaultUrl);
                      const currentUrl =
                        entry?.url !== undefined
                          ? entry.url
                          : isLegacy
                            ? meta.legacyDefaultUrl || ''
                            : '';

                      return (
                        <div
                          key={meta.id}
                          className={`rounded-lg border border-slate-800 bg-slate-950/70 p-2 space-y-1.5 transition ${
                            isEnabled ? '' : 'opacity-65'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isEnabled}
                                onChange={e =>
                                  updateSocialLink(meta.id, {
                                    enabled: e.target.checked,
                                    ...(entry?.url === undefined && isLegacy && meta.legacyDefaultUrl
                                      ? { url: meta.legacyDefaultUrl }
                                      : {}),
                                  })
                                }
                                className="h-3.5 w-3.5 accent-amber-400 cursor-pointer"
                              />
                              <SocialPlatformIcon platform={meta.id} className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                              <span className="text-[11px] font-bold text-slate-200">{meta.label}</span>
                            </label>
                            <div className="flex items-center gap-2">
                              {currentUrl && (
                                <button
                                  type="button"
                                  onClick={() => updateSocialLink(meta.id, { url: '', enabled: false })}
                                  className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                                >
                                  Clear
                                </button>
                              )}
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                  isEnabled
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {isEnabled ? 'ON' : 'OFF'}
                              </span>
                            </div>
                          </div>

                          <input
                            type="url"
                            value={currentUrl}
                            onChange={e => {
                              const nextUrl = e.target.value;
                              updateSocialLink(meta.id, {
                                url: nextUrl,
                                enabled:
                                  entry?.enabled !== undefined
                                    ? entry.enabled
                                    : Boolean(nextUrl.trim()),
                              });
                            }}
                            placeholder={meta.placeholder}
                            className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white placeholder:text-slate-500"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-3 border-t border-slate-800 pt-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                        Public Sub-Pages &amp; Navigation (ON/OFF)
                      </p>
                      <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-300">
                        Pages
                      </span>
                    </div>
                    <p className="text-[10px] leading-relaxed text-slate-400">
                      Turning a page <strong className="text-slate-200">OFF</strong> disables its direct URL route and removes its Header/Footer links — independently from Home sections below.
                    </p>
                    <div className="space-y-2">
                      {PUBLIC_PAGE_KEYS.map(pageKey => {
                        const meta = PUBLIC_PAGE_LABELS[pageKey];
                        const previewTarget: PreviewPageKey =
                          pageKey === 'results'
                            ? 'directory'
                            : pageKey === 'championship'
                              ? 'championship'
                              : pageKey === 'schedule'
                                ? 'schedule'
                                : pageKey === 'gallery'
                                  ? 'gallery'
                                  : 'participant-login';
                        return renderVisibilityToggleCard({
                          itemKey: `page-${pageKey}`,
                          title: meta.title,
                          isOn: publicPages[pageKey],
                          scopeBadge: meta.routeHint,
                          badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
                          targetSummary: meta.description,
                          whenOffText: meta.whenOffText,
                          previewTarget,
                          onToggle: checked =>
                            commitChange(prev => ({
                              ...prev,
                              publicPages: {
                                ...(prev.publicPages || {}),
                                [pageKey]: checked,
                              },
                              ...(pageKey === 'championship'
                                ? {
                                    publicSections: {
                                      ...(prev.publicSections || {}),
                                      championship: prev.publicSections?.championship ?? publicSections.championship,
                                    },
                                  }
                                : {}),
                            })),
                        });
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-slate-800 pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                        Home Page Sections (ON/OFF)
                      </p>
                      <span className="rounded bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 text-[9px] font-bold uppercase text-sky-300">
                        Home Only
                      </span>
                    </div>
                    <p className="text-[10px] leading-relaxed text-slate-400">
                      Controls blocks rendered on the <strong className="text-slate-200">Home page</strong> only. Sub-pages above stay accessible unless turned OFF above.
                    </p>
                    <div className="space-y-2">
                      {PUBLIC_SECTION_KEYS.map(key => {
                        const meta = PUBLIC_SECTION_LABELS[key];
                        const badgeClass =
                          meta.scopeKind === 'feature'
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                            : 'bg-sky-500/15 text-sky-300 border-sky-500/35';
                        return renderVisibilityToggleCard({
                          itemKey: `section-${key}`,
                          title: meta.title,
                          isOn: publicSections[key],
                          scopeBadge: meta.scopeBadge,
                          badgeClass,
                          targetSummary: meta.targetSummary,
                          whenOffText: meta.whenOffText,
                          previewTarget: key === 'posters' ? 'competition' : null,
                          onToggle: checked =>
                            commitChange(prev => ({
                              ...prev,
                              publicSections: {
                                ...(prev.publicSections || {}),
                                [key]: checked,
                              },
                              ...(key === 'championship'
                                ? {
                                    showHouseChampionshipLeaderboard: checked,
                                    publicPages: {
                                      ...(prev.publicPages || {}),
                                      championship: prev.publicPages?.championship ?? publicPages.championship,
                                    },
                                  }
                                : {}),
                            })),
                        });
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Right/Center Elementor Interactive Live Stage */}
        <main
          className="flex-1 min-h-0 overflow-y-auto overflow-x-auto bg-[#070B14] p-4 sm:p-6 space-y-4"
          onClick={() => {
            setSelectedSectionId(null);
            setSelectedWidgetId(null);
          }}
          style={{
            backgroundImage: 'radial-gradient(rgba(148, 163, 184, 0.15) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        >
          {/* Explicit Public Pages & Sub-Pages Preview Switcher */}
          {(() => {
            const baseScopePath = festival?.isLegacyRoot ? '' : `/${encodeURIComponent(festival?.slug || festivalId)}`;
            const previewPages: Array<{
              key: PreviewPageKey;
              label: string;
              href: string;
              pageKey?: PublicPageKey;
              isHome?: boolean;
            }> = [
              { key: 'home', label: 'Home (Canvas)', href: baseScopePath || '/public', isHome: true },
              {
                key: 'directory',
                label: 'Results Page',
                href: `${baseScopePath || '/public'}/directory`,
                pageKey: 'results',
              },
              {
                key: 'championship',
                label: 'Team Points Page',
                href: `${baseScopePath || '/public'}/championship`,
                pageKey: 'championship',
              },
              {
                key: 'schedule',
                label: 'Schedule Page',
                href: `${baseScopePath || '/public'}/schedule`,
                pageKey: 'schedule',
              },
              {
                key: 'gallery',
                label: 'Gallery Page',
                href: `${baseScopePath}/gallery`,
                pageKey: 'gallery',
              },
              {
                key: 'competition',
                label: 'Scorecard Page',
                href: `${baseScopePath || '/public'}/directory`,
                pageKey: 'results',
              },
              {
                key: 'participant-login',
                label: 'Participant Login',
                href: `${baseScopePath}/participant/login`,
                pageKey: 'participantLogin',
              },
            ];
            const activeMeta = previewPages.find(p => p.key === previewPage) || previewPages[0];
            return (
              <div
                onClick={e => e.stopPropagation()}
                className="mx-auto max-w-[1120px] rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
                    Pages:
                  </span>
                  {previewPages.map(pageItem => {
                    const active = previewPage === pageItem.key;
                    const pageOff = pageItem.pageKey ? !publicPages[pageItem.pageKey] : false;
                    return (
                      <button
                        key={pageItem.key}
                        type="button"
                        onClick={() => setPreviewPage(pageItem.key)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition ${
                          active
                            ? 'border-pink-500 bg-pink-600/20 text-white'
                            : 'border-slate-700/80 bg-slate-950/70 text-slate-300 hover:border-slate-500 hover:text-white'
                        }`}
                      >
                        <span>{pageItem.label}</span>
                        {pageItem.pageKey && (
                          <span
                            className={`rounded px-1 py-0.2 text-[8px] font-bold uppercase ${
                              pageOff
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {pageOff ? 'OFF' : 'ON'}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <Link
                  href={activeMeta.href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-[11px] font-semibold text-amber-300 shrink-0"
                >
                  <span>Open Live {activeMeta.label.replace(' (Canvas)', '')}</span>
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
            );
          })()}

          <div
            dir={dir}
            lang={canvasLocale}
            style={{
              ...cssVars,
              width: device === 'mobile' ? '375px' : device === 'tablet' ? '768px' : '100%',
              maxWidth: '1120px',
              backgroundColor: themeState.surfaceColor || '#1B090B',
              color: themeState.textColor || '#FFF8EE',
              '--festival-name-font': festivalNameFontFamily(
                themeState.festivalNameFont || DEFAULT_FESTIVAL_NAME_FONT
              ),
              '--fest-heading-font': resolveGoogleFontFamily(
                themeState.headingFont || themeState.festivalNameFont,
                festivalNameFontFamily(themeState.festivalNameFont || DEFAULT_FESTIVAL_NAME_FONT)
              ),
              '--fest-body-font': resolveGoogleFontFamily(themeState.bodyFont || themeState.fontFamily, '"Sora", sans-serif'),
              fontFamily: resolveGoogleFontFamily(themeState.bodyFont || themeState.fontFamily, '"Sora", sans-serif'),
            } as React.CSSProperties}
            className={`public-experience public-bg--${themeState.backgroundStyle || 'clean-white'} public-card--${themeState.cardStyle || 'elevated'} mx-auto rounded-2xl border border-slate-700/80 shadow-2xl overflow-x-clip text-white`}
          >
            {/* Header Bar Preview */}
            <div
              className={`border-b border-white/15 px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 ${
                themeState.navStyle === 'glass' || themeState.navStyle === 'transparent-overlay'
                  ? 'backdrop-blur-md'
                  : ''
              }`}
              style={{
                backgroundColor:
                  themeState.navBgColor?.trim() ||
                  (themeState.navStyle === 'transparent-overlay'
                    ? 'rgba(0,0,0,0.28)'
                    : themeState.navStyle === 'glass'
                      ? 'rgba(15, 23, 42, 0.55)'
                      : 'rgba(0, 0, 0, 0.45)'),
                color: themeState.navTextColor?.trim() || '#FFF8EE',
              }}
            >
              {headerBrandWordmarkUrl ? (
                <img
                  src={headerBrandWordmarkUrl}
                  alt={localized.festivalName || 'Festival'}
                  style={{ height: `${brandWordmarkHeight}px` }}
                  className="w-auto max-w-[240px] object-contain object-left"
                />
              ) : (
                <span className="font-brand festival-name text-base sm:text-lg font-extrabold uppercase tracking-wider truncate">
                  {localized.festivalName || 'Festival'}
                </span>
              )}
              <div className="flex items-center gap-1.5 text-[11px] shrink-0">
                <span className="hidden xl:inline rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] uppercase opacity-75">
                  {device}
                </span>
                {(
                  [
                    ['home', t.navHome, true],
                    ['directory', t.navDirectory, publicPages.results],
                    ['championship', t.navChampionship, publicPages.championship],
                    ['schedule', t.navSchedule, publicPages.schedule],
                    ['gallery', t.navGallery, publicPages.gallery],
                  ] as const
                )
                  .filter(([, , visible]) => visible)
                  .map(([pKey, pLabel]) => {
                    const isAct = previewPage === pKey || (previewPage === 'competition' && pKey === 'directory');
                    return (
                      <button
                        key={pKey}
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setPreviewPage(pKey);
                        }}
                        className={`hidden md:inline-block rounded px-2 py-1 text-[10px] font-bold uppercase tracking-wider cursor-pointer transition ${
                          isAct ? '' : 'opacity-75 hover:opacity-100'
                        }`}
                        style={
                          isAct
                            ? {
                                backgroundColor: themeState.navActiveColor?.trim() || themeState.accentColor,
                                color: 'var(--fest-on-accent, #1A080B)',
                              }
                            : undefined
                        }
                      >
                        {pLabel}
                      </button>
                    );
                  })}
                {(themeState.headerCustomLinks || [])
                  .filter(item => item.label?.trim() && item.href?.trim())
                  .map((item, idx) => (
                    <span
                      key={item.id || `hdr-preview-${idx}`}
                      className="hidden md:inline-block rounded px-2 py-1 text-[10px] font-bold uppercase tracking-wider opacity-80"
                    >
                      {item.label.trim()}
                    </span>
                  ))}
                {publicPages.participantLogin && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      setActiveTab('global');
                      setPreviewPage('participant-login');
                    }}
                    title={`${t.participantLogin} (Click to customize)`}
                    className={`inline-flex items-center justify-center gap-1.5 min-h-8 ${
                      ctaAppearance.showDesktopLabel && device !== 'mobile' ? 'px-3 py-1' : 'w-8 h-8'
                    } ${
                      device === 'mobile' && ctaAppearance.shapeMode === 'default'
                        ? 'rounded-full'
                        : ctaAppearance.previewShapeClass
                    } font-bold text-[10px] uppercase tracking-[0.12em] shadow-sm cursor-pointer transition-transform hover:scale-[1.03] shrink-0`}
                    style={ctaAppearance.inlineStyle}
                  >
                    <UserRound className="w-3.5 h-3.5 shrink-0" />
                    {ctaAppearance.showDesktopLabel && device !== 'mobile' && (
                      <span>{t.participantLogin}</span>
                    )}
                  </button>
                )}
              </div>
            </div>

            {previewPage !== 'home' ? (() => {
              const togglePageKeyForPreview: PublicPageKey | null =
                previewPage === 'directory' || previewPage === 'competition'
                  ? 'results'
                  : previewPage === 'championship'
                    ? 'championship'
                    : previewPage === 'schedule'
                      ? 'schedule'
                      : previewPage === 'gallery'
                        ? 'gallery'
                        : previewPage === 'participant-login'
                          ? 'participantLogin'
                          : null;
              const isPageOff = togglePageKeyForPreview ? !publicPages[togglePageKeyForPreview] : false;
              const pageInfoMap: Record<Exclude<PreviewPageKey, 'home'>, { kicker: string; title: string; subtitle: string }> = {
                directory: {
                  kicker: 'Published Results Page (/directory)',
                  title: 'Results',
                  subtitle: `Live theme colors, headings font, cards & poster controls for ${localized.festivalName || 'your festival'}.`,
                },
                championship: {
                  kicker: 'Team Points Page (/championship)',
                  title: 'Team points.',
                  subtitle: 'Oversized gradient heading, 3-card podium & team standings ledger styled with your theme.',
                },
                schedule: {
                  kicker: 'Schedule Page (/schedule)',
                  title: 'Programme',
                  subtitle: 'Stages, Programs, and Competitions timetable inheriting your theme cards, colors & typography.',
                },
                gallery: {
                  kicker: 'Gallery Page (/gallery)',
                  title: 'In Pictures',
                  subtitle: 'Album chips, masonry gallery tiles & lightbox viewer inheriting your theme palette & fonts.',
                },
                competition: {
                  kicker: 'Competition Scorecard Page (/competition/[id])',
                  title: 'Scorecard Detail',
                  subtitle: 'Top-3 winner spotlight, full rank register & official poster download controls.',
                },
                'participant-login': {
                  kicker: 'Participant Portal Access (/participant/login)',
                  title: `Sign in to your ${localized.festivalName || 'festival'}`,
                  subtitle: 'Editorial centered card + shared Header & Footer using your Global Colors, Headings Font & Body Font.',
                },
              };
              const info = pageInfoMap[previewPage];
              return (
                <div className="p-6 sm:p-10 space-y-6" onClick={e => e.stopPropagation()}>
                  {isPageOff && togglePageKeyForPreview && (
                    <div className="rounded-xl border border-rose-500/45 bg-rose-950/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <span className="text-rose-200">
                        <strong>{PUBLIC_PAGE_LABELS[togglePageKeyForPreview].title}</strong> is currently <strong>OFF</strong> — this sub-page and its nav links are disabled on the public site.
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          commitChange(prev => ({
                            ...prev,
                            publicPages: {
                              ...(prev.publicPages || {}),
                              [togglePageKeyForPreview]: true,
                            },
                          }))
                        }
                        className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                      >
                        Turn ON
                      </button>
                    </div>
                  )}

                  <header className="space-y-2 border-b pb-5" style={{ borderColor: 'rgba(var(--fest-text-rgb, 244, 239, 230), 0.14)' }}>
                    <span className="fest-kicker block">{info.kicker}</span>
                    <h1
                      className="text-3xl sm:text-4xl font-extrabold tracking-tight"
                      style={{ color: 'var(--fest-section-heading, var(--fest-text, #F4EFE6))' }}
                    >
                      {info.title}
                    </h1>
                    <p className="text-xs sm:text-sm" style={{ color: 'var(--fest-text-muted, #BDB4A6)' }}>
                      {info.subtitle}
                    </p>
                  </header>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div
                      className="rounded-xl border p-5 space-y-3"
                      style={{
                        backgroundColor: 'var(--fest-card, #272320)',
                        color: 'var(--fest-card-text, var(--fest-text, #F4EFE6))',
                        borderColor: 'var(--fest-container-border, rgba(255,255,255,0.12))',
                      }}
                    >
                      <span className="fest-kicker block">Sample Card Surface</span>
                      <h3 className="text-lg font-bold">
                        {previewPage === 'participant-login' ? 'Chest Number & Date of Birth' : 'Sample Published Item'}
                      </h3>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--fest-text-muted, #BDB4A6)' }}>
                        All headings use <strong>Global Headings Font</strong>, body labels use <strong>Global Body Font</strong>, and colors come from your Palette &amp; Text/Card Color pickers.
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <span
                          className="rounded px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wider"
                          style={{
                            backgroundColor: 'var(--fest-secondary, #C63D2F)',
                            color: 'var(--fest-on-secondary, #FFFDF8)',
                          }}
                        >
                          Primary Action
                        </span>
                        <span
                          className="rounded px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wider"
                          style={{
                            backgroundColor: 'var(--fest-accent, #E6B450)',
                            color: 'var(--fest-on-accent, #1E1B19)',
                          }}
                        >
                          Accent Pill
                        </span>
                      </div>
                    </div>

                    <div
                      className="rounded-xl border p-5 space-y-3"
                      style={{
                        backgroundColor: 'var(--fest-card, #272320)',
                        color: 'var(--fest-card-text, var(--fest-text, #F4EFE6))',
                        borderColor: 'var(--fest-container-border, rgba(255,255,255,0.12))',
                      }}
                    >
                      <span className="fest-kicker block">Editing Controls</span>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--fest-text-muted, #BDB4A6)' }}>
                        Use the <strong>Global</strong> tab on the left to customize Surface, Primary, Secondary, Accent, Text, Card Fill, Header/Footer Colors, and Global Fonts — then click <strong>Publish</strong>.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveTab('global')}
                          className="rounded-lg border px-3 py-1.5 text-[11px] font-bold cursor-pointer"
                          style={{
                            borderColor: 'var(--fest-accent, #E6B450)',
                            color: 'var(--fest-accent, #E6B450)',
                          }}
                        >
                          Edit Colors &amp; Fonts
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewPage('home')}
                          className="rounded-lg border border-white/15 px-3 py-1.5 text-[11px] font-semibold opacity-80 hover:opacity-100 cursor-pointer"
                        >
                          Back to Home Canvas
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })() : (
              <>
            {/* ABOVE-HERO PLACEMENT (Only shown when extra above-hero sections exist) */}
            {renderCanvasPlacement('above-hero')}

            {/* SECTION 1: HERO STAGE */}
            {publicSections.hero && (() => {
              const backdrop = themeState.heroBackdropStyle || (festival?.isLegacyRoot ? 'halftone' : 'gradient');
              const isHalftone = backdrop === 'halftone';
              const isCustomBg = backdrop === 'custom-image' && Boolean(themeState.heroBackgroundImageUrl);
              const showHalo = themeState.heroShowHalo ?? Boolean(festival?.isLegacyRoot);
              const previewDates = formatPublicFestivalDates(
                localized.festivalStartDate,
                localized.festivalEndDate
              );
              const isPrimaryArtHidden = Boolean(themeState.hideHeroPrimaryArtwork);
              const previewArtworkUrl = isPrimaryArtHidden
                ? ''
                : themeState.heroArtworkUrl || (festival?.isLegacyRoot ? '/images/lamp.png' : '');
              const isMobilePreview = device === 'mobile';
              const isTabletPreview = device === 'tablet';
              const isDesktopPreview = device === 'desktop';
              const activeResp = themeState.responsive?.[device];
              const heroTitlePx = activeResp?.heroTitleSizePx || (isMobilePreview ? 30 : isTabletPreview ? 42 : 48);
              const heroBodyPx = activeResp?.heroBodySizePx || (isMobilePreview ? 14 : isTabletPreview ? 15 : 16);
              const heroAlign = activeResp?.heroTextAlign || (themeState.heroLayout === 'centered' ? 'center' : 'left');
              const showRibbonOnDevice = Boolean(themeState.heroRibbonEnabled) && !activeResp?.hideHeroRibbon;
              const padY =
                activeResp?.heroPadding === 'compact'
                  ? showRibbonOnDevice ? 'pt-7 pb-16' : 'py-7'
                  : activeResp?.heroPadding === 'spacious'
                    ? showRibbonOnDevice ? 'pt-14 pb-28' : 'py-16'
                    : showRibbonOnDevice ? 'pt-10 pb-22' : 'py-12';
              const heroOverlayOpacityPct =
                typeof themeState.heroOverlayOpacity === 'number'
                  ? Math.min(95, Math.max(0, themeState.heroOverlayOpacity))
                  : isCustomBg
                    ? 55
                    : 0;
              const heroOverlayHex = themeState.heroOverlayColor?.trim() || '#140A0C';
              const heroOverlayRgb = /^#([0-9a-fA-F]{6})$/.test(heroOverlayHex)
                ? `${parseInt(heroOverlayHex.slice(1, 3), 16)}, ${parseInt(heroOverlayHex.slice(3, 5), 16)}, ${parseInt(heroOverlayHex.slice(5, 7), 16)}`
                : '20, 10, 12';

              return (
              <section
                ref={heroSectionRef}
                onClick={e => {
                  e.stopPropagation();
                  setSelectedSectionId(null);
                  setSelectedWidgetId(null);
                  setActiveTab('hero');
                }}
                className={`group relative z-20 overflow-x-clip overflow-y-visible border-b border-white/10 cursor-pointer transition ${
                  isHalftone ? 'inspirath-halftone-hero' : 'client-hero-bg'
                } ${themeState.heroHeightMode === 'fullscreen' ? 'min-h-[460px] flex flex-col justify-center' : ''} ${
                  isMobilePreview ? 'px-4' : 'px-6 sm:px-8'
                } ${padY} ${
                  activeTab === 'hero' ? 'ring-2 ring-inset ring-amber-400/90' : 'hover:ring-2 hover:ring-inset hover:ring-white/30'
                }`}
                style={{
                  color: 'var(--fest-hero-body-color, #FFF8EE)',
                  ...(activeResp?.heroPadTopPx !== undefined ? { paddingTop: `${Math.max(0, activeResp.heroPadTopPx)}px` } : {}),
                  ...(activeResp?.heroPadBottomPx !== undefined ? { paddingBottom: `${Math.max(0, activeResp.heroPadBottomPx)}px` } : {}),
                  ...(activeResp?.heroPadLeftPx !== undefined ? { paddingLeft: `${Math.max(0, activeResp.heroPadLeftPx)}px` } : {}),
                  ...(activeResp?.heroPadRightPx !== undefined ? { paddingRight: `${Math.max(0, activeResp.heroPadRightPx)}px` } : {}),
                  ...(isCustomBg
                    ? {
                        backgroundColor: themeState.primaryColor || '#1B090B',
                        backgroundImage: `url("${themeState.heroBackgroundImageUrl}")`,
                        backgroundSize: 'cover',
                        backgroundPosition: 'center',
                        backgroundRepeat: 'no-repeat',
                      }
                    : {}),
                }}
              >
                {heroOverlayOpacityPct > 0 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-0"
                    style={{
                      background: `linear-gradient(105deg, rgba(${heroOverlayRgb}, ${(heroOverlayOpacityPct / 100).toFixed(2)}) 0%, rgba(${heroOverlayRgb}, ${((heroOverlayOpacityPct * 0.6) / 100).toFixed(2)}) 45%, rgba(${heroOverlayRgb}, ${((heroOverlayOpacityPct * 0.25) / 100).toFixed(2)}) 100%)`,
                    }}
                  />
                )}
                {themeState.heroNoiseTexture && (
                  <div aria-hidden="true" className="fest-hero-noise pointer-events-none absolute inset-0 z-0 opacity-55" />
                )}
                {(() => {
                  const heroScale = Math.min(160, Math.max(30, Math.round(activeHeroLayout.artworkScalePercent || 100)));
                  const heroLayerMode = activeHeroLayout.artworkLayer || 'stage';
                  const startHeroCanvasDrag = (
                    e: React.PointerEvent<HTMLElement>,
                    target: { kind: 'primary' } | { kind: 'item'; item: HeroArtworkItem },
                    mode: 'free' | 'stage'
                  ) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    e.preventDefault();
                    const container = heroSectionRef.current;
                    if (!container) return;
                    const rect = container.getBoundingClientRect();
                    const startClientX = e.clientX;
                    const startClientY = e.clientY;
                    const itemResolved = target.kind === 'item' ? resolveResponsivePosition(target.item, device) : null;
                    const initPosX =
                      target.kind === 'primary'
                        ? activeHeroLayout.artworkPosX
                        : (itemResolved?.posX ?? 50);
                    const initPosY =
                      target.kind === 'primary'
                        ? activeHeroLayout.artworkPosY
                        : (itemResolved?.posY ?? 50);
                    const initOffX =
                      target.kind === 'primary'
                        ? activeHeroLayout.artworkOffsetX
                        : (itemResolved?.offsetX ?? 0);
                    const initOffY =
                      target.kind === 'primary'
                        ? activeHeroLayout.artworkOffsetY
                        : (itemResolved?.offsetY ?? 0);

                    const onMove = (moveEvt: PointerEvent) => {
                      const dx = moveEvt.clientX - startClientX;
                      const dy = moveEvt.clientY - startClientY;
                      if (mode === 'free') {
                        const nextPosX = Math.min(120, Math.max(-20, Math.round(initPosX + (dx / Math.max(1, rect.width)) * 100)));
                        const nextPosY = Math.min(120, Math.max(-20, Math.round(initPosY + (dy / Math.max(1, rect.height)) * 100)));
                        if (target.kind === 'primary') {
                          updateHeroDeviceLayout({
                            heroArtworkPosX: nextPosX,
                            heroArtworkPosY: nextPosY,
                          });
                        } else {
                          commitChange(prev => ({
                            ...prev,
                            heroArtworks: (prev.heroArtworks || []).map(it =>
                              it.id === target.item.id
                                ? patchItemForDevice(it, device, { posX: nextPosX, posY: nextPosY })
                                : it
                            ),
                          }));
                        }
                      } else {
                        const nextOffX = Math.min(1200, Math.max(-1200, Math.round(initOffX + dx)));
                        const nextOffY = Math.min(1200, Math.max(-1200, Math.round(initOffY + dy)));
                        if (target.kind === 'primary') {
                          updateHeroDeviceLayout({
                            heroArtworkOffsetX: nextOffX,
                            heroArtworkOffsetY: nextOffY,
                          });
                        } else {
                          commitChange(prev => ({
                            ...prev,
                            heroArtworks: (prev.heroArtworks || []).map(it =>
                              it.id === target.item.id
                                ? patchItemForDevice(it, device, { offsetX: nextOffX, offsetY: nextOffY })
                                : it
                            ),
                          }));
                        }
                      }
                    };
                    const onUp = () => {
                      window.removeEventListener('pointermove', onMove);
                      window.removeEventListener('pointerup', onUp);
                    };
                    window.addEventListener('pointermove', onMove);
                    window.addEventListener('pointerup', onUp, { once: true });
                  };

                  const buildFloatingForLayer = (targetLayer: 'behind-text' | 'in-front', defaultZ: number) => [
                    ...(!isPrimaryArtHidden && !activeResp?.hideHeroArtwork && themeState.heroArtworkUrl?.trim() && heroLayerMode === targetLayer
                      ? [{
                          kind: 'primary' as const,
                          url: themeState.heroArtworkUrl,
                          alt: localized.festivalName || 'Hero Artwork',
                          posX: activeHeroLayout.artworkPosX,
                          posY: activeHeroLayout.artworkPosY,
                          widthPct: Math.round(45 * (heroScale / 100)),
                          maxHeightPx: Math.round(320 * (heroScale / 100)),
                          offsetX: activeHeroLayout.artworkOffsetX,
                          offsetY: activeHeroLayout.artworkOffsetY,
                          opacity: activeHeroLayout.artworkOpacity,
                          zIndex: activeHeroLayout.artworkZIndex ?? defaultZ,
                          dropShadow: true,
                          animation: themeState.heroArtworkAnimation,
                        }]
                      : []),
                    ...(themeState.heroArtworks || [])
                      .filter(item => {
                        if (!item?.url?.trim() || isHiddenOnDevice(item, device)) return false;
                        const res = resolveResponsivePosition(item, device);
                        return res.layer === targetLayer;
                      })
                      .map(item => ({ kind: 'item' as const, item, resolved: resolveResponsivePosition(item, device) })),
                  ];
                  const behindItems = buildFloatingForLayer('behind-text', 4);
                  const inFrontItems = buildFloatingForLayer('in-front', 25);

                  const renderFloatingLayer = (
                    entries: Array<
                      | { kind: 'primary'; url: string; alt: string; posX: number; posY: number; widthPct: number; maxHeightPx: number; offsetX: number; offsetY: number; opacity: number; zIndex: number; dropShadow: boolean; animation?: HeroArtworkItem['animation'] }
                      | { kind: 'item'; item: HeroArtworkItem; resolved: ReturnType<typeof resolveResponsivePosition> }
                    >,
                    containerZClass: string,
                    defaultZ: number
                  ) => {
                    if (entries.length === 0) return null;
                    return (
                      <div className={`pointer-events-none absolute inset-0 ${containerZClass} overflow-visible`}>
                        {entries.map((entry, idx) => {
                          const data = entry.kind === 'primary' ? entry : { ...entry.item, ...entry.resolved };
                          const posX = Math.min(120, Math.max(-20, Number(data.posX ?? 50)));
                          const posY = Math.min(120, Math.max(-20, Number(data.posY ?? 50)));
                          const offX = Math.min(1200, Math.max(-1200, Math.round(Number(data.offsetX) || 0)));
                          const offY = Math.min(1200, Math.max(-1200, Math.round(Number(data.offsetY) || 0)));
                          const widthPct = Math.min(140, Math.max(10, Math.round(Number(data.widthPct) || 40)));
                          const maxH = Math.min(900, Math.max(40, Math.round(Number(data.maxHeightPx) || 280)));
                          const opacity = Math.min(1, Math.max(0.1, Number(data.opacity ?? 100) / 100));
                          return (
                            <div
                              key={entry.kind === 'primary' ? `hero-float-primary-${animationEpoch}` : `${entry.item.id}-${animationEpoch}-${idx}`}
                              onPointerDown={e =>
                                startHeroCanvasDrag(
                                  e,
                                  entry.kind === 'primary' ? { kind: 'primary' } : { kind: 'item', item: entry.item },
                                  'free'
                                )
                              }
                              title={`Drag to move Hero image anywhere (${device})`}
                              className="pointer-events-auto cursor-move hover:ring-2 hover:ring-sky-400/70 rounded-lg transition-shadow"
                              style={{
                                position: 'absolute',
                                left: `${posX}%`,
                                top: `${posY}%`,
                                width: `${widthPct}%`,
                                opacity,
                                zIndex: data.zIndex ?? defaultZ,
                                transform: `translate(-50%, -50%)${offX || offY ? ` translate(${offX}px, ${offY}px)` : ''}`,
                              }}
                            >
                              <img
                                src={data.url}
                                alt={data.alt || ''}
                                draggable={false}
                                className={`w-full h-auto object-contain select-none ${
                                  data.dropShadow !== false ? 'drop-shadow-2xl' : ''
                                }`}
                                style={{
                                  maxHeight: `${maxH}px`,
                                  ...buildWidgetAnimationStyle(
                                    data.animation || {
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
                    );
                  };

                  return (
                    <div className="relative z-[1]">
                      {renderFloatingLayer(behindItems, '', 4)}
                      <span className="absolute top-1.5 left-3 z-30 rounded-md bg-slate-950/80 border border-amber-400/50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300 pointer-events-none">
                        Section 1 · Hero ({device})
                      </span>
                      <div
                        className={`grid gap-6 items-center relative ${
                          activeResp?.heroPadTopPx === undefined ? 'pt-8' : ''
                        } ${
                          isDesktopPreview && themeState.heroLayout !== 'centered' ? 'grid-cols-12' : 'grid-cols-1'
                        }`}
                        style={{
                          ...(activeResp?.heroPadTopPx !== undefined && activeResp.heroPadTopPx < 0
                            ? { marginTop: `${activeResp.heroPadTopPx}px` }
                            : {}),
                          ...(activeResp?.heroPadBottomPx !== undefined && activeResp.heroPadBottomPx < 0
                            ? { marginBottom: `${activeResp.heroPadBottomPx}px` }
                            : {}),
                          ...(activeResp?.heroPadLeftPx !== undefined && activeResp.heroPadLeftPx < 0
                            ? { marginLeft: `${activeResp.heroPadLeftPx}px` }
                            : {}),
                          ...(activeResp?.heroPadRightPx !== undefined && activeResp.heroPadRightPx < 0
                            ? { marginRight: `${activeResp.heroPadRightPx}px` }
                            : {}),
                        }}
                      >
                        {!activeResp?.hideHeroText && (
                        <div
                          className={`min-w-0 space-y-3.5 flex flex-col pointer-events-none ${
                            isDesktopPreview && themeState.heroLayout !== 'centered' ? 'col-span-6' : 'col-span-1'
                          } ${heroAlign === 'center' ? 'items-center text-center' : 'items-start text-left'}`}
                          style={{
                            position: 'relative',
                            zIndex: activeHeroLayout.textZIndex,
                            ...(activeHeroLayout.textOffsetX || activeHeroLayout.textOffsetY
                              ? {
                                  transform: `translate(${Math.min(1200, Math.max(-1200, Math.round(activeHeroLayout.textOffsetX)))}px, ${Math.min(1200, Math.max(-1200, Math.round(activeHeroLayout.textOffsetY)))}px)`,
                                }
                              : {}),
                          }}
                        >
                    {themeState.showHeroBadge !== false && !activeResp?.hideHeroBadge && (
                      <span
                        className="inline-flex items-center gap-2 max-w-full rounded border px-3 py-1 text-xs font-semibold"
                        style={{
                          backgroundColor: 'var(--fest-hero-badge-bg, rgba(var(--fest-primary-rgb, 74, 10, 28), 0.92))',
                          borderColor: 'var(--fest-hero-badge-border, rgba(var(--fest-accent-rgb, 253, 191, 15), 0.55))',
                          color: 'var(--fest-hero-badge-color, #FFF8EE)',
                        }}
                      >
                        <span
                          className="h-2 w-2 rounded-full animate-pulse shrink-0"
                          style={{ backgroundColor: themeState.accentColor }}
                        />
                        <span className="break-words [overflow-wrap:anywhere]">{localized.institutionName || 'Host Campus'}</span>
                      </span>
                    )}
                    {themeState.heroTitleImageUrl ? (
                      <img
                        src={themeState.heroTitleImageUrl}
                        alt={localized.festivalName || 'Festival Title Artwork'}
                        className="w-full h-auto max-h-40 object-contain object-left select-none"
                      />
                    ) : (
                      <h1
                        className="font-brand festival-name font-extrabold uppercase leading-tight max-w-full break-words [overflow-wrap:anywhere]"
                        style={{ fontSize: `${heroTitlePx}px`, color: 'var(--fest-hero-title-color, #FFFFFF)' }}
                      >
                        {localized.festivalName || 'Festival Title'}
                      </h1>
                    )}
                    {localized.tagline && !activeResp?.hideHeroTagline && (
                      <p
                        className={`${isMobilePreview ? 'text-base' : 'text-xl'} font-bold max-w-full break-words [overflow-wrap:anywhere]`}
                        style={{ color: 'var(--fest-hero-tagline-color, var(--fest-accent, #FDBF0F))' }}
                      >
                        {localized.tagline}
                      </p>
                    )}
                    {localized.heroBannerText && !activeResp?.hideHeroBannerText && (
                      <p
                        className="opacity-90 leading-relaxed max-w-full whitespace-pre-line break-words [overflow-wrap:anywhere]"
                        style={{ fontSize: `${heroBodyPx}px`, color: 'var(--fest-hero-body-color, rgba(255,255,255,0.88))' }}
                      >
                        {localized.heroBannerText}
                      </p>
                    )}

                    {/* Dates & Location Badges matching /public */}
                    {!activeResp?.hideHeroChips && (
                    <div className={`grid gap-2.5 pt-1 w-full max-w-lg ${isMobilePreview ? 'grid-cols-1' : 'grid-cols-2'}`}>
                      <div
                        className="flex items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-bold min-w-0 w-full"
                        style={{
                          backgroundColor: 'var(--fest-hero-chip-bg, rgba(var(--fest-surface-rgb, 26, 8, 11), 0.75))',
                          borderColor: 'var(--fest-hero-chip-border, rgba(var(--fest-accent-rgb, 253, 191, 15), 0.35))',
                          color: 'var(--fest-hero-body-color, #FFF8EE)',
                        }}
                      >
                        <PublicIcon name="calendar_month" className="text-[var(--fest-accent,#FDBF0F)] text-[18px] shrink-0" />
                        <span className="truncate">{previewDates}</span>
                      </div>
                      <div
                        className="flex items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-bold min-w-0 w-full"
                        style={{
                          backgroundColor: 'var(--fest-hero-chip-bg, rgba(var(--fest-surface-rgb, 26, 8, 11), 0.75))',
                          borderColor: 'var(--fest-hero-chip-border, rgba(var(--fest-accent-rgb, 253, 191, 15), 0.35))',
                          color: 'var(--fest-hero-body-color, #FFF8EE)',
                        }}
                      >
                        <PublicIcon name="location_on" className="text-[var(--fest-accent,#FDBF0F)] text-[18px] shrink-0" />
                        <span className="truncate">{localized.location || localized.institutionName || t.venuePending}</span>
                      </div>
                    </div>
                    )}

                    {!activeResp?.hideHeroCtas && (() => {
                      const showPrimaryHeroCta =
                        publicSections.results !== false ||
                        Boolean(
                          themeState.heroPrimaryCtaLabel?.trim() ||
                            themeState.heroPrimaryCtaHref?.trim() ||
                            themeState.heroPrimaryCtaBgColor?.trim()
                        );
                      const showSecondaryHeroCta =
                        publicSections.championship !== false ||
                        Boolean(
                          themeState.heroSecondaryCtaLabel?.trim() ||
                            themeState.heroSecondaryCtaHref?.trim() ||
                            themeState.heroSecondaryCtaBorderColor?.trim()
                        );
                      if (!showPrimaryHeroCta && !showSecondaryHeroCta) return null;
                      return (
                    <div className={`flex flex-wrap items-center gap-2.5 pt-1 ${heroAlign === 'center' ? 'justify-center' : ''}`}>
                      {showPrimaryHeroCta && (
                      <span
                        className="inline-flex max-w-full items-center justify-center gap-2 rounded border-2 px-5 py-2.5 text-center text-xs font-extrabold uppercase tracking-wider shadow-lg leading-snug"
                        style={{
                          backgroundColor: 'var(--fest-hero-cta-bg, var(--fest-accent, #FDBF0F))',
                          borderColor: 'var(--fest-hero-cta-bg, var(--fest-accent, #FDBF0F))',
                          color: 'var(--fest-hero-cta-text, var(--fest-on-accent, #1A080B))',
                        }}
                      >
                        <PublicIcon name="verified" className="text-[18px] shrink-0" />
                        <span className="min-w-0 break-words">{themeState.heroPrimaryCtaLabel?.trim() || t.exploreResults}</span>
                      </span>
                      )}
                      {showSecondaryHeroCta && (
                      <span
                        className={`inline-flex max-w-full items-center justify-center gap-2 px-5 py-2.5 text-center text-xs font-extrabold uppercase tracking-wider border-2 bg-black/30 shadow-lg leading-snug ${
                          themeState.heroSecondaryCtaVariant === 'hand-drawn'
                            ? 'rounded-tl-2xl rounded-br-2xl rounded-tr-sm rounded-bl-sm border-dashed'
                            : 'rounded'
                        }`}
                        style={{
                          borderColor: 'var(--fest-hero-secondary-cta-border, rgba(var(--fest-accent-rgb, 253, 191, 15), 0.7))',
                          color: 'var(--fest-hero-secondary-cta-color, #FFF8EE)',
                        }}
                      >
                        <PublicIcon name="leaderboard" className="text-[18px] text-[var(--fest-accent,#FDBF0F)]" />
                        <span>{themeState.heroSecondaryCtaLabel?.trim() || t.teamChampionship}</span>
                      </span>
                      )}
                    </div>
                      );
                    })()}

                    {themeState.heroAccentLine?.trim() && (
                      <p
                        className={`pt-1 ${isMobilePreview ? 'text-lg' : 'text-2xl'} font-extrabold bg-clip-text text-transparent`}
                        style={{
                          backgroundImage: `linear-gradient(90deg, ${themeState.heroAccentGradientFrom || '#6EC27C'}, ${themeState.heroAccentGradientTo || themeState.accentColor || '#FDBC5C'})`,
                        }}
                      >
                        {themeState.heroAccentLine.trim()}
                      </p>
                    )}
                  </div>
                        )}

                  {/* Hero Right Visual Stage */}
                  {!activeResp?.hideHeroArtwork && (() => {
                    const stageArtworksList = (themeState.heroArtworks || []).filter(item => {
                      if (!item?.url?.trim() || isHiddenOnDevice(item, device)) return false;
                      const layer = resolveResponsivePosition(item, device).layer || 'stage';
                      return layer === 'stage';
                    });
                    const primaryIsStage = !heroLayerMode || heroLayerMode === 'stage';
                    const primaryOffsetX = Math.min(1200, Math.max(-1200, Math.round(activeHeroLayout.artworkOffsetX)));
                    const primaryOffsetY = Math.min(1200, Math.max(-1200, Math.round(activeHeroLayout.artworkOffsetY)));
                    const primaryScalePct = Math.min(160, Math.max(30, Math.round(activeHeroLayout.artworkScalePercent)));
                    const primaryOpacity = Math.min(1, Math.max(0.1, Number(activeHeroLayout.artworkOpacity) / 100));
                    const hasCustomPrimary = !isPrimaryArtHidden && Boolean(themeState.heroArtworkUrl?.trim()) && primaryIsStage;
                    const hasAnyFloatingPrimary = !isPrimaryArtHidden && Boolean(themeState.heroArtworkUrl?.trim()) && !primaryIsStage;
                    const hasAnyMultiItems = (themeState.heroArtworks || []).some(item => Boolean(item?.url?.trim()) && !isHiddenOnDevice(item, device));
                    const showFallbackArtwork = !isPrimaryArtHidden && !hasHeroRight && !hasCustomPrimary && !hasAnyFloatingPrimary && !hasAnyMultiItems && Boolean(previewArtworkUrl);
                    const hasVisibleHeroRight = (sections || []).some(
                      s =>
                        s.placement === 'hero-right' &&
                        s.visible !== false &&
                        !isHiddenOnDevice(s, device) &&
                        (s.widgets.length === 0 || s.widgets.some(w => !isHiddenOnDevice(w, device)))
                    );
                    const hasAnyFlowRightContent =
                      hasVisibleHeroRight || hasCustomPrimary || stageArtworksList.length > 0 || showFallbackArtwork;
                    if (!hasAnyFlowRightContent && isMobilePreview) {
                      return null;
                    }
                    return (
                  <div className={`${isDesktopPreview && themeState.heroLayout !== 'centered' ? 'col-span-6' : 'col-span-1'} relative space-y-3 ${hasAnyFlowRightContent ? 'py-2' : 'py-0'} min-w-0`}>
                    {showHalo && (
                      <div className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center">
                        <div className="h-56 w-56 sm:h-72 sm:w-72 rounded-full border border-[#FDBF0F]/35 opacity-60 animated-halo" />
                        <div className="absolute h-72 w-72 sm:h-80 sm:w-80 rounded-full border border-[#FDBF0F]/15 opacity-40" />
                      </div>
                    )}
                    <div className="space-y-3">
                      {hasHeroRight && renderCanvasPlacement('hero-right')}
                      {(() => {
                        if (hasCustomPrimary || stageArtworksList.length > 0 || showFallbackArtwork) {
                          return (
                            <div className="flex flex-col items-center justify-center gap-3">
                              {(hasCustomPrimary || showFallbackArtwork) && (
                                <div
                                  onPointerDown={e => startHeroCanvasDrag(e, { kind: 'primary' }, 'stage')}
                                  title={`Drag to adjust Primary Hero image X/Y (${device})`}
                                  className="group/primaryart w-full flex flex-col items-center justify-center cursor-move hover:ring-2 hover:ring-sky-400/60 rounded-lg transition-shadow"
                                  style={{
                                    position: 'relative',
                                    zIndex: activeHeroLayout.artworkZIndex ?? 10,
                                    opacity: primaryOpacity,
                                    ...(primaryOffsetX || primaryOffsetY
                                      ? { transform: `translate(${primaryOffsetX}px, ${primaryOffsetY}px)` }
                                      : {}),
                                  }}
                                >
                                  <button
                                    type="button"
                                    onPointerDown={e => e.stopPropagation()}
                                    onClick={e => {
                                      e.stopPropagation();
                                      commitChange(prev => ({
                                        ...prev,
                                        heroArtworkUrl: '',
                                        hideHeroPrimaryArtwork: true,
                                      }));
                                    }}
                                    title="Remove Hero Image"
                                    className="opacity-0 group-hover/primaryart:opacity-100 absolute top-1.5 right-1.5 z-20 inline-flex items-center gap-1 rounded bg-rose-600/95 hover:bg-rose-500 px-2 py-0.5 text-[10px] font-bold text-white shadow cursor-pointer transition-opacity"
                                  >
                                    <Trash2 className="h-3 w-3" /> Remove
                                  </button>
                                  <img
                                    key={`hero-art-preview-${animationEpoch}`}
                                    src={hasCustomPrimary ? themeState.heroArtworkUrl : previewArtworkUrl}
                                    alt={localized.festivalName || 'Hero Artwork'}
                                    draggable={false}
                                    className="h-auto object-contain select-none drop-shadow-2xl"
                                    style={{
                                      width: `${Math.min(100, Math.round(84 * (primaryScalePct / 100)))}%`,
                                      maxHeight: `${Math.round(288 * (primaryScalePct / 100))}px`,
                                      ...buildWidgetAnimationStyle(
                                        themeState.heroArtworkAnimation || {
                                          preset: festival?.isLegacyRoot ? 'swing-pendulum' : 'float-slow',
                                          durationMs: 3800,
                                          delayMs: 0,
                                          iteration: 'infinite',
                                        }
                                      ),
                                    }}
                                  />
                                </div>
                              )}
                              {stageArtworksList.length > 0 && (
                                <div className="w-full flex flex-wrap items-center justify-center gap-3">
                                  {stageArtworksList.map((artItem, idx) => {
                                    const resArt = resolveResponsivePosition(artItem, device);
                                    const itemOffsetX = Math.min(1200, Math.max(-1200, Math.round(Number(resArt.offsetX) || 0)));
                                    const itemOffsetY = Math.min(1200, Math.max(-1200, Math.round(Number(resArt.offsetY) || 0)));
                                    const itemWidth = Math.min(140, Math.max(10, Math.round(Number(resArt.widthPct) || 85)));
                                    const itemMaxH = Math.min(900, Math.max(40, Math.round(Number(resArt.maxHeightPx) || 240)));
                                    const itemOpacity = Math.min(1, Math.max(0.1, Number(resArt.opacity ?? 100) / 100));
                                    return (
                                      <div
                                        key={`${artItem.id}-${animationEpoch}`}
                                        onPointerDown={e => startHeroCanvasDrag(e, { kind: 'item', item: artItem }, 'stage')}
                                        title={`Drag to move image X/Y (${device})`}
                                        className="flex items-center justify-center cursor-move hover:ring-2 hover:ring-pink-400/60 rounded-lg transition-shadow"
                                        style={{
                                          position: 'relative',
                                          zIndex: resArt.zIndex ?? 10,
                                          opacity: itemOpacity,
                                          width: `${Math.min(100, itemWidth)}%`,
                                          ...(itemOffsetX || itemOffsetY
                                            ? { transform: `translate(${itemOffsetX}px, ${itemOffsetY}px)` }
                                            : {}),
                                        }}
                                      >
                                        <img
                                          src={artItem.url}
                                          alt={artItem.alt || `Hero Artwork ${idx + 1}`}
                                          draggable={false}
                                          className={`w-full h-auto object-contain select-none ${
                                            artItem.dropShadow !== false ? 'drop-shadow-2xl' : ''
                                          }`}
                                          style={{
                                            maxHeight: `${itemMaxH}px`,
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
                          );
                        }
                        if (isPrimaryArtHidden || hasHeroRight || hasAnyFloatingPrimary || hasAnyMultiItems) return null;
                        return (
                          <div className="rounded-2xl border-2 border-dashed border-white/25 bg-black/30 backdrop-blur-sm p-6 text-center space-y-3">
                            <p className="text-xs font-semibold text-white/80">
                              Hero Right Visual Stage — Upload an image &amp; set animation in Section 1 · Hero
                            </p>
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setActiveTab('hero');
                              }}
                              className="rounded-lg bg-pink-600 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                            >
                              Upload Hero Image &amp; Set Animation
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                    );
                  })()}
                </div>
                      {renderFloatingLayer(inFrontItems, '', 25)}
                    </div>
                  );
                })()}

                {showRibbonOnDevice && (
                  <DynamicHeroRibbon
                    text={themeState.heroRibbonText || localized.festivalName || 'FESTIVAL SHOWCASE'}
                    tracks={themeState.heroRibbonTracks}
                    scalePercent={themeState.heroRibbonScalePercent}
                    offsetX={themeState.heroRibbonOffsetX}
                    offsetY={themeState.heroRibbonOffsetY}
                  />
                )}
              </section>
              );
            })()}

            {/* SECTION 2: BELOW-HERO CONTENT PREVIEW */}
            <div ref={contentSectionRef}>
            {(() => {
              const isMobilePreview = device === 'mobile';
              const isTabletPreview = device === 'tablet';
              const activeResp = themeState.responsive?.[device];
              const hasVisibleRibbon = [0, 1, 2].some(
                i => themeState.heroRibbonTracks?.[i]?.enabled !== false
              );
              const showRibbonOffset =
                Boolean(themeState.heroRibbonEnabled) && hasVisibleRibbon && !activeResp?.hideHeroRibbon;
              const sec2HeadPx = activeResp?.section2HeadingSizePx || (isMobilePreview ? 22 : isTabletPreview ? 28 : 32);
              const sec2BodyPx = activeResp?.section2BodySizePx || (isMobilePreview ? 15 : isTabletPreview ? 16 : 17);
              const sec2Align = activeResp?.section2TextAlign || themeState.themeExposition?.textAlign || 'center';
              const sec2MaxW =
                themeState.themeExposition?.containerWidth === 'narrow'
                  ? 'max-w-2xl'
                  : themeState.themeExposition?.containerWidth === 'wide'
                    ? 'max-w-6xl'
                    : 'max-w-4xl';

              return publicSections.hero && (themeState.themeExposition?.enabled || festival?.isLegacyRoot) ? (
              <section
                onClick={e => {
                  e.stopPropagation();
                  setSelectedSectionId(null);
                  setSelectedWidgetId(null);
                  setActiveTab('content');
                }}
                className={`relative overflow-x-clip border-b border-black/15 cursor-pointer transition ${
                  isMobilePreview ? 'px-4 pb-10' : 'px-6 pb-12'
                } ${showRibbonOffset ? 'pt-20' : 'pt-12'} ${
                  activeTab === 'content' ? 'ring-2 ring-inset ring-pink-600' : 'hover:ring-2 hover:ring-inset hover:ring-black/30'
                }`}
                style={{
                  backgroundColor: themeState.themeExposition?.backgroundColor || themeState.accentColor || '#FDBF0F',
                  color: themeState.themeExposition?.textColor || '#1A080B',
                }}
              >
                <div
                  className={`${sec2MaxW} mx-auto flex flex-col min-w-0 ${
                    sec2Align === 'left'
                      ? 'items-start text-left'
                      : sec2Align === 'right'
                        ? 'items-end text-right'
                        : 'items-center text-center'
                  }`}
                >
                  <span className="inline-block rounded bg-black/80 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300 mb-3">
                    Section 2 · Below-Hero Content ({device})
                  </span>
                  <div className="max-w-full">
                    <span className="inline-block rounded border border-current/25 bg-black/5 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.18em] break-words [overflow-wrap:anywhere]">
                      {themeState.themeExposition?.eyebrow || 'The Idea Behind the Theme'}
                    </span>
                  </div>
                  <h2
                    className="mt-3 font-cinematic-editorial font-extrabold uppercase tracking-[0.08em] max-w-full break-words [overflow-wrap:anywhere]"
                    style={{
                      fontSize: `${sec2HeadPx}px`,
                      ...(themeState.themeExposition?.headingFont
                        ? {
                            fontFamily: resolveGoogleFontFamily(
                              themeState.themeExposition.headingFont,
                              'var(--fest-heading-font)'
                            ),
                          }
                        : {}),
                    }}
                  >
                    {themeState.themeExposition?.heading || localized.festivalName}
                  </h2>
                  <div className="my-3 h-1 w-12 rounded-full bg-current opacity-30" />
                  <p
                    className="max-w-3xl font-editorial font-medium opacity-90 leading-relaxed whitespace-pre-line break-words [overflow-wrap:anywhere]"
                    style={{
                      fontSize: `${sec2BodyPx}px`,
                      ...(themeState.themeExposition?.bodyFont
                        ? {
                            fontFamily: resolveGoogleFontFamily(
                              themeState.themeExposition.bodyFont,
                              'var(--fest-body-font)'
                            ),
                          }
                        : {}),
                    }}
                  >
                    {themeState.themeExposition?.body || localized.heroBannerText || 'Editorial content below Hero section'}
                  </p>

                  {Array.isArray(themeState.themeExposition?.blocks) && themeState.themeExposition.blocks.length > 0 && (
                    <div
                      className={`mt-6 w-full grid gap-3 ${
                        !isMobilePreview && themeState.themeExposition.blocks.length >= 2 ? 'grid-cols-2' : 'grid-cols-1'
                      }`}
                    >
                      {themeState.themeExposition.blocks.map(blk => {
                        if (isHiddenOnDevice(blk, device)) return null;
                        const blkRes = resolveResponsivePosition(blk, device);
                        const blkAlign = blkRes.align || blk.align || 'center';
                        const blkOffX = Math.min(1200, Math.max(-1200, Math.round(Number(blkRes.offsetX) || 0)));
                        const blkOffY = Math.min(1200, Math.max(-1200, Math.round(Number(blkRes.offsetY) || 0)));
                        return (
                        <div
                          key={blk.id}
                          className={`min-w-0 rounded-xl border border-black/15 p-4 shadow-sm overflow-hidden ${
                            blkAlign === 'left'
                              ? 'text-left'
                              : blkAlign === 'right'
                                ? 'text-right'
                                : 'text-center'
                          }`}
                          style={{
                            position: 'relative',
                            zIndex: blkRes.zIndex ?? 10,
                            backgroundColor: blk.backgroundColor || 'rgba(255,255,255,0.28)',
                            color: blk.textColor || themeState.themeExposition?.textColor || '#1A080B',
                            ...(blkOffX || blkOffY
                              ? { transform: `translate(${blkOffX}px, ${blkOffY}px)` }
                              : {}),
                          }}
                        >
                          {blk.heading && (
                            <h3 className={`font-cinematic-editorial ${isMobilePreview ? 'text-sm' : 'text-base'} font-extrabold uppercase tracking-wide mb-1.5 break-words [overflow-wrap:anywhere]`}>
                              {blk.heading}
                            </h3>
                          )}
                          {blk.body && (
                            <p className={`font-editorial ${isMobilePreview ? 'text-xs' : 'text-sm'} leading-relaxed opacity-90 whitespace-pre-line break-words [overflow-wrap:anywhere]`}>
                              {blk.body}
                            </p>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
              ) : (
              <div
                onClick={e => {
                  e.stopPropagation();
                  setActiveTab('content');
                }}
                className={`border-b border-white/10 bg-slate-900/70 px-6 text-center cursor-pointer hover:bg-slate-900 transition ${
                  showRibbonOffset ? 'pt-20 pb-8' : 'py-8'
                }`}
              >
                <p className="text-xs font-bold text-amber-300">
                  Section 2 · Below-Hero Content (Currently Hidden — Click to Enable &amp; Edit)
                </p>
              </div>
              );
            })()}
            </div>

            {/* IN-PLACE FULL-PAGE PREVIEW: EXTRA PLACEMENTS & DYNAMIC SECTIONS IN ORDER */}
            {sections.some(s => s.placement === 'after-hero') && (
              <div className="py-3">{renderCanvasPlacement('after-hero')}</div>
            )}

            {renderBuiltInCanvasSection('championship')}
            {renderBuiltInCanvasSection('results')}

            {sections.some(s => s.placement === 'after-results') && (
              <div className="py-3">{renderCanvasPlacement('after-results')}</div>
            )}

            {orderedMiddleSections.map(sectionKey => renderBuiltInCanvasSection(sectionKey))}

            {sections.some(s => s.placement === 'before-footer') && (
              <div className="py-3">{renderCanvasPlacement('before-footer')}</div>
            )}

            {renderBuiltInCanvasSection('directory')}

            {/* Optional Add Extra Section Trigger right on Canvas */}
            <div className="px-6 py-5 bg-slate-950/60 border-t border-white/10 text-center">
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  handleApplyStarterBlock('announcement');
                  setActiveTab('extra');
                  setExtraSubTab('inspect');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-sky-400/50 bg-sky-500/10 hover:bg-sky-500/20 px-4 py-2 text-xs font-bold text-sky-300 cursor-pointer transition"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Optional Extra Section</span>
              </button>
            </div>
              </>
            )}

            <footer
              className="px-5 py-4 border-t border-white/10 text-[11px] space-y-3"
              style={{
                backgroundColor: 'var(--fest-footer, #120507)',
                color: 'var(--fest-footer-text, #F2F3E6)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  {footerBrandWordmarkUrl ? (
                    <img
                      src={footerBrandWordmarkUrl}
                      alt={localized.festivalName || 'Festival'}
                      style={{ height: `${Math.max(22, Math.round(brandWordmarkHeight * 0.85))}px` }}
                      className="w-auto max-w-[200px] object-contain object-left"
                    />
                  ) : (
                    <span
                      className="font-brand festival-name font-bold uppercase tracking-wider"
                      style={{ color: 'var(--fest-footer-accent, var(--fest-accent, #FDBF0F))' }}
                    >
                      {localized.festivalName}
                    </span>
                  )}
                  {themeState.footerOrganizerNote?.trim() && (
                    <p className="text-[10px] opacity-70">{themeState.footerOrganizerNote.trim()}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(themeState.footerCustomLinks || [])
                    .filter(item => item.label?.trim() && item.href?.trim())
                    .map((item, idx) => (
                      <span
                        key={item.id || `ftr-preview-${idx}`}
                        className="inline-flex items-center rounded border border-white/10 bg-white/5 px-2 py-1 text-[10px] opacity-85"
                      >
                        {item.label.trim()}
                      </span>
                    ))}
                  {resolveActiveSocialLinks(themeState.socialLinks, Boolean(festival?.isLegacyRoot)).map(item => (
                    <span
                      key={item.id}
                      className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/5 px-2 py-1 text-[10px] text-white/80"
                    >
                      <SocialPlatformIcon platform={item.id} className="w-3 h-3" />
                      <span>{item.label}</span>
                    </span>
                  ))}
                  <button
                    type="button"
                    onClick={() => setActiveTab('global')}
                    className="text-[10px] text-amber-300 hover:underline cursor-pointer"
                  >
                    Edit Header &amp; Footer
                  </button>
                </div>
              </div>
              <div className="border-t border-white/10 pt-2 text-[10px] opacity-65">
                {themeState.footerCopyrightText?.trim() ||
                  `© ${new Date().getFullYear()} ${localized.festivalName || 'Festival'}. ${t.allRightsReserved}`}
              </div>
            </footer>
          </div>
        </main>
      </div>
    </div>
  );
}
