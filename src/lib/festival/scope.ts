/**
 * Single-Organization / Single-Festival Portal & Storage Scope Helpers.
 *
 * Replaces multi-tenant /{festSlug} routing with clean root-level single-fest URLs.
 */

export const PRIMARY_FESTIVAL_ID = 'primary';

export interface SingleFestivalPortalUrls {
  publicHome: string;
  publicCompetition: string;
  publicChampionship: string;
  publicDirectory: string;
  publicSchedule: string;
  publicPosters: string;
  publicGallery: string;
  login: string;
  adminDashboard: string;
  teamPortal: string;
  teamActivate: string;
  greenRoomPortal: string;
  judgeLogin: string;
  judgeMarking: string;
  judgeConfirmation: string;
  participantLogin: string;
  participantPortal: string;
}

export const SINGLE_FEST_PORTAL_URLS: SingleFestivalPortalUrls = {
  publicHome: '/',
  publicCompetition: '/public/competition',
  publicChampionship: '/public/championship',
  publicDirectory: '/public/directory',
  publicSchedule: '/public/schedule',
  publicPosters: '/public/posters',
  publicGallery: '/gallery',
  login: '/login',
  adminDashboard: '/admin',
  teamPortal: '/team',
  teamActivate: '/team/activate',
  greenRoomPortal: '/admin/green-room',
  judgeLogin: '/judge/login',
  judgeMarking: '/judge/marking',
  judgeConfirmation: '/judge/confirmation',
  participantLogin: '/participant/login',
  participantPortal: '/participant',
};

export function getFestivalStoragePath(relativePath: string): string {
  const normalized = relativePath.replace(/^\/+/, '');
  if (!normalized || normalized.includes('..')) {
    throw new Error(`Invalid storage relative path "${relativePath}".`);
  }
  return normalized;
}
