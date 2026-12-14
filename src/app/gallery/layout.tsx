import '@/app/public/public.css';
import { FestProvider } from '@/context/FestContext';
import { ThemeService } from '@/services/themeService';

export const dynamic = 'force-dynamic';

export default async function PublicGalleryLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const initialTheme = await ThemeService.getPublishedTheme().catch(() => null);
  return <FestProvider initialTheme={initialTheme}>{children}</FestProvider>;
}
