import type { MetadataRoute } from 'next';
import { resolveFestivalSiteBranding } from '@/lib/festBranding';
import { FESTIO_PWA_MANIFEST_CONFIG } from '@/lib/pwa';
import type { PublicThemeSettings } from '@/types/fest';

function buildManifestIcons(): NonNullable<MetadataRoute.Manifest['icons']> {
  return [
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
  ];
}

export function buildStaffManifest(
  theme: Partial<PublicThemeSettings> | null | undefined
): MetadataRoute.Manifest {
  const branding = resolveFestivalSiteBranding(theme);
  const shortName = branding.hasFestivalIdentity
    ? `${branding.festivalName.slice(0, 17).trim()} Portal`
    : FESTIO_PWA_MANIFEST_CONFIG.staff.shortName;

  return {
    id: FESTIO_PWA_MANIFEST_CONFIG.staff.id,
    name: branding.hasFestivalIdentity
      ? `${branding.festivalName} — Admin & Team Portal`
      : FESTIO_PWA_MANIFEST_CONFIG.staff.name,
    short_name: shortName,
    description: branding.hasFestivalIdentity
      ? `${branding.festivalName} management portal for organizers and team managers.`
      : FESTIO_PWA_MANIFEST_CONFIG.staff.description,
    start_url: FESTIO_PWA_MANIFEST_CONFIG.staff.startUrl,
    scope: FESTIO_PWA_MANIFEST_CONFIG.staff.scope,
    display: FESTIO_PWA_MANIFEST_CONFIG.display,
    orientation: 'portrait-primary',
    background_color: FESTIO_PWA_MANIFEST_CONFIG.staff.backgroundColor,
    theme_color: branding.hasFestivalIdentity
      ? branding.themeColor
      : FESTIO_PWA_MANIFEST_CONFIG.staff.themeColor,
    categories: ['productivity', 'utilities'],
    icons: buildManifestIcons(),
  };
}

export function buildParticipantManifest(
  theme: Partial<PublicThemeSettings> | null | undefined
): MetadataRoute.Manifest {
  const branding = resolveFestivalSiteBranding(theme);
  const shortName = branding.hasFestivalIdentity
    ? branding.festivalName.slice(0, 24)
    : FESTIO_PWA_MANIFEST_CONFIG.participant.shortName;

  return {
    id: FESTIO_PWA_MANIFEST_CONFIG.participant.id,
    name: branding.hasFestivalIdentity
      ? `${branding.festivalName} — Participant App`
      : FESTIO_PWA_MANIFEST_CONFIG.participant.name,
    short_name: shortName,
    description: branding.hasFestivalIdentity
      ? `${branding.festivalName} participant app for chest numbers, schedules, digital ID cards, and results.`
      : FESTIO_PWA_MANIFEST_CONFIG.participant.description,
    start_url: FESTIO_PWA_MANIFEST_CONFIG.participant.startUrl,
    scope: FESTIO_PWA_MANIFEST_CONFIG.participant.scope,
    display: FESTIO_PWA_MANIFEST_CONFIG.display,
    orientation: 'portrait-primary',
    background_color: branding.hasFestivalIdentity
      ? branding.surfaceColor
      : FESTIO_PWA_MANIFEST_CONFIG.participant.backgroundColor,
    theme_color: branding.hasFestivalIdentity
      ? branding.themeColor
      : FESTIO_PWA_MANIFEST_CONFIG.participant.themeColor,
    categories: ['education', 'utilities'],
    icons: buildManifestIcons(),
  };
}
