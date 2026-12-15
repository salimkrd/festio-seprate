import { FESTIO_BRAND } from '@/lib/brand';

export type PwaAppTarget = 'STAFF' | 'PARTICIPANT';

export const FESTIO_PWA_MANIFEST_CONFIG = {
  staff: {
    id: '/login',
    startUrl: '/login',
    scope: '/',
    name: `${FESTIO_BRAND.name} — Admin & Team Portal`,
    shortName: `${FESTIO_BRAND.name} Portal`,
    description: 'Festival management portal for Fest Administrators and Team Managers.',
    backgroundColor: FESTIO_BRAND.colors.surface,
    themeColor: FESTIO_BRAND.colors.primaryBlue,
  },
  participant: {
    id: '/participant',
    startUrl: '/participant',
    scope: '/participant',
    name: `${FESTIO_BRAND.name} — Participant App`,
    shortName: 'Participant',
    description: 'Participant app for chest numbers, competition schedules, digital ID cards, and results.',
    backgroundColor: '#1E1B19',
    themeColor: '#B93829',
  },
  display: 'standalone' as const,
  icons: {
    icon192: '/icons/icon-192x192.png',
    icon512: '/icons/icon-512x512.png',
    iconMaskable512: '/icons/icon-maskable-512x512.png',
  },
} as const;

export const PWA_DISMISS_STORAGE_KEY = 'festio_pwa_install_dismissed_at';
export const PWA_DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
export const SW_UPDATE_CHECK_INTERVAL_MS = 10 * 60 * 1000;

export function getPwaDismissStorageKey(target: PwaAppTarget): string {
  return target === 'PARTICIPANT'
    ? 'festio_pwa_install_dismissed_participant'
    : 'festio_pwa_install_dismissed_staff';
}

export function isStandaloneDisplayMode(win?: Window | null): boolean {
  if (!win) return false;
  try {
    const mediaStandalone =
      typeof win.matchMedia === 'function' &&
      win.matchMedia('(display-mode: standalone)').matches;
    const iosStandalone = Boolean(
      (win.navigator as Navigator & { standalone?: boolean })?.standalone
    );
    return mediaStandalone || iosStandalone;
  } catch {
    return false;
  }
}

/**
 * Detects Safari on iPhone, iPad, or iPod (including iPadOS desktop-class UA)
 * while excluding third-party iOS browsers that do not expose Safari's Share -> Add to Home Screen flow identically.
 */
export function isIosSafariBrowser(
  userAgent: string,
  maxTouchPoints = 0,
  platform = ''
): boolean {
  if (!userAgent) return false;
  const isIosDevice =
    /iPhone|iPad|iPod/i.test(userAgent) ||
    (platform === 'MacIntel' && maxTouchPoints > 1);
  if (!isIosDevice) return false;

  const isSafariEngine = /Safari/i.test(userAgent) && /AppleWebKit/i.test(userAgent);
  const isThirdPartyIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(userAgent);
  return isSafariEngine && !isThirdPartyIosBrowser;
}

const PUBLIC_OR_EXCLUDED_SEGMENTS = [
  '/public',
  '/gallery',
  '/judge',
  '/super-admin',
  '/management',
  '/x',
  '/offline',
] as const;

function matchesSegment(normalizedPath: string, segment: string): boolean {
  return (
    normalizedPath === segment ||
    normalizedPath.startsWith(`${segment}/`) ||
    normalizedPath.includes(`${segment}/`) ||
    normalizedPath.endsWith(segment)
  );
}

/**
 * Resolves which dedicated PWA an authenticated/login route belongs to.
 * Returns null on public festival pages so the public website stays a normal website.
 */
export function resolvePwaAppTarget(pathname: string): PwaAppTarget | null {
  if (!pathname) return null;
  const normalized = pathname.trim().toLowerCase();
  if (!normalized || normalized === '/') return null;

  for (const segment of PUBLIC_OR_EXCLUDED_SEGMENTS) {
    if (matchesSegment(normalized, segment)) {
      return null;
    }
  }

  if (matchesSegment(normalized, '/participant')) {
    return 'PARTICIPANT';
  }

  if (
    matchesSegment(normalized, '/login') ||
    matchesSegment(normalized, '/admin') ||
    matchesSegment(normalized, '/team')
  ) {
    return 'STAFF';
  }

  return null;
}

export function shouldShowInstallPromptForPath(pathname: string): boolean {
  return resolvePwaAppTarget(pathname) !== null;
}

export function shouldRegisterServiceWorker(
  nodeEnv: string | undefined,
  enableDevOverride: string | undefined
): boolean {
  return nodeEnv === 'production' || enableDevOverride === 'true';
}
