import type { Metadata } from 'next';
import { headers } from 'next/headers';
import './public.css';
import { FestProvider } from '@/context/FestContext';
import { buildFestivalMetadata, resolveDeploymentOrigin } from '@/lib/festBranding';
import { INDEX_ROBOTS } from '@/lib/seo';
import { ThemeService } from '@/services/themeService';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const [theme, hdrs] = await Promise.all([
    ThemeService.getPublishedTheme().catch(() => null),
    headers().catch(() => null),
  ]);
  return buildFestivalMetadata({
    theme,
    origin: resolveDeploymentOrigin(hdrs),
    robots: INDEX_ROBOTS,
  });
}

export default async function PublicRouteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const initialTheme = await ThemeService.getPublishedTheme().catch(() => null);
  return <FestProvider initialTheme={initialTheme}>{children}</FestProvider>;
}
