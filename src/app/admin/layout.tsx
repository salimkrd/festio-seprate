import type { Metadata } from 'next';
import { NOINDEX_ROBOTS } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Admin Portal | FESTIO',
  robots: NOINDEX_ROBOTS,
};

export default function AdminRouteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
