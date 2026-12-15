import type { Metadata } from 'next';
import { FestProvider } from '@/context/FestContext';
import { buildFestivalMetadata } from '@/lib/festBranding';
import { NOINDEX_ROBOTS } from '@/lib/seo';
import { ThemeService } from '@/services/themeService';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const theme = await ThemeService.getPublishedTheme().catch(() => null);
  return buildFestivalMetadata({
    theme,
    pageLabel: 'Participant Portal',
    robots: NOINDEX_ROBOTS,
    manifest: '/participant/manifest.webmanifest',
    appleWebAppTitle: 'Participant App',
  });
}

export default async function ParticipantRouteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const initialTheme = await ThemeService.getPublishedTheme().catch(() => null);
  return <FestProvider initialTheme={initialTheme}>{children}</FestProvider>;
}
