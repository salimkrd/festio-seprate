import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import nextConfig from '../../next.config';
import { UNIFIED_LOGIN_ROUTE } from '../lib/authRoutes';

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('Single-fest public homepage and legacy staff routing', () => {
  it('renders public festival home at / without redirecting /public child routes', async () => {
    const redirects = await nextConfig.redirects?.();
    expect(redirects).not.toContainEqual(expect.objectContaining({ source: '/public/:path*' }));
    const homeSource = source('src/app/page.tsx');
    expect(homeSource).toContain('FestivalPublicHomePage');
  });

  it('safely redirects legacy staff entry points to the unified login route', async () => {
    const redirects = await nextConfig.redirects?.();
    expect(redirects).toContainEqual({
      source: '/admin/login',
      destination: UNIFIED_LOGIN_ROUTE,
      permanent: false,
    });
    expect(redirects).toContainEqual({
      source: '/team/login',
      destination: UNIFIED_LOGIN_ROUTE,
      permanent: false,
    });
    expect(redirects).toContainEqual({
      source: '/management',
      destination: UNIFIED_LOGIN_ROUTE,
      permanent: false,
    });
  });

  it('retires the old management portal hub and redirects to unified login', () => {
    const managementSource = source('src/app/management/page.tsx');
    expect(managementSource).not.toContain('Management System');
    expect(managementSource).not.toContain('Admin Control Center');
    expect(managementSource).toContain('buildUnifiedLoginUrl');
    expect(managementSource).toContain('redirect(');
  });

  it('keeps dedicated public result routes and clean public layout navigation', () => {
    const layout = source('src/components/layout/PublicLayout.tsx');
    expect(layout).not.toContain('href="/management"');
    expect(layout).toContain('portalUrls.publicDirectory');
    expect(layout).toContain('portalUrls.publicChampionship');
  });
});
