'use client';

import { useSyncExternalStore } from 'react';
import { isStandaloneDisplayMode } from '@/lib/pwa';

const subscribeStandalone = (callback: () => void) => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia('(display-mode: standalone)');
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', callback);
    return () => mql.removeEventListener('change', callback);
  }
  return () => {};
};

export function useStandaloneApp(): boolean {
  return useSyncExternalStore(
    subscribeStandalone,
    () => isStandaloneDisplayMode(window),
    () => false
  );
}
