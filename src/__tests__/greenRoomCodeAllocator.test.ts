import { describe, it, expect } from 'vitest';
import {
  allocateShuffledCodeLetters,
  getNextSequentialCodeLetterForLateArrival,
  getRandomAvailableCodeLetter,
} from '@/services/greenRoomCodeAllocator';

describe('Random Green Room Code Letters', () => {
  it('permits every letter A-C as the FIRST code with 3 approved entries', () => {
    expect([0, 1, 2].map(i => getRandomAvailableCodeLetter([], 3, () => i))).toEqual(['A', 'B', 'C']);
  });
  it('permits every letter A-E as the FIRST code with 5 approved entries', () => {
    expect([0, 1, 2, 3, 4].map(i => getRandomAvailableCodeLetter([], 5, () => i))).toEqual(['A', 'B', 'C', 'D', 'E']);
  });
  it('excludes previously assigned letters and fills the pool without collisions', () => {
    expect(getRandomAvailableCodeLetter(['A', 'D'], 5, () => 0)).toBe('B');
    expect(getRandomAvailableCodeLetter(['A', 'D'], 5, () => 1)).toBe('C');
    expect(getRandomAvailableCodeLetter(['A', 'D'], 5, () => 2)).toBe('E');
    expect(() => getRandomAvailableCodeLetter(['A', 'B', 'C'], 3)).toThrow(/already been assigned/);
  });
  it('supports codes AA..ZZ and rejects invalid competition sizes', () => {
    expect(getRandomAvailableCodeLetter([], 27, () => 26)).toBe('AA');
    expect(getRandomAvailableCodeLetter([], 702, () => 701)).toBe('ZZ');
    expect(() => getRandomAvailableCodeLetter([], 703)).toThrow(/capacity/);
    expect(() => getRandomAvailableCodeLetter([], 0)).toThrow(/No approved/);
  });

  it('batch-allocates strictly A..H (zero gaps) when 8 of 10 registered contestants report', () => {
    const reportedRegs = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8'];
    const allocations = allocateShuffledCodeLetters(reportedRegs, [], 8);
    expect(allocations).toHaveLength(8);

    const assignedLetters = allocations.map(a => a.codeLetter).sort();
    expect(assignedLetters).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    expect(assignedLetters).not.toContain('I');
    expect(assignedLetters).not.toContain('J');
  });

  it('assigns remaining reported contestants without colliding with spin-wheel codes', () => {
    const remaining = ['r4', 'r5', 'r6'];
    const allocations = allocateShuffledCodeLetters(remaining, ['B', 'E', 'A'], 6);
    const assigned = allocations.map(a => a.codeLetter).sort();
    expect(assigned).toEqual(['C', 'D', 'F']);
  });

  it('assigns the next contiguous letter I for Option A late arrival after A..H', () => {
    expect(
      getNextSequentialCodeLetterForLateArrival(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'])
    ).toBe('I');
  });
});
