import { randomInt } from 'node:crypto';
import {
  codeLetterToIndex,
  getNextAvailableCodeLetter,
  indexToCodeLetter,
  MAX_CODE_LETTER_INDEX,
} from '@/domain/greenRoom';

/**
 * Server-only: choose uniformly from unused codes in A..N, where N is the
 * active Code Letter pool size (in two-stage flow, strictly the number of
 * REPORTED contestants so zero gaps exist).
 */
export function getRandomAvailableCodeLetter(
  usedCodes: Iterable<string>,
  poolCount: number,
  chooseIndex: (exclusiveUpperBound: number) => number = randomInt
): string {
  if (!Number.isSafeInteger(poolCount) || poolCount < 1) {
    throw new Error('Validation Error: No approved competition entries are available for code assignment.');
  }
  if (poolCount > MAX_CODE_LETTER_INDEX + 1) {
    throw new Error('Validation Error: Competition exceeds the supported code-letter capacity (A-ZZ).');
  }
  const occupied = new Set(Array.from(usedCodes, code => code.trim().toUpperCase()));
  const available = Array.from({ length: poolCount }, (_, index) => indexToCodeLetter(index))
    .filter(code => !occupied.has(code));
  if (!available.length) {
    throw new Error('Conflict Error: Every code letter for this competition has already been assigned.');
  }
  const selection = chooseIndex(available.length);
  if (!Number.isInteger(selection) || selection < 0 || selection >= available.length) {
    throw new Error('Security Error: Invalid random code-letter selection.');
  }
  return available[selection];
}

export interface ShuffledCodeAllocation {
  registrationId: string;
  codeLetter: string;
  codeIndex: number;
}

/**
 * Server-only: randomly shuffles all remaining unused codes in 0..poolCount-1
 * and allocates one contiguous code letter per pending reported contestant.
 * Guarantees A..ReportedCount coverage with zero gaps.
 */
export function allocateShuffledCodeLetters(
  pendingRegistrationIds: string[],
  usedCodes: Iterable<string>,
  poolCount: number,
  chooseIndex: (exclusiveUpperBound: number) => number = randomInt
): ShuffledCodeAllocation[] {
  if (pendingRegistrationIds.length === 0) {
    return [];
  }
  if (!Number.isSafeInteger(poolCount) || poolCount < 1) {
    throw new Error('Validation Error: At least one reported contestant is required before allocating Code Letters.');
  }
  if (poolCount > MAX_CODE_LETTER_INDEX + 1) {
    throw new Error('Validation Error: Competition exceeds the supported code-letter capacity (A-ZZ).');
  }

  const occupied = new Set(Array.from(usedCodes, code => code.trim().toUpperCase()));
  const available = Array.from({ length: poolCount }, (_, index) => indexToCodeLetter(index))
    .filter(code => !occupied.has(code));

  if (available.length < pendingRegistrationIds.length) {
    throw new Error(
      `Conflict Error: Only ${available.length} Code Letters remain in A..${indexToCodeLetter(poolCount - 1)}, cannot allocate ${pendingRegistrationIds.length} contestants.`
    );
  }

  for (let i = available.length - 1; i > 0; i -= 1) {
    const swapIdx = chooseIndex(i + 1);
    if (!Number.isInteger(swapIdx) || swapIdx < 0 || swapIdx > i) {
      throw new Error('Security Error: Invalid random code-letter shuffle selection.');
    }
    const tmp = available[i];
    available[i] = available[swapIdx];
    available[swapIdx] = tmp;
  }

  return pendingRegistrationIds.map((registrationId, idx) => {
    const codeLetter = available[idx];
    return {
      registrationId,
      codeLetter,
      codeIndex: codeLetterToIndex(codeLetter),
    };
  });
}

/**
 * Assigns the next contiguous Code Letter (e.g. 'I' after A..H) for a late arrival
 * admitted after Stage 2 allocation without invalidating already-printed slips.
 */
export function getNextSequentialCodeLetterForLateArrival(usedCodes: Iterable<string>): string {
  return getNextAvailableCodeLetter(usedCodes);
}
