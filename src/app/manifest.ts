import type { MetadataRoute } from 'next';
import { resolveFestivalSiteBranding } from '@/lib/festBranding';
import { FESTIO_PWA_MANIFEST_CONFIG } from '@/lib/pwa';
import { ThemeService } from '@/services/themeService';

export const dynamic = 'force-dynamic';

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const theme = await ThemeService.getPublishedTheme().catch(() => null);
  const branding = resolveFestivalSiteBranding(theme);
  const shortName = branding.hasFestivalIdentity
    ? branding.festivalName.slice(0, 24)
    : FESTIO_PWA_MANIFEST_CONFIG.shortName;

  return {
    id: FESTIO_PWA_MANIFEST_CONFIG.startUrl,
    name: branding.hasFestivalIdentity ? branding.siteTitle : FESTIO_PWA_MANIFEST_CONFIG.name,
    short_name: shortName,
    description: branding.hasFestivalIdentity
      ? branding.siteDescription
      : FESTIO_PWA_MANIFEST_CONFIG.description,
    start_url: FESTIO_PWA_MANIFEST_CONFIG.startUrl,
    scope: FESTIO_PWA_MANIFEST_CONFIG.scope,
    display: FESTIO_PWA_MANIFEST_CONFIG.display,
    orientation: 'portrait-primary',
    background_color: branding.hasFestivalIdentity
      ? branding.surfaceColor
      : FESTIO_PWA_MANIFEST_CONFIG.backgroundColor,
    theme_color: branding.hasFestivalIdentity
      ? branding.themeColor
      : FESTIO_PWA_MANIFEST_CONFIG.themeColor,
    categories: ['education', 'productivity', 'utilities'],
    icons: [
      {
        src: FESTIO_PWA_MANIFEST_CONFIG.icons.icon192,
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: FESTIO_PWA_MANIFEST_CONFIG.icons.icon512,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: FESTIO_PWA_MANIFEST_CONFIG.icons.iconMaskable512,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
