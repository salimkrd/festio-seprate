import type { Metadata } from 'next';
import { headers } from 'next/headers';
import '@/app/public/public.css';
import { FestProvider } from '@/context/FestContext';
import { ThemeService } from '@/services/themeService';
import FestivalPublicHomePage from '@/app/public/page';
import { buildFestivalMetadata, resolveDeploymentOrigin } from '@/lib/festBranding';
import { INDEX_ROBOTS } from '@/lib/seo';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const [theme, hdrs] = await Promise.all([
    ThemeService.getPublishedTheme().catch(() => null),
    headers().catch(() => null),
  ]);
  return buildFestivalMetadata({
    theme,
    canonicalPath: '/',
    origin: resolveDeploymentOrigin(hdrs),
    robots: INDEX_ROBOTS,
  });
}

export default async function SingleFestHomePage() {
  const initialTheme = await ThemeService.getPublishedTheme().catch(() => null);
  return (
    <FestProvider initialTheme={initialTheme}>
      <FestivalPublicHomePage />
    </FestProvider>
  );
}
