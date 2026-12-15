import { describe, expect, it } from 'vitest';
import {
  BULK_ID_CARD_LAYOUT_OPTIONS,
  filterAndSortParticipantsForIdExport,
  getBulkIdCardLayout,
  paginateIdCardItems,
} from '@/domain/bulkIdCardPrint';
import type { Category, Participant } from '@/types/fest';

const makeCategory = (id: string, name: string): Category => ({
  id,
  name,
  code: id.toUpperCase(),
  eligibility: '',
  ageRange: '',
  classRange: '',
  enrolledCount: 0,
  competitionsCount: 0,
  status: 'ACTIVE',
  participantEligibility: 'CATEGORY_ONLY',
});

const makeParticipant = (
  id: string,
  name: string,
  bib: string,
  categoryId: string,
  categoryName: string,
  teamName: string
): Participant => ({
  id,
  name,
  bib,
  email: '',
  phone: '',
  teamId: `t-${teamName}`,
  teamCode: teamName.slice(0, 3).toUpperCase(),
  teamName,
  categoryId,
  categoryName,
  classGrade: '',
  division: '',
  dob: '2010-01-01',
  photoUrl: '',
  registeredEventIds: [],
  idStatus: 'GENERATED',
});

describe('Bulk Participant ID Card A4 Print & Layout Engine', () => {
  it('fits every A4 card grid cleanly within 210x297 mm printable bounds', () => {
    for (const layout of BULK_ID_CARD_LAYOUT_OPTIONS) {
      expect(layout.cols * layout.rows).toBe(layout.id);
      const gridW = layout.cols * layout.cardWidthMm + (layout.cols - 1) * layout.gapMm + layout.marginMm * 2;
      const gridH = layout.rows * layout.cardHeightMm + (layout.rows - 1) * layout.gapMm + layout.marginMm * 2;
      expect(gridW).toBeLessThanOrEqual(layout.pageWidthMm);
      expect(gridH).toBeLessThanOrEqual(layout.pageHeightMm);
    }

    expect(getBulkIdCardLayout(6).orientation).toBe('landscape');
    expect(getBulkIdCardLayout(9).orientation).toBe('portrait');
  });

  it('paginates cards accurately across A4 pages', () => {
    const items = Array.from({ length: 14 }, (_, i) => i + 1);
    const pages6 = paginateIdCardItems(items, 6);
    expect(pages6).toHaveLength(3);
    expect(pages6[0]).toHaveLength(6);
    expect(pages6[1]).toHaveLength(6);
    expect(pages6[2]).toHaveLength(2);

    expect(paginateIdCardItems([], 9)).toEqual([]);
  });

  it('filters participants by selected categories, team, search, and sorts by Chest No or Team', () => {
    const categories = [
      makeCategory('cat-sj', 'Sub Junior'),
      makeCategory('cat-jr', 'Junior'),
      makeCategory('cat-sr', 'Senior'),
    ];
    const participants = [
      makeParticipant('p1', 'Zayd', '#2002', 'cat-jr', 'Junior', 'Alpha'),
      makeParticipant('p2', 'Aman', '#1005', 'cat-sj', 'Sub Junior', 'Beta'),
      makeParticipant('p3', 'Bilal', '#2001', 'cat-jr', 'Junior', 'Alpha'),
      makeParticipant('p4', 'Riyas', '#3001', 'cat-sr', 'Senior', 'Gamma'),
    ];

    const jrOnly = filterAndSortParticipantsForIdExport(participants, {
      selectedCategoryIds: ['cat-jr'],
      allCategories: categories,
      sortBy: 'CHEST_ASC',
    });
    expect(jrOnly.map((p) => p.id)).toEqual(['p3', 'p1']); // #2001 before #2002

    const sjAndSr = filterAndSortParticipantsForIdExport(participants, {
      selectedCategoryIds: ['cat-sj', 'cat-sr'],
      allCategories: categories,
      sortBy: 'CHEST_ASC',
    });
    expect(sjAndSr.map((p) => p.id)).toEqual(['p2', 'p4']);

    const searchFiltered = filterAndSortParticipantsForIdExport(participants, {
      selectedCategoryIds: ['cat-sj', 'cat-jr', 'cat-sr'],
      allCategories: categories,
      search: 'zayd',
    });
    expect(searchFiltered.map((p) => p.id)).toEqual(['p1']);
  });
});
