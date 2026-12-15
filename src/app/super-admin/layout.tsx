import type { Metadata } from 'next';
import { buildFestivalMetadata } from '@/lib/festBranding';
import { NOINDEX_ROBOTS } from '@/lib/seo';
import { ThemeService } from '@/services/themeService';

export async function generateMetadata(): Promise<Metadata> {
  const theme = await ThemeService.getPublishedTheme().catch(() => null);
  return buildFestivalMetadata({
    theme,
    pageLabel: 'Super Admin Console',
    descriptionOverride: 'Restricted platform administration console.',
    robots: NOINDEX_ROBOTS,
  });
}

export default function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
