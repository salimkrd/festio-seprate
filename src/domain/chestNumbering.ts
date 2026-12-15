import { isOpenCategoryPolicy, resolveCategoryEligibilityPolicy } from '@/domain/eligibility';
import type { Category, CategoryParticipantEligibility } from '@/types/fest';

export interface CategoryChestConfigLike {
  id: string;
  name?: string;
  code?: string;
  ageRange?: string;
  classRange?: string;
  participantEligibility?: CategoryParticipantEligibility;
  eligibleCategoryIds?: string[];
  chestNumberStart?: number;
  chestNumberMode?: 'AUTO' | 'MANUAL';
  createdAt?: string;
}

export function isOpenToAllCategory(cat: CategoryChestConfigLike): boolean {
  return isOpenCategoryPolicy(resolveCategoryEligibilityPolicy(cat as unknown as Category));
}

export function parseChestNumberValue(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const match = /^#?(\d+)$/.exec(raw.trim());
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function formatChestNumber(num: number): string {
  return `#${Math.max(1, Math.trunc(num))}`;
}

export function getParticipantChestCounterDocId(categoryId: string): string {
  return `participantChest_${categoryId.trim()}`;
}

function parseLowestClassRank(classRange?: string): number | null {
  const raw = (classRange || '').trim().toLowerCase();
  if (!raw) return null;

  if (/\bkg\b|\blkg\b|\bukg\b|\bnursery\b|\bpre[- ]?primary\b/.test(raw)) return 0;
  if (/\+1|\b11\b|\bxi\b/.test(raw)) return 11;
  if (/\+2|\b12\b|\bxii\b/.test(raw)) return 12;
  if (/\bug\b|\bdegree\b|\bbachelor\b/.test(raw)) return 13;
  if (/\bpg\b|\bmaster\b/.test(raw)) return 16;

  const nums = Array.from(raw.matchAll(/\d+/g))
    .map((m) => Number(m[0]))
    .filter((n) => n >= 1 && n <= 20);
  if (nums.length > 0) return Math.min(...nums);
  return null;
}

function parseLowestAgeRank(ageRange?: string): number | null {
  const raw = (ageRange || '').trim().toLowerCase();
  if (!raw) return null;
  const nums = Array.from(raw.matchAll(/\d+/g))
    .map((m) => Number(m[0]))
    .filter((n) => n >= 2 && n <= 99);
  if (nums.length > 0) return Math.min(...nums);
  return null;
}

function inferKeywordTierRank(name?: string, code?: string): number | null {
  const text = `${name || ''} ${code || ''}`.toLowerCase();
  if (!text.trim()) return null;

  // Check more specific multi-word phrases first so "sub junior" does not match "junior"
  if (/kiddies|kiddie|\bkids\b|pre[- ]?primary|nursery|cat[-_]?kd/.test(text)) return 10;
  if (/sub[- ]?junior|subjunior|lower\s*primary|\blp\b|cat[-_]?sj/.test(text)) return 20;
  if (/super[- ]?senior|supersenior|higher\s*secondary|\bhss\b|masters?\b|\bpg\b|cat[-_]?ss|cat[-_]?mst/.test(text)) return 50;
  if (/\bjunior\b|upper\s*primary|\bup\b|cat[-_]?jr/.test(text)) return 30;
  if (/\bsenior\b|high\s*school|\bhs\b|\bsecondary\b|\bug\b|cat[-_]?sr/.test(text)) return 40;
  if (/\bgeneral\b|\bopen\b|campus[- ]?wide|cat[-_]?gen/.test(text)) return 60;

  return null;
}

/**
 * Computes a deterministic ordering key for categories from smallest/youngest to largest,
 * falling back cleanly to creation timestamp or input order for zone-based/custom categories.
 */
export function getCategorySortScore(
  cat: CategoryChestConfigLike,
  fallbackIndex: number
): [number, number, string, number] {
  const classNum = parseLowestClassRank(cat.classRange);
  if (classNum !== null) {
    return [0, classNum, cat.createdAt || '', fallbackIndex];
  }

  const ageNum = parseLowestAgeRank(cat.ageRange);
  if (ageNum !== null) {
    return [1, ageNum, cat.createdAt || '', fallbackIndex];
  }

  const keywordRank = inferKeywordTierRank(cat.name, cat.code);
  if (keywordRank !== null) {
    return [2, keywordRank, cat.createdAt || '', fallbackIndex];
  }

  return [3, fallbackIndex, cat.createdAt || '', fallbackIndex];
}

/**
 * Resolves the starting chest number (1001, 2001, 3001, ...) for CATEGORY_ONLY categories.
 * OPEN_TO_ALL categories (e.g. General) do not directly enroll participants and are omitted
 * so they never consume a 1000-series chest block.
 */
export function resolveCategoryChestStarts(
  categories: readonly CategoryChestConfigLike[]
): Map<string, number> {
  const resolved = new Map<string, number>();
  const usedBlocks = new Set<number>();

  const eligibleCategories = categories.filter((cat) => !isOpenToAllCategory(cat));

  for (const cat of eligibleCategories) {
    const explicit = Number(cat.chestNumberStart);
    if (Number.isInteger(explicit) && explicit >= 1) {
      resolved.set(cat.id, explicit);
      usedBlocks.add(Math.floor((explicit - 1) / 1000));
    }
  }

  const unassigned = eligibleCategories
    .map((cat, idx) => ({ cat, idx, score: getCategorySortScore(cat, idx) }))
    .filter(({ cat }) => !resolved.has(cat.id))
    .sort((a, b) => {
      if (a.score[0] !== b.score[0]) return a.score[0] - b.score[0];
      if (a.score[1] !== b.score[1]) return a.score[1] - b.score[1];
      if (a.score[2] !== b.score[2]) return a.score[2].localeCompare(b.score[2]);
      return a.score[3] - b.score[3];
    });

  let nextBlock = 1;
  for (const { cat } of unassigned) {
    while (usedBlocks.has(nextBlock)) {
      nextBlock += 1;
    }
    const start = nextBlock * 1000 + 1; // 1001, 2001, 3001, 4001...
    resolved.set(cat.id, start);
    usedBlocks.add(nextBlock);
    nextBlock += 1;
  }

  return resolved;
}

/**
 * Rebalances `chestNumberStart` for AUTO-mode categories that have 0 enrolled participants
 * whenever a new category (e.g. Class 4 added after PG) or category update changes the tier order.
 * Categories that are MANUAL, OPEN_TO_ALL, or already have participants keep their existing start.
 */
export function rebalanceAutoCategoryChestStarts(
  categories: readonly CategoryChestConfigLike[],
  participantCountByCategoryId: ReadonlyMap<string, number>
): Map<string, number | undefined> {
  const lockedForResolve: CategoryChestConfigLike[] = [];
  for (const cat of categories) {
    if (isOpenToAllCategory(cat)) continue;
    const count = participantCountByCategoryId.get(cat.id) || 0;
    const hasExplicitStart = Number.isInteger(Number(cat.chestNumberStart)) && Number(cat.chestNumberStart) >= 1;
    const isLocked = cat.chestNumberMode === 'MANUAL' || (count > 0 && hasExplicitStart);

    lockedForResolve.push(
      isLocked
        ? cat
        : {
            ...cat,
            chestNumberStart: undefined,
          }
    );
  }

  const resolved = resolveCategoryChestStarts(lockedForResolve);
  const result = new Map<string, number | undefined>();
  for (const cat of categories) {
    if (isOpenToAllCategory(cat)) {
      result.set(cat.id, undefined);
    } else {
      result.set(cat.id, resolved.get(cat.id));
    }
  }
  return result;
}

/**
 * Suggests the next available 1000-series starting chest number (1001, 2001, 3001...)
 * when creating a new CATEGORY_ONLY category.
 */
export function suggestNextChestNumberStart(
  existingCategories: readonly CategoryChestConfigLike[]
): number {
  const resolved = resolveCategoryChestStarts(existingCategories);
  const usedBlocks = new Set<number>();
  for (const start of resolved.values()) {
    usedBlocks.add(Math.floor((start - 1) / 1000));
  }
  let candidateBlock = 1;
  while (usedBlocks.has(candidateBlock)) {
    candidateBlock += 1;
  }
  return candidateBlock * 1000 + 1;
}

/**
 * Computes the next unused chest number within a category's assigned series,
 * avoiding any collision with existing participants in the festival.
 */
export function computeNextCategoryChestNumber(params: {
  categoryId: string;
  allCategories: readonly CategoryChestConfigLike[];
  existingParticipants: ReadonlyArray<{ categoryId?: string; bib?: string }>;
  counterLastValue?: number;
}): number {
  const starts = resolveCategoryChestStarts(params.allCategories);
  let categoryStart = starts.get(params.categoryId);
  if (!categoryStart) {
    // Fallback for legacy/open categories if a participant is ever assigned directly
    const maxAssignedBlock = Array.from(starts.values()).reduce(
      (maxB, s) => Math.max(maxB, Math.floor((s - 1) / 1000)),
      0
    );
    categoryStart = (maxAssignedBlock + 1) * 1000 + 1;
  }

  const allUsedNumbers = new Set<number>();
  let maxInCategorySeries = categoryStart - 1;

  for (const p of params.existingParticipants) {
    const num = parseChestNumberValue(p.bib);
    if (num === null) continue;
    allUsedNumbers.add(num);
    if (p.categoryId === params.categoryId && num >= categoryStart) {
      if (num > maxInCategorySeries) {
        maxInCategorySeries = num;
      }
    }
  }

  const counterVal = Number(params.counterLastValue);
  let candidate = Math.max(
    categoryStart,
    maxInCategorySeries + 1,
    Number.isInteger(counterVal) && counterVal >= categoryStart - 1 ? counterVal + 1 : categoryStart
  );

  while (allUsedNumbers.has(candidate)) {
    candidate += 1;
  }
  return candidate;
}
