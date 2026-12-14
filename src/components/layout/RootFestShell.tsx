'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';

const DynamicFestProvider = dynamic(
  () => import('@/context/FestContext').then((mod) => mod.FestProvider),
  { ssr: true }
);

/**
 * Root client shell that avoids double-mounting FestProvider on routes that
 * provide their own server-hydrated `<FestProvider initialTheme={...}>` (`/`, `/public/*`, `/gallery/*`).
 */
export function RootFestShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '';
  const hasDedicatedPublicProvider =
    pathname === '/' ||
    pathname === '/offline' ||
    pathname === '/public' ||
    pathname.startsWith('/public/') ||
    pathname === '/gallery' ||
    pathname.startsWith('/gallery/');

  if (hasDedicatedPublicProvider) {
    return <>{children}</>;
  }

  const isPlatformRoute =
    pathname === '/login' ||
    pathname === '/super-admin' ||
    pathname.startsWith('/super-admin/');

  return <DynamicFestProvider disableDocumentBranding={isPlatformRoute}>{children}</DynamicFestProvider>;
}
