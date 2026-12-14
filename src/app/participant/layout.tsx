import type { Metadata } from 'next';
import { NOINDEX_ROBOTS } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Participant Portal | FESTIO',
  robots: NOINDEX_ROBOTS,
};

export default function ParticipantRouteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
