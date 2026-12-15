import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const readProjectFile = (relativePath: string) =>
  readFileSync(resolve(process.cwd(), relativePath), 'utf8');

describe('Participant login Editorial 2026 & PublicLayout integration', () => {
  const page = readProjectFile('src/app/participant/login/page.tsx');
  const styles = readProjectFile('src/app/participant/login/participant-login.css');

  it('wraps the participant login inside PublicLayout with shared header, bottom nav, and footer', () => {
    expect(page).toContain('<PublicLayout fullBleed>');
    expect(page).toContain('</PublicLayout>');
    expect(page).toContain("import '@/app/public/public.css'");
    expect(page).toContain("import './participant-login.css'");
    expect(page).toContain('className="participant-login"');
  });

  it('uses Editorial 2026 tokens and paper grain inside .participant-login only', () => {
    expect(styles).toContain('#1E1B19');
    expect(styles).toContain('#272320');
    expect(styles).toContain('#B93829');
    expect(styles).toContain('#C63D2F');
    expect(styles).toContain('#E6B450');
    expect(styles).toContain('.participant-login::before');
    expect(styles).toContain("var(--fest-body-font, 'Sora', sans-serif)");
  });

  it('renders festival identity from Festival Settings and retains the status and home actions', () => {
    expect(page).toContain('theme.festivalName');
    expect(page).toContain('theme.institutionName');
    expect(page).toContain('<FestivalLogo');
    expect(page).toContain('<FestivalStatusBadge');
    expect(page).toContain('href={portalUrls.publicHome}');
  });

  it('preserves the participant credentials, validation, API request, and redirect flow', () => {
    expect(page).toContain('id="participant-bib"');
    expect(page).toContain('id="participant-dob"');
    expect(page).toContain('required');
    expect(page).toContain("fetch('/api/participant/login'");
    expect(page).toContain('body: JSON.stringify({ bib: bib.trim(), dob })');
    expect(page).toContain('router.replace(portalUrls.participantPortal)');
    expect(page).toContain('setSubmitting(false)');
    expect(page).toContain('role="alert"');
  });

  it('keeps phone layouts scrollable, safe-area aware, and accessible without input auto-zoom', () => {
    expect(styles).toContain('overflow-y: visible');
    expect(styles).toContain('env(safe-area-inset-bottom)');
    expect(styles).toContain('@media (max-width: 720px)');
    expect(styles).toContain('@media (max-width: 380px)');
    expect(styles).toContain('min-width: 0');
    expect(styles).toContain('font-size: 16px');
    expect(styles).toContain('@media (prefers-reduced-motion: reduce)');
    expect(page).toContain('aria-labelledby="participant-login-title"');
  });

  it('applies Theme Builder CSS variables dynamically on both Participant Login and Participant Portal with SSR hydration', () => {
    expect(page).toContain('data-surface-mode={isLightSurface');
    expect(styles).toContain('var(--fest-surface');
    expect(styles).toContain('var(--fest-card');
    expect(styles).toContain('var(--fest-primary');
    expect(styles).toContain('var(--fest-secondary-rgb');
    expect(styles).toContain('var(--fest-accent-rgb');
    expect(styles).toContain('var(--fest-text-muted');
    expect(styles).toContain('[data-surface-mode="light"]');

    const portalLayout = readProjectFile('src/app/participant/layout.tsx');
    expect(portalLayout).toContain('ThemeService.getPublishedTheme');
    expect(portalLayout).toContain('<FestProvider initialTheme={initialTheme}>');

    const portalPage = readProjectFile('src/app/participant/page.tsx');
    const portalStyles = readProjectFile('src/app/participant/participant-portal.css');
    expect(portalPage).toContain('buildThemeCssVariables(theme)');
    expect(portalPage).toContain('className="participant-portal');
    expect(portalPage).toContain('data-surface-mode={surfaceMode}');
    expect(portalPage).toContain('FestioPlatformBadge');
    expect(portalPage).not.toContain('festio-workspace-canvas');
    expect(portalStyles).toContain('var(--fest-surface');
    expect(portalStyles).toContain('var(--fest-card');
    expect(portalStyles).toContain('var(--fest-primary');
    expect(portalStyles).toContain('var(--fest-accent');

    const staffFestLoginPage = readProjectFile('src/components/auth/FestivalThemedLoginPage.tsx');
    expect(staffFestLoginPage).toContain("import '@/app/participant/login/participant-login.css'");
    expect(staffFestLoginPage).toContain('className="participant-login"');
    expect(staffFestLoginPage).toContain('data-surface-mode={isLightSurface');
    expect(staffFestLoginPage).toContain('className="participant-login__card"');
    expect(staffFestLoginPage).toContain('className="participant-login__submit"');
  });

  it('omits public header, footer, and public website links in standalone installed app mode', () => {
    expect(page).toContain('useStandaloneApp');
    expect(page).toContain('{!isStandalone && (');
    expect(page).toContain('if (isStandalone) {');

    const platformLogin = readProjectFile('src/components/auth/PlatformLoginForm.tsx');
    expect(platformLogin).toContain('useStandaloneApp');
    expect(platformLogin).toContain('{!isStandalone && (');

    const staffFestLoginPage = readProjectFile('src/components/auth/FestivalThemedLoginPage.tsx');
    expect(staffFestLoginPage).toContain('useStandaloneApp');
    expect(staffFestLoginPage).toContain('{!isStandalone && (');
  });
});
