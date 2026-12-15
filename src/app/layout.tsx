import type { Metadata, Viewport } from 'next';
import { DM_Sans, Montserrat, Plus_Jakarta_Sans } from 'next/font/google';
import Script from 'next/script';
import './globals.css';
import { RootFestShell } from '@/components/layout/RootFestShell';
import { FestioPwaManager } from '@/components/pwa/FestioPwaManager';
import {
  buildFestivalMetadata,
  resolveFestivalSiteBranding,
} from '@/lib/festBranding';
import { ThemeService } from '@/services/themeService';
import {
  FESTIO_SEO_KEYWORDS,
  getGoogleAnalyticsId,
} from '@/lib/seo';

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-dm-sans',
  display: 'swap',
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-plus-jakarta-sans',
  display: 'swap',
});

const montserrat = Montserrat({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-montserrat',
  display: 'swap',
});

export async function generateViewport(): Promise<Viewport> {
  const theme = await ThemeService.getPublishedTheme().catch(() => null);
  const branding = resolveFestivalSiteBranding(theme);
  return {
    width: 'device-width',
    initialScale: 1,
    themeColor: branding.themeColor,
  };
}

export async function generateMetadata(): Promise<Metadata> {
  const theme = await ThemeService.getPublishedTheme().catch(() => null);
  const branding = resolveFestivalSiteBranding(theme);
  const base = buildFestivalMetadata({
    theme,
    includeVerification: true,
  });

  if (!branding.hasFestivalIdentity) {
    return {
      ...base,
      keywords: [...FESTIO_SEO_KEYWORDS],
    };
  }

  return base;
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const gaMeasurementId = getGoogleAnalyticsId();

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${dmSans.variable} ${plusJakartaSans.variable} ${montserrat.variable}`}
    >
      <body className="min-h-screen bg-white text-[#111111] font-sans antialiased">
        <RootFestShell>
          {children}
        </RootFestShell>
        <FestioPwaManager />
        {gaMeasurementId ? (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaMeasurementId)}`}
              strategy="afterInteractive"
            />
            <Script id="festio-ga4-init" strategy="afterInteractive">
              {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(gaMeasurementId)},{anonymize_ip:true});`}
            </Script>
          </>
        ) : null}
      </body>
    </html>
  );
}
