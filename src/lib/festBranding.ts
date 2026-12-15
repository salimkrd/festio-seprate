import type { Metadata } from 'next';
import type { PublicThemeSettings } from '@/types/fest';
import { FESTIO_BRAND } from '@/lib/brand';
import { CANONICAL_ORIGIN, getSearchVerificationMetadata } from '@/lib/seo';
import { loadParticipantPhotoForExport } from '@/services/participantPhotoExportService';

export interface ResolvedFestivalSiteBranding {
  hasFestivalIdentity: boolean;
  festivalName: string;
  institutionName: string;
  location: string;
  tagline: string;
  siteName: string;
  siteTitle: string;
  siteDescription: string;
  logoUrl: string;
  iconSourceUrl: string;
  faviconHref: string;
  themeColor: string;
  surfaceColor: string;
  accentColor: string;
  origin: string;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function safeHex(value: string | undefined, fallback: string): string {
  const trimmed = String(value || '').trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

/**
 * Resolves the active deployment origin from environment variables or optional
 * request headers without hardcoding a third-party SaaS host on client deployments.
 */
export function resolveDeploymentOrigin(headerGetter?: { get(name: string): string | null } | null): string {
  const hostHeader = headerGetter?.get('x-forwarded-host') || headerGetter?.get('host') || '';
  if (hostHeader) {
    const host = hostHeader.split(',')[0]?.trim() || '';
    if (host && !/[\s/\\]/.test(host)) {
      const protoHeader = headerGetter?.get('x-forwarded-proto')?.split(',')[0]?.trim();
      const proto = protoHeader || (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
      return `${proto}://${host}`;
    }
  }

  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredUrl) {
    try {
      return new URL(configuredUrl).origin;
    } catch {
      // ignore malformed env override
    }
  }

  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || process.env.VERCEL_URL?.trim();
  if (vercelProd) {
    const normalized = vercelProd.startsWith('http') ? vercelProd : `https://${vercelProd}`;
    try {
      return new URL(normalized).origin;
    } catch {
      // ignore malformed env override
    }
  }

  return CANONICAL_ORIGIN;
}

function buildVersionToken(source: string): string {
  let hash = 0;
  for (let i = 0; i < source.length; i++) {
    hash = ((hash << 5) - hash + source.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(36);
}

/**
 * Resolves browser tab title, link preview text, favicon, and colors from the
 * published festival settings, falling back cleanly when unconfigured.
 */
export function resolveFestivalSiteBranding(
  theme: Partial<PublicThemeSettings> | null | undefined,
  originOverride?: string
): ResolvedFestivalSiteBranding {
  const festivalName = theme?.festivalName?.trim() || '';
  const institutionName = theme?.institutionName?.trim() || '';
  const location = theme?.location?.trim() || '';
  const tagline = theme?.tagline?.trim() || '';
  const heroBannerText = theme?.heroBannerText?.trim() || '';
  const customSiteTitle = theme?.siteTitle?.trim() || '';
  const customSiteDescription = theme?.siteDescription?.trim() || '';
  const logoUrl = theme?.logoUrl?.trim() || '';
  const iconSourceUrl = theme?.faviconUrl?.trim() || logoUrl;

  const hasFestivalIdentity = Boolean(festivalName);
  const siteName = festivalName || FESTIO_BRAND.name;

  const defaultFestivalTitle = festivalName
    ? institutionName
      ? `${festivalName} | ${institutionName}`
      : festivalName
    : FESTIO_BRAND.metaTitle;
  const siteTitle = customSiteTitle || defaultFestivalTitle;

  const defaultFestivalDescription = hasFestivalIdentity
    ? [tagline, heroBannerText, institutionName, location].filter(Boolean).join(' · ') ||
      `${festivalName} — Official festival portal for live results, schedules, points table, and gallery.`
    : FESTIO_BRAND.metaDescription;
  const siteDescription = customSiteDescription || defaultFestivalDescription;

  const faviconHref = iconSourceUrl
    ? `/api/festival/logo?slot=icon&v=${encodeURIComponent(buildVersionToken(iconSourceUrl))}`
    : FESTIO_BRAND.assets.favicon;

  return {
    hasFestivalIdentity,
    festivalName,
    institutionName,
    location,
    tagline,
    siteName,
    siteTitle,
    siteDescription,
    logoUrl,
    iconSourceUrl,
    faviconHref,
    themeColor: safeHex(theme?.primaryColor, FESTIO_BRAND.colors.primaryBlue),
    surfaceColor: safeHex(theme?.surfaceColor, FESTIO_BRAND.colors.surface),
    accentColor: safeHex(theme?.accentColor, FESTIO_BRAND.colors.accentViolet),
    origin: originOverride || resolveDeploymentOrigin(),
  };
}

/**
 * Builds consistent Next.js Metadata for root, public, and portal routes driven
 * by the active festival settings.
 */
export function buildFestivalMetadata(options: {
  theme: Partial<PublicThemeSettings> | null | undefined;
  pageLabel?: string;
  descriptionOverride?: string;
  robots?: Metadata['robots'];
  canonicalPath?: string;
  origin?: string;
  includeVerification?: boolean;
  manifest?: string;
  appleWebAppTitle?: string;
}): Metadata {
  const branding = resolveFestivalSiteBranding(options.theme, options.origin);
  const title = options.pageLabel ? `${options.pageLabel} | ${branding.siteName}` : branding.siteTitle;
  const description = options.descriptionOverride || branding.siteDescription;
  const verification = options.includeVerification ? getSearchVerificationMetadata() : undefined;

  let metadataBase: URL | undefined;
  try {
    metadataBase = new URL(branding.origin);
  } catch {
    metadataBase = new URL(CANONICAL_ORIGIN);
  }

  return {
    metadataBase,
    title,
    description,
    applicationName: branding.siteName,
    ...(options.manifest
      ? {
          manifest: options.manifest,
          appleWebApp: {
            capable: true,
            statusBarStyle: 'default' as const,
            title: options.appleWebAppTitle || branding.siteName,
          },
        }
      : {}),
    authors: [{ name: branding.siteName, url: branding.origin }],
    creator: branding.siteName,
    publisher: branding.siteName,
    icons: {
      icon: [{ url: branding.faviconHref }],
      shortcut: branding.faviconHref,
      apple: [{ url: '/apple-icon', sizes: '180x180', type: 'image/png' }],
    },
    openGraph: {
      title,
      description,
      siteName: branding.siteName,
      url: options.canonicalPath ? `${branding.origin}${options.canonicalPath}` : branding.origin,
      type: 'website',
      locale: 'en_IN',
      alternateLocale: ['en_US'],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
    ...(options.canonicalPath ? { alternates: { canonical: options.canonicalPath } } : {}),
    ...(options.robots ? { robots: options.robots } : {}),
    ...(verification ? { verification } : {}),
  };
}

const SATORI_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif']);

/**
 * Fetches and encodes the configured festival logo/icon as a data URI for
 * ImageResponse cards (PNG/JPEG/GIF supported by Satori). Returns null on WebP or failure.
 */
export async function fetchSatoriBrandImageDataUri(imageUrl: string | undefined): Promise<string | null> {
  const clean = String(imageUrl || '').trim();
  if (!clean) return null;
  try {
    const loaded = await Promise.race([
      loadParticipantPhotoForExport(clean),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Image fetch timeout')), 3500)),
    ]);
    if (!SATORI_IMAGE_TYPES.has(loaded.contentType)) {
      return null;
    }
    return `data:${loaded.contentType};base64,${loaded.bytes.toString('base64')}`;
  } catch {
    return null;
  }
}
