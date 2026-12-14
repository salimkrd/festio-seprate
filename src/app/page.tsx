import type { Metadata } from 'next';
import '@/app/public/public.css';
import { FestProvider } from '@/context/FestContext';
import { ThemeService } from '@/services/themeService';
import FestivalPublicHomePage from '@/app/public/page';
import { FESTIO_BRAND } from '@/lib/brand';
import { CANONICAL_HOME_URL, INDEX_ROBOTS } from '@/lib/seo';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  alternates: {
    canonical: '/',
  },
  robots: INDEX_ROBOTS,
  openGraph: {
    title: FESTIO_BRAND.metaTitle,
    description: FESTIO_BRAND.metaDescription,
    url: CANONICAL_HOME_URL,
    siteName: FESTIO_BRAND.name,
    type: 'website',
    locale: 'en_IN',
    alternateLocale: ['en_US'],
  },
};

export default async function SingleFestHomePage() {
  const initialTheme = await ThemeService.getPublishedTheme().catch(() => null);
  return (
    <FestProvider initialTheme={initialTheme}>
      <FestivalPublicHomePage />
    </FestProvider>
  );
}
