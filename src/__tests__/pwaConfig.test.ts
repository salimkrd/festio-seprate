import { describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import manifest from '@/app/manifest';
import { FESTIO_BRAND } from '@/lib/brand';
import { ThemeService } from '@/services/themeService';
import {
  isIosSafariBrowser,
  isStandaloneDisplayMode,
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

describe('FESTIO PWA v1 Configuration & Safety', () => {
  it('generates a complete Web App Manifest with fallback FESTIO identity and festival overrides', async () => {
    vi.mocked(ThemeService.getPublishedTheme).mockResolvedValueOnce(null);
    const result = await manifest();

    expect(result.name).toBe('FESTIO — Festival Management Suite');
    expect(result.short_name).toBe('FESTIO');
    expect(result.display).toBe('standalone');
    expect(result.start_url).toBe('/');
    expect(result.scope).toBe('/');
    expect(result.background_color).toBe(FESTIO_BRAND.colors.surface);
    expect(result.theme_color).toBe(FESTIO_BRAND.colors.primaryBlue);

    expect(result.icons).toEqual(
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
      siteTitle: 'Kalotsavam 26 — Official Fest Portal',
      siteDescription: 'Live results and team standings.',
      primaryColor: '#0F766E',
      surfaceColor: '#F0FDFA',
    } as never);
    const festivalManifest = await manifest();
    expect(festivalManifest.name).toBe('Kalotsavam 26 — Official Fest Portal');
    expect(festivalManifest.short_name).toBe('Kalotsavam 26');
    expect(festivalManifest.description).toBe('Live results and team standings.');
    expect(festivalManifest.theme_color).toBe('#0F766E');
    expect(festivalManifest.background_color).toBe('#F0FDFA');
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

  it('restricts install prompt visibility away from private operational portals and standalone launches', () => {
    expect(shouldShowInstallPromptForPath('/')).toBe(true);
    expect(shouldShowInstallPromptForPath('/login')).toBe(true);
    expect(shouldShowInstallPromptForPath('/kalotsav')).toBe(true);
    expect(shouldShowInstallPromptForPath('/kalotsav/login')).toBe(true);

    expect(shouldShowInstallPromptForPath('/admin')).toBe(false);
    expect(shouldShowInstallPromptForPath('/kalotsav/admin/mark-entry')).toBe(false);
    expect(shouldShowInstallPromptForPath('/kalotsav/team/participants')).toBe(false);
    expect(shouldShowInstallPromptForPath('/kalotsav/judge/marking')).toBe(false);
    expect(shouldShowInstallPromptForPath('/kalotsav/participant')).toBe(false);
    expect(shouldShowInstallPromptForPath('/super-admin')).toBe(false);
    expect(shouldShowInstallPromptForPath('/offline')).toBe(false);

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
