import type { Metadata } from 'next';
import { NOINDEX_ROBOTS } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Team Portal | FESTIO',
  robots: NOINDEX_ROBOTS,
};

export default function TeamRouteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
