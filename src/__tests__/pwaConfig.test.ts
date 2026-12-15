import { describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GET as getStaffManifest } from '@/app/manifest.webmanifest/route';
import { GET as getParticipantManifest } from '@/app/participant/manifest.webmanifest/route';
import { FESTIO_BRAND } from '@/lib/brand';
import { ThemeService } from '@/services/themeService';
import {
  buildParticipantManifest,
  buildStaffManifest,
} from '@/lib/pwaManifest';
import {
  getPwaDismissStorageKey,
  isIosSafariBrowser,
  isStandaloneDisplayMode,
  resolvePwaAppTarget,
  shouldRegisterServiceWorker,
  shouldShowInstallPromptForPath,
} from '@/lib/pwa';

vi.mock('@/services/themeService', () => ({
  ThemeService: {
    getPublishedTheme: vi.fn().mockResolvedValue(null),
  },
}));

const readProjectFile = (relativePath: string) =>
  readFileSync(resolve(process.cwd(), relativePath), 'utf8');

function readPngDimensions(relativePath: string): { width: number; height: number } {
  const buf = readFileSync(resolve(process.cwd(), relativePath));
  // Verify PNG magic signature: 89 50 4E 47 0D 0A 1A 0A
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe('Dual PWA Configuration (Admin/Team Portal App & Participant App)', () => {
  it('generates separate Web App Manifests for Staff Portal and Participant App with festival theme overrides', async () => {
    vi.mocked(ThemeService.getPublishedTheme).mockResolvedValueOnce(null);
    const staffRes = await getStaffManifest();
    const staff = await staffRes.json();

    expect(staff.id).toBe('/login');
    expect(staff.name).toBe('FESTIO — Admin & Team Portal');
    expect(staff.short_name).toBe('FESTIO Portal');
    expect(staff.display).toBe('standalone');
    expect(staff.start_url).toBe('/login');
    expect(staff.scope).toBe('/');
    expect(staff.background_color).toBe(FESTIO_BRAND.colors.surface);
    expect(staff.theme_color).toBe(FESTIO_BRAND.colors.primaryBlue);

    expect(staff.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          src: '/icons/icon-192x192.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        }),
        expect.objectContaining({
          src: '/icons/icon-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        }),
        expect.objectContaining({
          src: '/icons/icon-maskable-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        }),
      ])
    );

    vi.mocked(ThemeService.getPublishedTheme).mockResolvedValueOnce({
      festivalName: 'Kalotsavam 26',
      institutionName: 'Markaz Campus',
      primaryColor: '#0F766E',
      surfaceColor: '#F0FDFA',
    } as never);
    const partRes = await getParticipantManifest();
    const participantManifest = await partRes.json();

    expect(participantManifest.id).toBe('/participant');
    expect(participantManifest.start_url).toBe('/participant');
    expect(participantManifest.scope).toBe('/participant');
    expect(participantManifest.name).toBe('Kalotsavam 26 — Participant App');
    expect(participantManifest.short_name).toBe('Kalotsavam 26');
    expect(participantManifest.theme_color).toBe('#0F766E');
    expect(participantManifest.background_color).toBe('#F0FDFA');

    const staffCustom = buildStaffManifest({
      festivalName: 'Kalotsavam 26',
      primaryColor: '#0F766E',
    });
    expect(staffCustom.name).toBe('Kalotsavam 26 — Admin & Team Portal');
    expect(staffCustom.theme_color).toBe('#0F766E');

    const participantDefault = buildParticipantManifest(null);
    expect(participantDefault.id).toBe('/participant');
    expect(participantDefault.start_url).toBe('/participant');
  });

  it('provides valid 192x192 and 512x512 PNG icons plus preserved fallback favicon and dynamic Apple Touch Icon', () => {
    expect(readPngDimensions('public/icons/icon-192x192.png')).toEqual({
      width: 192,
      height: 192,
    });
    expect(readPngDimensions('public/icons/icon-512x512.png')).toEqual({
      width: 512,
      height: 512,
    });
    expect(readPngDimensions('public/icons/icon-maskable-512x512.png')).toEqual({
      width: 512,
      height: 512,
    });

    expect(existsSync(resolve(process.cwd(), 'public/brand/festio-favicon.svg'))).toBe(true);
    expect(existsSync(resolve(process.cwd(), 'src/app/apple-icon.tsx'))).toBe(true);
    expect(existsSync(resolve(process.cwd(), 'src/app/opengraph-image.tsx'))).toBe(true);
  });

  it('configures service worker to exclude dynamic/auth/API routes and support safe updates', () => {
    const sw = readProjectFile('public/sw.js');

    expect(sw).toContain("const OFFLINE_URL = '/offline'");
    expect(sw).toContain("request.method !== 'GET'");
    expect(sw).toContain('url.origin !== self.location.origin');
    expect(sw).toContain("url.pathname.startsWith('/api/')");
    expect(sw).toContain("url.pathname.startsWith('/_next/image')");
    expect(sw).toContain("url.pathname === '/manifest.webmanifest'");
    expect(sw).toContain("url.pathname === '/participant/manifest.webmanifest'");
    expect(sw).toContain("url.searchParams.has('_rsc')");
    expect(sw).toContain("pathname.startsWith('/_next/static/')");
    expect(sw).toContain("event.data.type === 'SKIP_WAITING'");
    expect(sw).toContain('caches.delete(key)');
    expect(sw).toContain("key.startsWith('festio-')");

    const nextConfig = readProjectFile('next.config.ts');
    expect(nextConfig).toContain('source: "/sw.js"');
    expect(nextConfig).toContain('no-cache, no-store, must-revalidate');
    expect(nextConfig).toContain('"/offline"');

    const offlinePage = readProjectFile('src/app/offline/page.tsx');
    expect(offlinePage).toContain('NOINDEX_ROBOTS');
  });

  it('correctly detects iOS Safari vs third-party iOS and desktop browsers', () => {
    const iosSafari =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
    const ipadDesktopUa =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
    const iosChrome =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/125.0.6422.80 Mobile/15E148 Safari/604.1';
    const desktopChrome =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

    expect(isIosSafariBrowser(iosSafari, 5, 'iPhone')).toBe(true);
    expect(isIosSafariBrowser(ipadDesktopUa, 5, 'MacIntel')).toBe(true);
    expect(isIosSafariBrowser(iosChrome, 5, 'iPhone')).toBe(false);
    expect(isIosSafariBrowser(desktopChrome, 0, 'Win32')).toBe(false);
  });

  it('excludes public website from PWA install prompts while routing Staff and Participant portals cleanly', () => {
    // Public website stays a normal website (no app install prompt)
    expect(resolvePwaAppTarget('/')).toBeNull();
    expect(resolvePwaAppTarget('/public/schedule')).toBeNull();
    expect(resolvePwaAppTarget('/gallery')).toBeNull();
    expect(resolvePwaAppTarget('/judge/marking')).toBeNull();
    expect(resolvePwaAppTarget('/super-admin')).toBeNull();
    expect(resolvePwaAppTarget('/offline')).toBeNull();

    expect(shouldShowInstallPromptForPath('/')).toBe(false);
    expect(shouldShowInstallPromptForPath('/public/directory')).toBe(false);
    expect(shouldShowInstallPromptForPath('/offline')).toBe(false);

    // App 1: Admin & Team Manager Portal App
    expect(resolvePwaAppTarget('/login')).toBe('STAFF');
    expect(resolvePwaAppTarget('/admin')).toBe('STAFF');
    expect(resolvePwaAppTarget('/team/participants')).toBe('STAFF');
    expect(resolvePwaAppTarget('/kalotsav/login')).toBe('STAFF');
    expect(shouldShowInstallPromptForPath('/login')).toBe(true);
    expect(shouldShowInstallPromptForPath('/admin')).toBe(true);
    expect(shouldShowInstallPromptForPath('/team')).toBe(true);

    // App 2: Participant Portal App
    expect(resolvePwaAppTarget('/participant')).toBe('PARTICIPANT');
    expect(resolvePwaAppTarget('/participant/login')).toBe('PARTICIPANT');
    expect(resolvePwaAppTarget('/kalotsav/participant')).toBe('PARTICIPANT');
    expect(shouldShowInstallPromptForPath('/participant')).toBe(true);
    expect(shouldShowInstallPromptForPath('/participant/login')).toBe(true);

    expect(getPwaDismissStorageKey('STAFF')).not.toBe(
      getPwaDismissStorageKey('PARTICIPANT')
    );

    expect(
      isStandaloneDisplayMode({
        matchMedia: () => ({ matches: true }) as MediaQueryList,
        navigator: {} as Navigator,
      } as unknown as Window)
    ).toBe(true);

    expect(shouldRegisterServiceWorker('production', undefined)).toBe(true);
    expect(shouldRegisterServiceWorker('development', undefined)).toBe(false);
    expect(shouldRegisterServiceWorker('development', 'true')).toBe(true);
  });
});
