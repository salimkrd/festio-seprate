'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, EyeOff } from 'lucide-react';
import { useFest } from '@/context/FestContext';

interface PublicPageDisabledStateProps {
  title: string;
  description?: string;
}

/** Shared empty/blocked view shown when a public sub-page is turned off in Theme Builder. */
export const PublicPageDisabledState: React.FC<PublicPageDisabledStateProps> = ({
  title,
  description = 'This page is currently turned off by the festival administrator.',
}) => {
  const { portalUrls } = useFest();
  const homeHref = portalUrls.publicHome || '/public';

  return (
    <div className="max-w-2xl mx-auto py-16 sm:py-24 px-4 text-center">
      <div
        className="rounded-2xl border p-8 sm:p-10 space-y-4 shadow-xl"
        style={{
          backgroundColor: 'var(--fest-card, #272320)',
          borderColor: 'var(--fest-container-border, rgba(255, 255, 255, 0.12))',
          color: 'var(--fest-card-text, var(--fest-text, #F4EFE6))',
        }}
      >
        <div
          className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border"
          style={{
            backgroundColor: 'rgba(var(--fest-accent-rgb, 230, 180, 80), 0.12)',
            borderColor: 'rgba(var(--fest-accent-rgb, 230, 180, 80), 0.35)',
            color: 'var(--fest-accent, #E6B450)',
          }}
        >
          <EyeOff className="w-5 h-5" aria-hidden="true" />
        </div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">{title}</h1>
        <p className="text-sm leading-relaxed" style={{ color: 'var(--fest-text-muted, #BDB4A6)' }}>
          {description}
        </p>
        <div className="pt-2">
          <Link
            href={homeHref}
            className="inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs font-bold uppercase tracking-wider"
            style={{
              backgroundColor: 'var(--fest-secondary, #C63D2F)',
              color: 'var(--fest-on-secondary, #FFFDF8)',
            }}
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Festival Home</span>
          </Link>
        </div>
      </div>
    </div>
  );
};
