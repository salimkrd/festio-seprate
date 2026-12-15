import { headers } from 'next/headers';
import { ImageResponse } from 'next/og';
import {
  fetchSatoriBrandImageDataUri,
  resolveDeploymentOrigin,
  resolveFestivalSiteBranding,
} from '@/lib/festBranding';
import { ThemeService } from '@/services/themeService';

export const dynamic = 'force-dynamic';
export const alt = 'Festival Official Portal';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

/**
 * Generates the official FESTIO Open Graph PNG card (1200x630) using the
 * brand's geometric F mark, indigo/teal/amber palette, and product tagline.
 */
export function renderFestioSocialCard() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '64px 72px',
          background:
            'linear-gradient(135deg, #EEF2FF 0%, #F8FAFF 52%, #ECFDF5 100%)',
          color: '#0F172A',
          fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        }}
      >
        {/* Top brand bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            {/* Official FESTIO geometric F mark */}
            <svg
              width="64"
              height="64"
              viewBox="0 0 48 48"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M6 10.5A4.5 4.5 0 0 1 10.5 6H14A2 2 0 0 1 16 8V37A5 5 0 0 1 6 37Z"
                fill="#1D4ED8"
              />
              <rect x="19" y="6" width="14" height="10" rx="3" fill="#2563EB" />
              <rect x="36" y="6" width="6" height="10" rx="3" fill="#14B8A6" />
              <rect x="19" y="19" width="14" height="10" rx="3" fill="#2563EB" />
              <rect x="36" y="19.5" width="6" height="9" rx="3" fill="#F59E0B" />
            </svg>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div
                style={{
                  fontSize: 34,
                  fontWeight: 800,
                  letterSpacing: '0.12em',
                  color: '#0F172A',
                  lineHeight: 1,
                }}
              >
                FESTIO
              </div>
              <div
                style={{
                  fontSize: 18,
                  fontWeight: 600,
                  color: '#475569',
                  marginTop: 6,
                }}
              >
                Festival Management Suite
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: '10px 20px',
              borderRadius: 999,
              backgroundColor: '#E0E7FF',
              border: '1px solid #C7D2FE',
              color: '#3730A3',
              fontSize: 18,
              fontWeight: 700,
            }}
          >
            www.festio.site
          </div>
        </div>

        {/* Center headline */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 20,
            maxWidth: 980,
          }}
        >
          <div
            style={{
              fontSize: 58,
              fontWeight: 800,
              lineHeight: 1.1,
              letterSpacing: '-0.02em',
              color: '#0F172A',
            }}
          >
            Festival Management Software for Schools, Colleges &amp; Cultural Fests
          </div>
          <div
            style={{
              fontSize: 26,
              fontWeight: 500,
              lineHeight: 1.4,
              color: '#334155',
            }}
          >
            One Platform. Every Festival. Seamlessly Managed.
          </div>
        </div>

        {/* Bottom capability pills */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
          }}
        >
          {[
            { label: 'Modular Architecture', bg: '#EEF2FF', border: '#C7D2FE', text: '#3730A3' },
            { label: 'Configurable Environments', bg: '#ECFDF5', border: '#A7F3D0', text: '#065F46' },
            { label: 'Role-Based Security', bg: '#F5F3FF', border: '#DDD6FE', text: '#5B21B6' },
            { label: 'Custom Public Portals', bg: '#FFFBEB', border: '#FDE68A', text: '#92400E' },
          ].map((pill) => (
            <div
              key={pill.label}
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '10px 18px',
                borderRadius: 14,
                backgroundColor: pill.bg,
                border: `1.5px solid ${pill.border}`,
                color: pill.text,
                fontSize: 17,
                fontWeight: 700,
              }}
            >
              {pill.label}
            </div>
          ))}
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}

export async function renderDynamicFestivalSocialCard() {
  const [theme, hdrs] = await Promise.all([
    ThemeService.getPublishedTheme().catch(() => null),
    headers().catch(() => null),
  ]);
  const branding = resolveFestivalSiteBranding(theme, resolveDeploymentOrigin(hdrs));

  if (!branding.hasFestivalIdentity) {
    return renderFestioSocialCard();
  }

  const embeddedLogo = await fetchSatoriBrandImageDataUri(branding.iconSourceUrl);
  let hostLabel = '';
  try {
    hostLabel = new URL(branding.origin).host;
  } catch {
    hostLabel = '';
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '64px 72px',
          background: `linear-gradient(135deg, ${branding.surfaceColor} 0%, #FFFFFF 55%, #F8FAFC 100%)`,
          color: '#0F172A',
          fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            {embeddedLogo ? (
              <div
                style={{
                  width: 72,
                  height: 72,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 18,
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  padding: 8,
                }}
              >
                <img
                  src={embeddedLogo}
                  alt={branding.festivalName}
                  width={56}
                  height={56}
                  style={{ width: 56, height: 56, objectFit: 'contain' }}
                />
              </div>
            ) : (
              <div
                style={{
                  width: 72,
                  height: 72,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 18,
                  backgroundColor: branding.themeColor,
                  color: '#FFFFFF',
                  fontSize: 34,
                  fontWeight: 800,
                }}
              >
                {branding.festivalName.charAt(0).toUpperCase() || 'F'}
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div
                style={{
                  fontSize: 32,
                  fontWeight: 800,
                  color: '#0F172A',
                  lineHeight: 1.1,
                }}
              >
                {branding.festivalName}
              </div>
              {branding.institutionName ? (
                <div
                  style={{
                    fontSize: 18,
                    fontWeight: 600,
                    color: '#475569',
                    marginTop: 6,
                  }}
                >
                  {branding.institutionName}
                </div>
              ) : null}
            </div>
          </div>

          {hostLabel ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '10px 20px',
                borderRadius: 999,
                backgroundColor: '#EEF2FF',
                border: '1px solid #C7D2FE',
                color: branding.themeColor,
                fontSize: 18,
                fontWeight: 700,
              }}
            >
              {hostLabel}
            </div>
          ) : null}
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
            maxWidth: 980,
          }}
        >
          <div
            style={{
              fontSize: 54,
              fontWeight: 800,
              lineHeight: 1.12,
              letterSpacing: '-0.02em',
              color: '#0F172A',
            }}
          >
            {branding.siteTitle}
          </div>
          <div
            style={{
              fontSize: 25,
              fontWeight: 500,
              lineHeight: 1.4,
              color: '#334155',
            }}
          >
            {branding.siteDescription.slice(0, 170)}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
          }}
        >
          {[
            ...(branding.location ? [branding.location] : []),
            'Live Results',
            'Team Standings',
            'Schedules & Gallery',
          ]
            .slice(0, 4)
            .map((label) => (
              <div
                key={label}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '10px 18px',
                  borderRadius: 14,
                  backgroundColor: '#FFFFFF',
                  border: '1.5px solid #CBD5E1',
                  color: '#1E293B',
                  fontSize: 17,
                  fontWeight: 700,
                }}
              >
                {label}
              </div>
            ))}
        </div>
      </div>
    ),
    { ...size }
  );
}

export default async function OpenGraphImage() {
  return renderDynamicFestivalSocialCard();
}
