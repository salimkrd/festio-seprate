import type { Metadata } from 'next';
import { buildFestivalMetadata } from '@/lib/festBranding';
import { NOINDEX_ROBOTS } from '@/lib/seo';
import { ThemeService } from '@/services/themeService';

export async function generateMetadata(): Promise<Metadata> {
  const theme = await ThemeService.getPublishedTheme().catch(() => null);
  return buildFestivalMetadata({
    theme,
    pageLabel: 'Admin Portal',
    robots: NOINDEX_ROBOTS,
    manifest: '/manifest.webmanifest',
    appleWebAppTitle: 'Admin & Team Portal',
  });
}

export default function AdminRouteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
