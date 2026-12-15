import type { Category, Participant } from '@/types/fest';

export type BulkIdCardLayoutId = 4 | 6 | 8 | 9;
export type BulkIdCardSortMode = 'CHEST_ASC' | 'TEAM_CHEST' | 'NAME_ASC';

export interface BulkIdCardLayoutConfig {
  id: BulkIdCardLayoutId;
  label: string;
  shortLabel: string;
  subtitle: string;
  orientation: 'portrait' | 'landscape';
  cols: number;
  rows: number;
  pageWidthMm: number;
  pageHeightMm: number;
  marginMm: number;
  gapMm: number;
  cardWidthMm: number;
  cardHeightMm: number;
}

export const BULK_ID_CARD_LAYOUTS: Record<BulkIdCardLayoutId, BulkIdCardLayoutConfig> = {
  4: {
    id: 4,
    label: '4 Cards / A4',
    shortLabel: '4 / A4 (Full)',
    subtitle: '2×2 Portrait · Full 74×105 mm size',
    orientation: 'portrait',
    cols: 2,
    rows: 2,
    pageWidthMm: 210,
    pageHeightMm: 297,
    marginMm: 14,
    gapMm: 10,
    cardWidthMm: 74,
    cardHeightMm: 105,
  },
  6: {
    id: 6,
    label: '6 Cards / A4 (Recommended)',
    shortLabel: '6 / A4 (Lanyard)',
    subtitle: '3×2 Landscape · ~67×95 mm lanyard size',
    orientation: 'landscape',
    cols: 3,
    rows: 2,
    pageWidthMm: 297,
    pageHeightMm: 210,
    marginMm: 7,
    gapMm: 5,
    cardWidthMm: 67.3,
    cardHeightMm: 95.5,
  },
  8: {
    id: 8,
    label: '8 Cards / A4',
    shortLabel: '8 / A4 (Compact)',
    subtitle: '4×2 Landscape · ~67×96 mm compact A7',
    orientation: 'landscape',
    cols: 4,
    rows: 2,
    pageWidthMm: 297,
    pageHeightMm: 210,
    marginMm: 6,
    gapMm: 4,
    cardWidthMm: 67.5,
    cardHeightMm: 95.8,
  },
  9: {
    id: 9,
    label: '9 Cards / A4',
    shortLabel: '9 / A4 (Economy)',
    subtitle: '3×3 Portrait · ~62×88 mm pocket size',
    orientation: 'portrait',
    cols: 3,
    rows: 3,
    pageWidthMm: 210,
    pageHeightMm: 297,
    marginMm: 7,
    gapMm: 4,
    cardWidthMm: 62,
    cardHeightMm: 88,
  },
};

export const BULK_ID_CARD_LAYOUT_OPTIONS: readonly BulkIdCardLayoutConfig[] = [
  BULK_ID_CARD_LAYOUTS[4],
  BULK_ID_CARD_LAYOUTS[6],
  BULK_ID_CARD_LAYOUTS[8],
  BULK_ID_CARD_LAYOUTS[9],
];

export function getBulkIdCardLayout(cardsPerPage: number): BulkIdCardLayoutConfig {
  if (cardsPerPage === 4 || cardsPerPage === 6 || cardsPerPage === 8 || cardsPerPage === 9) {
    return BULK_ID_CARD_LAYOUTS[cardsPerPage];
  }
  return BULK_ID_CARD_LAYOUTS[6];
}

export function paginateIdCardItems<T>(
  items: readonly T[],
  cardsPerPage: BulkIdCardLayoutId
): T[][] {
  if (items.length === 0) return [];
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += cardsPerPage) {
    pages.push(items.slice(i, i + cardsPerPage));
  }
  return pages;
}

function parseBibNumeric(bib?: string): number {
  const digits = String(bib || '').replace(/\D+/g, '');
  if (!digits) return Number.MAX_SAFE_INTEGER;
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

function normalize(value?: string): string {
  return String(value || '').trim().toLowerCase();
}

export function doesParticipantMatchSelectedCategories(
  participant: Participant,
  selectedCategories: readonly Category[]
): boolean {
  if (selectedCategories.length === 0) return false;
  const pCatId = String(participant.categoryId || '').trim();
  const pCatName = normalize(participant.categoryName);

  for (const cat of selectedCategories) {
    if (pCatId && cat.id === pCatId) return true;
    if (pCatName && normalize(cat.name) === pCatName) return true;
  }
  return false;
}

export function filterAndSortParticipantsForIdExport(
  participants: readonly Participant[],
  options: {
    selectedCategoryIds: readonly string[];
    allCategories: readonly Category[];
    teamFilter?: string;
    search?: string;
    sortBy?: BulkIdCardSortMode;
  }
): Participant[] {
  const selectedIdSet = new Set(options.selectedCategoryIds);
  const selectedCategories = options.allCategories.filter((c) => selectedIdSet.has(c.id));
  if (selectedCategories.length === 0) return [];

  const term = normalize(options.search);
  const teamFilter = options.teamFilter && options.teamFilter !== 'ALL' ? options.teamFilter : null;

  const filtered = participants.filter((p) => {
    if (!doesParticipantMatchSelectedCategories(p, selectedCategories)) return false;
    if (teamFilter && p.teamName !== teamFilter && p.teamId !== teamFilter) return false;
    if (term) {
      const matches =
        normalize(p.name).includes(term) ||
        normalize(p.bib).includes(term) ||
        normalize(p.teamName).includes(term) ||
        normalize(p.teamCode).includes(term);
      if (!matches) return false;
    }
    return true;
  });

  const sortBy = options.sortBy || 'CHEST_ASC';
  return [...filtered].sort((a, b) => {
    if (sortBy === 'TEAM_CHEST') {
      const teamCmp = (a.teamName || '').localeCompare(b.teamName || '');
      if (teamCmp !== 0) return teamCmp;
    } else if (sortBy === 'NAME_ASC') {
      const nameCmp = (a.name || '').localeCompare(b.name || '');
      if (nameCmp !== 0) return nameCmp;
    }
    const bibDiff = parseBibNumeric(a.bib) - parseBibNumeric(b.bib);
    if (bibDiff !== 0) return bibDiff;
    return (a.name || '').localeCompare(b.name || '');
  });
}
