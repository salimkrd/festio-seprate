import { ImageResponse } from 'next/og';
import {
  fetchSatoriBrandImageDataUri,
  resolveFestivalSiteBranding,
} from '@/lib/festBranding';
import { ThemeService } from '@/services/themeService';

export const dynamic = 'force-dynamic';
export const size = {
  width: 180,
  height: 180,
};
export const contentType = 'image/png';

/**
 * Generates the 180x180 PNG Apple Touch Icon from the active festival's logo
 * or monogram when configured, falling back to FESTIO's navy identity otherwise.
 */
export default async function AppleIcon() {
  const theme = await ThemeService.getPublishedTheme().catch(() => null);
  const branding = resolveFestivalSiteBranding(theme);

  if (branding.hasFestivalIdentity) {
    const logoDataUri = await fetchSatoriBrandImageDataUri(branding.iconSourceUrl);
    if (logoDataUri) {
      return new ImageResponse(
        (
          <div
            style={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: branding.surfaceColor,
              padding: 18,
            }}
          >
            <img
              src={logoDataUri}
              alt={branding.festivalName}
              width={144}
              height={144}
              style={{
                width: 144,
                height: 144,
                objectFit: 'contain',
              }}
            />
          </div>
        ),
        { ...size }
      );
    }

    return new ImageResponse(
      (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: branding.themeColor,
            color: '#FFFFFF',
            fontSize: 92,
            fontWeight: 800,
            fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          }}
        >
          {branding.festivalName.charAt(0).toUpperCase() || 'F'}
        </div>
      ),
      { ...size }
    );
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#021048',
        }}
      >
        <svg
          width="180"
          height="180"
          viewBox="0 0 512 512"
          xmlns="http://www.w3.org/2000/svg"
          style={{ position: 'absolute', top: 0, left: 0 }}
        >
          <defs>
            <linearGradient id="appleNavyBase" x1="12%" y1="6%" x2="88%" y2="94%">
              <stop offset="0%" stopColor="#09349E" />
              <stop offset="48%" stopColor="#052276" />
              <stop offset="100%" stopColor="#020E3E" />
            </linearGradient>
            <radialGradient id="appleNavyGlow" cx="46%" cy="35%" r="58%">
              <stop offset="0%" stopColor="#1249C9" stopOpacity="0.46" />
              <stop offset="62%" stopColor="#062680" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#020E3E" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect x="0" y="0" width="512" height="512" fill="url(#appleNavyBase)" />
          <rect x="0" y="0" width="512" height="512" fill="url(#appleNavyGlow)" />
        </svg>

        <svg
          width="102"
          height="102"
          viewBox="6 6 36 36"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{ position: 'relative' }}
        >
          <path
            d="M6 10.5A4.5 4.5 0 0 1 10.5 6H14A2 2 0 0 1 16 8V37A5 5 0 0 1 6 37Z"
            fill="#FFFFFF"
          />
          <rect x="19" y="6" width="14" height="10" rx="3" fill="#FFFFFF" />
          <rect x="36" y="6" width="6" height="10" rx="3" fill="#FFFFFF" />
          <rect x="19" y="19" width="14" height="10" rx="3" fill="#FFFFFF" />
          <rect x="36" y="19.5" width="6" height="9" rx="3" fill="#FFFFFF" />
        </svg>
      </div>
    ),
    {
      ...size,
    }
  );
}
