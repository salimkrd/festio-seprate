import { describe, expect, it } from 'vitest';
import { createUnloadedFestivalTheme, getFestivalStatus, indiaCalendarDate, mergePublishedFestivalTheme, normalizeFestivalSettings, validateFestivalDates } from '@/domain/festivalSettings';
import { FESTIVAL_NAME_FONTS, festivalNameFontFamily, isFestivalNameFont, festivalFontStylesheet } from '@/domain/festivalFonts';
import { buildFestivalMetadata, resolveFestivalSiteBranding } from '@/lib/festBranding';
import { validatePublicThemePatch } from '@/domain/platformConfig';

const range = { festivalStartDate: '2026-10-16', festivalEndDate: '2026-10-18' };

describe('Chief Admin festival settings and live status', () => {
  it('handles full three-day schedule in Kerala calendar dates', () => {
    expect(getFestivalStatus(range, '2026-10-15').phase).toBe('UPCOMING');
    expect(getFestivalStatus(range, '2026-10-16').label).toBe('LIVE · Day 1 of 3');
    expect(getFestivalStatus(range, '2026-10-17').label).toBe('LIVE · Day 2 of 3');
    expect(getFestivalStatus(range, '2026-10-18').label).toBe('LIVE · Day 3 of 3');
    expect(getFestivalStatus(range, '2026-10-19').phase).toBe('COMPLETED');
    expect(getFestivalStatus({}, '2026-10-17').label).toBe('DATES NOT SET');
  });
  it('computes today in India rather than UTC', () => {
    expect(indiaCalendarDate(new Date('2026-10-16T20:00:00.000Z'))).toBe('2026-10-17');
  });
  it('rejects impossible and reversed dates', () => {
    expect(() => validateFestivalDates('2026-02-30','2026-03-02')).toThrow();
    expect(() => validateFestivalDates('2026-10-18','2026-10-16')).toThrow(/End Date/);
  });
  it('persists a whitelisted festival name font and supports searchable font options', () => {
    expect(FESTIVAL_NAME_FONTS.length).toBeGreaterThanOrEqual(12);
    expect(festivalNameFontFamily('Poppins')).toContain('Poppins');
    expect(festivalNameFontFamily('unknown')).toContain('Montserrat');
    expect(isFestivalNameFont('Bebas Neue')).toBe(true);
    expect(isFestivalNameFont('url(javascript:evil)')).toBe(false);
    expect(festivalFontStylesheet(['Poppins'])).toContain('fonts.googleapis.com');
    const input = { festivalName: 'INSPIRAATH 26', institutionName: 'Suffa',
      logoUrl: '', festivalStartDate: '2026-10-16', festivalEndDate: '2026-10-18', festivalNameFont: 'Poppins' };
    expect(normalizeFestivalSettings(input).festivalNameFont).toBe('Poppins');
    expect(() => normalizeFestivalSettings({ ...input, festivalNameFont: 'no such font' })).toThrow(/font/i);
  });
  it('preserves validated festival settings and derives festival year', () => {
    const normalized = normalizeFestivalSettings({
      festivalName: '  INSPIRAATH 26  ', institutionName: ' Suffa Campus Vavoor ',
      logoUrl: 'https://example.com/logo.png', festivalStartDate: '2026-10-16',
      festivalEndDate: '2026-10-18'
    });
    expect(normalized).toEqual({
      festivalName: 'INSPIRAATH 26', festivalNameFont: 'Montserrat', institutionName: 'Suffa Campus Vavoor',
      logoUrl: 'https://example.com/logo.png', festivalStartDate: '2026-10-16',
      festivalEndDate: '2026-10-18', year: '2026'
    });
    expect(() => normalizeFestivalSettings({ ...normalized, logoUrl: 'https://chatgpt.com/c/xyz' })).toThrow();
  });
  it('never uses legacy demo festival identity while live settings are loading', () => {
    const defaults = {
      festivalName: 'Sahithyolsav 2025', institutionName: 'Markaz Knowledge City',
      tagline: 'Legacy tagline', year: '2025', primaryColor: '#2563EB', secondaryColor: '#111111',
      accentColor: '#D97706', headingFont: 'Montserrat', bodyFont: 'Montserrat', fontFamily: 'Montserrat',
      backgroundStyle: 'clean-white' as const, cardStyle: 'elevated' as const,
      heroBannerText: 'Legacy hero'
    };
    const loading = createUnloadedFestivalTheme(defaults);
    expect(loading.festivalName).toBe('');
    expect(loading.institutionName).toBe('');
    expect(loading.tagline).toBe('');
    expect(loading.year).toBe('');
    expect(loading.logoUrl).toBe('');
  });

  it('uses only published identity fields when live settings arrive', () => {
    const defaults = {
      festivalName: 'Sahithyolsav 2025', institutionName: 'Markaz Knowledge City',
      tagline: 'Legacy tagline', year: '2025', primaryColor: '#2563EB', secondaryColor: '#111111',
      accentColor: '#D97706', headingFont: 'Montserrat', bodyFont: 'Montserrat', fontFamily: 'Montserrat',
      backgroundStyle: 'clean-white' as const, cardStyle: 'elevated' as const,
      heroBannerText: 'Legacy hero'
    };
    const published = mergePublishedFestivalTheme(defaults, {
      festivalName: 'INSPIRATH', institutionName: 'Suffa Campus Vavoor',
      tagline: 'Proactive Paradigms', year: '2026'
    });
    expect(published.festivalName).toBe('INSPIRATH');
    expect(published.institutionName).toBe('Suffa Campus Vavoor');
    expect(published.tagline).toBe('Proactive Paradigms');
    expect(published.year).toBe('2026');
    expect(mergePublishedFestivalTheme(defaults, null).festivalName).toBe('');
    expect(mergePublishedFestivalTheme(defaults, { festivalName: 'INSPIRATH' }).institutionName).toBe('');
  });

  it('validates and resolves fest-level link title, description, and favicon overrides', () => {
    const normalized = normalizeFestivalSettings({
      festivalName: 'Kalotsavam 2026',
      institutionName: 'Markaz Arts College',
      logoUrl: 'https://cdn.example.com/logo.png',
      siteTitle: '  Kalotsavam 2026 — Live Results & Gallery  ',
      siteDescription: '  Official festival portal for results, points, and schedules.  ',
      faviconUrl: 'https://cdn.example.com/favicon.png',
      festivalStartDate: '2026-10-16',
      festivalEndDate: '2026-10-18',
    });

    expect(normalized.siteTitle).toBe('Kalotsavam 2026 — Live Results & Gallery');
    expect(normalized.siteDescription).toBe('Official festival portal for results, points, and schedules.');
    expect(normalized.faviconUrl).toBe('https://cdn.example.com/favicon.png');

    const patch = validatePublicThemePatch({
      siteTitle: 'Custom Fest Title',
      siteDescription: 'Custom Fest Description',
      faviconUrl: 'https://cdn.example.com/icon.png',
    });
    expect(patch.siteTitle).toBe('Custom Fest Title');
    expect(patch.siteDescription).toBe('Custom Fest Description');
    expect(patch.faviconUrl).toBe('https://cdn.example.com/icon.png');

    const resolvedDefault = resolveFestivalSiteBranding({
      festivalName: 'Kalotsavam 2026',
      institutionName: 'Markaz Arts College',
      tagline: 'Celebrate Creativity',
      logoUrl: 'https://cdn.example.com/logo.png',
    });
    expect(resolvedDefault.siteTitle).toBe('Kalotsavam 2026 | Markaz Arts College');
    expect(resolvedDefault.siteDescription).toContain('Celebrate Creativity');
    expect(resolvedDefault.faviconHref).toMatch(/^\/api\/festival\/logo\?slot=icon&v=/);

    const meta = buildFestivalMetadata({
      theme: {
        festivalName: 'Kalotsavam 2026',
        institutionName: 'Markaz Arts College',
        siteTitle: 'Custom Link Text',
        siteDescription: 'Custom Link Summary',
        logoUrl: 'https://cdn.example.com/logo.png',
      },
      origin: 'https://kalotsavam.example.com',
      canonicalPath: '/',
    });
    expect(meta.title).toBe('Custom Link Text');
    expect(meta.description).toBe('Custom Link Summary');
    expect(meta.openGraph?.title).toBe('Custom Link Text');
    expect(meta.openGraph?.siteName).toBe('Kalotsavam 2026');
  });

});
