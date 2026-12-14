import type { Metadata } from 'next';
import { NOINDEX_ROBOTS } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Judge Portal | FESTIO',
  robots: NOINDEX_ROBOTS,
};

export default function JudgeRouteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
