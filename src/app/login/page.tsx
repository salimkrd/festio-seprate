import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { PlatformLoginForm } from '@/components/auth/PlatformLoginForm';
import { buildFestivalMetadata } from '@/lib/festBranding';
import { NOINDEX_ROBOTS } from '@/lib/seo';
import { ThemeService } from '@/services/themeService';
import styles from '@/components/landing/landing.module.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const theme = await ThemeService.getPublishedTheme().catch(() => null);
  return buildFestivalMetadata({
    theme,
    pageLabel: 'Sign In',
    robots: NOINDEX_ROBOTS,
    manifest: '/manifest.webmanifest',
    appleWebAppTitle: 'Admin & Team Portal',
  });
}

export default function PlatformLoginPage() {
  return (
    <Suspense
      fallback={
        <div
          className={`${styles.landingRoot} ${styles.heroCanvas} min-h-screen flex items-center justify-center`}
        >
          <div className="h-7 w-7 rounded-full border-2 border-[#4F46E5] border-t-transparent animate-spin" />
        </div>
      }
    >
      <PlatformLoginForm />
    </Suspense>
  );
}
