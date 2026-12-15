import type { PublicThemeSettings } from '@/types/fest';
import { DEFAULT_FESTIVAL_NAME_FONT, isFestivalNameFont } from '@/domain/festivalFonts';

const DAY_MS = 86400000;
/**
 * Live portals must never briefly render demo identity while the published settings
 * are being fetched. Keep the visual theme defaults, but clear all per-festival
 * identity until a server-confirmed publicTheme snapshot is available.
 */
export function createUnloadedFestivalTheme(defaults: PublicThemeSettings): PublicThemeSettings {
  return {
    ...defaults,
    festivalName: '',
    institutionName: '',
    location: '',
    tagline: '',
    year: '',
    heroBannerText: '',
    logoUrl: '',
    siteTitle: '',
    siteDescription: '',
    faviconUrl: '',
  };
}

/** Merge a Firestore publicTheme document without falling back to sample identity. */
export function mergePublishedFestivalTheme(
  defaults: PublicThemeSettings,
  published: Partial<PublicThemeSettings> | null | undefined
): PublicThemeSettings {
  const merged = { ...defaults, ...(published || {}) };
  return {
    ...merged,
    festivalName: typeof published?.festivalName === 'string' ? published.festivalName.trim() : '',
    institutionName: typeof published?.institutionName === 'string' ? published.institutionName.trim() : '',
    location: typeof published?.location === 'string' ? published.location.trim() : '',
    tagline: typeof published?.tagline === 'string' ? published.tagline : '',
    year: typeof published?.year === 'string' ? published.year : '',
    heroBannerText: typeof published?.heroBannerText === 'string' ? published.heroBannerText : '',
    ...(typeof published?.siteTitle === 'string' ? { siteTitle: published.siteTitle.trim() } : {}),
    ...(typeof published?.siteDescription === 'string' ? { siteDescription: published.siteDescription.trim() } : {}),
    ...(typeof published?.faviconUrl === 'string' ? { faviconUrl: published.faviconUrl.trim() } : {}),
  };
}

export type FestivalPhase = 'UNCONFIGURED' | 'UPCOMING' | 'LIVE' | 'COMPLETED';
export type FestivalStatus = {
  phase: FestivalPhase;
  label: string;
  day?: number;
  totalDays?: number;
};

function dayNumber(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) return null;
  return Math.round(time / DAY_MS);
}

/** Festival dates are calendar dates, not UTC timestamps. */
export function validateFestivalDates(start: string, end: string): void {
  const a = dayNumber(start);
  const b = dayNumber(end);
  if (a === null || b === null) throw new Error('Enter valid start and end dates.');
  if (a > b) throw new Error('End Date must be on or after Start Date.');
}

export function festivalCalendarDate(timeZone: string = 'Asia/Kolkata', date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const year = parts.find(part => part.type === 'year')?.value;
  const month = parts.find(part => part.type === 'month')?.value;
  const day = parts.find(part => part.type === 'day')?.value;
  return year + '-' + month + '-' + day;
}

export function indiaCalendarDate(date: Date = new Date()): string {
  return festivalCalendarDate('Asia/Kolkata', date);
}

export function getFestivalStatus(
  dates: Pick<PublicThemeSettings, 'festivalStartDate' | 'festivalEndDate' | 'timezone'>,
  today?: string
): FestivalStatus {
  const resolvedToday = today ?? festivalCalendarDate(dates.timezone || 'Asia/Kolkata');
  const a = dayNumber(dates.festivalStartDate || '');
  const b = dayNumber(dates.festivalEndDate || '');
  const now = dayNumber(resolvedToday);
  if (a == null || b == null || now == null || a > b) return { phase: 'UNCONFIGURED', label: 'DATES NOT SET' };
  const totalDays = b - a + 1;
  if (now < a) return { phase: 'UPCOMING', label: 'UPCOMING', totalDays };
  if (now > b) return { phase: 'COMPLETED', label: 'COMPLETED', totalDays };
  const day = now - a + 1;
  return { phase: 'LIVE', day, totalDays, label: 'LIVE · Day ' + day + ' of ' + totalDays };
}

function normalizeOptionalBrandImageUrl(raw: string, label: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  let url: URL;
  try {
    url = new URL(clean);
  } catch {
    throw new Error(`Enter a valid direct image URL for the ${label}.`);
  }
  const isLocalDevHttp =
    url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  if (
    (url.protocol !== 'https:' && !isLocalDevHttp) ||
    url.username ||
    url.password ||
    clean.length > 2048 ||
    (/(?:chatgpt\.com|chat\.openai\.com)$/i.test(url.hostname) && url.pathname.startsWith('/c/'))
  ) {
    throw new Error('Use a public direct image URL, not a ChatGPT conversation link.');
  }
  return clean;
}

export function normalizeFestivalSettings(form: {
  festivalName: string; institutionName: string; location?: string; logoUrl: string;
  festivalStartDate: string; festivalEndDate: string;
  festivalNameFont?: string;
  siteTitle?: string; siteDescription?: string; faviconUrl?: string;
}): {
  festivalName: string; festivalNameFont: string; institutionName: string; location?: string; logoUrl: string;
  festivalStartDate: string; festivalEndDate: string; year: string;
  siteTitle?: string; siteDescription?: string; faviconUrl?: string;
} {
  const festivalName = form.festivalName.trim();
  const institutionName = form.institutionName.trim();
  const location = form.location !== undefined ? form.location.trim() : undefined;
  const logoUrl = normalizeOptionalBrandImageUrl(form.logoUrl, 'festival logo');
  const festivalNameFont = form.festivalNameFont || DEFAULT_FESTIVAL_NAME_FONT;
  if (!isFestivalNameFont(festivalNameFont)) throw new Error('Choose a font from the available Festival Name fonts.');
  if (!festivalName || festivalName.length > 100) throw new Error('Festival Name is required (maximum 100 characters).');
  if (!institutionName || institutionName.length > 150) throw new Error('Institution Name is required (maximum 150 characters).');
  if (location !== undefined && location.length > 150) throw new Error('Location / Venue must be 150 characters or fewer.');
  const siteTitle = form.siteTitle !== undefined ? form.siteTitle.trim() : undefined;
  if (siteTitle !== undefined && siteTitle.length > 120) {
    throw new Error('Website Link & Browser Tab Title must be 120 characters or fewer.');
  }
  const siteDescription = form.siteDescription !== undefined ? form.siteDescription.trim() : undefined;
  if (siteDescription !== undefined && siteDescription.length > 300) {
    throw new Error('Website Link Description must be 300 characters or fewer.');
  }
  const faviconUrl =
    form.faviconUrl !== undefined ? normalizeOptionalBrandImageUrl(form.faviconUrl, 'website icon (favicon)') : undefined;
  validateFestivalDates(form.festivalStartDate, form.festivalEndDate);
  return {
    festivalName, festivalNameFont, institutionName,
    ...(location !== undefined ? { location } : {}),
    logoUrl,
    ...(siteTitle !== undefined ? { siteTitle } : {}),
    ...(siteDescription !== undefined ? { siteDescription } : {}),
    ...(faviconUrl !== undefined ? { faviconUrl } : {}),
    festivalStartDate: form.festivalStartDate,
    festivalEndDate: form.festivalEndDate,
    year: form.festivalStartDate.slice(0, 4)
  };
}
