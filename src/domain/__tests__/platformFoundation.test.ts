import { describe, expect, it } from 'vitest';
import {
  isPublicSectionEnabled,
  isValidFestivalSlug,
  resolveLocalizedThemeText,
  validateChampionshipDivisions,
  validateFestivalRecordInput,
  validatePublicThemePatch,
  validateScoringProfile,
  type ScoringProfileSettings,
} from '@/domain/platformConfig';
import {
  assignCompetitionPositionsWithPolicy,
  calculateGradeFromPercentage,
  calculateGradeFromPercentageWithProfile,
  evaluateCompetitionEntries,
  evaluateCompetitionEntriesWithProfile,
  getChampionshipPoints,
  getChampionshipPointsWithProfile,
  SAHITHYOLSAV_LEGACY_SCORING_PROFILE,
  type Grade,
  type PrizePosition,
} from '@/domain/scoring';
import {
  buildConfiguredDivisionTeamStandings,
  resolveConfiguredDivision,
} from '@/domain/publicChampionship';
import { festivalCalendarDate, getFestivalStatus } from '@/domain/festivalSettings';
import {
  PRIMARY_FESTIVAL_ID,
  SINGLE_FEST_PORTAL_URLS,
} from '@/lib/festival/scope';
import type { CompetitionResult, PublicThemeSettings, Team } from '@/types/fest';

describe('Phase 1 — Single-Festival Config, Scope & Scoring Foundation', () => {
  describe('Festival slugs, theme patches, localization & section toggles', () => {
    it('validates festival slugs and rejects reserved or malformed slugs', () => {
      expect(isValidFestivalSlug('2018')).toBe(true);
      expect(isValidFestivalSlug('sahithyolsav-2019')).toBe(true);
      expect(isValidFestivalSlug('admin')).toBe(false);
      expect(isValidFestivalSlug('super-admin')).toBe(false);
      expect(isValidFestivalSlug('login')).toBe(false);
      expect(isValidFestivalSlug('api')).toBe(false);
      expect(isValidFestivalSlug('x')).toBe(false);
      expect(isValidFestivalSlug('../2019')).toBe(false);

      expect(validateFestivalRecordInput({ slug: ' 2019 ', name: 'Fest 2019', year: '2019' })).toEqual({
        slug: '2019',
        name: 'Fest 2019',
        year: '2019',
      });
      expect(() => validateFestivalRecordInput({ slug: 'admin', name: 'Bad', year: '2019' })).toThrow();
      expect(() => validateFestivalRecordInput({ slug: '2019', name: 'Bad', year: 'abc' })).toThrow();
    });

    it('validates publicTheme patches including en/ml/ar localized content, colors, and section toggles', () => {
      const patch = validatePublicThemePatch({
        primaryColor: '#1D4ED8',
        secondaryColor: '#0F172A',
        accentColor: '#F59E0B',
        defaultLocale: 'ml',
        enabledLocales: ['en', 'ml', 'ar'],
        publicSections: {
          hero: true,
          championship: false,
          gallery: false,
        },
        localizedContent: {
          ml: { festivalName: 'സാഹിത്യോത്സവ് 2019', tagline: 'കലയുടെ വസന്തം' },
          ar: { festivalName: 'مهرجان الأدب 2019' },
        },
      });

      expect(patch.primaryColor).toBe('#1D4ED8');
      expect(patch.showHouseChampionshipLeaderboard).toBe(false);
      expect(patch.enabledLocales).toEqual(['en', 'ml', 'ar']);
      expect(patch.localizedContent?.ml?.festivalName).toBe('സാഹിത്യോത്സവ് 2019');

      expect(() => validatePublicThemePatch({ primaryColor: 'red' })).toThrow(/hex color/i);
      expect(() => validatePublicThemePatch({ logoUrl: 'http://insecure.example.com/logo.png' })).toThrow(/HTTPS/i);
    });

    it('resolves localized text and defaults omitted public sections to visible', () => {
      const theme: PublicThemeSettings = {
        festivalName: 'Fest 2019',
        institutionName: 'Campus Hub',
        tagline: 'Art & Letters',
        year: '2019',
        primaryColor: '#2563EB',
        secondaryColor: '#111111',
        accentColor: '#D97706',
        headingFont: 'Montserrat',
        bodyFont: 'Montserrat',
        fontFamily: 'Montserrat',
        backgroundStyle: 'clean-white',
        cardStyle: 'elevated',
        heroBannerText: 'Welcome',
        defaultLocale: 'en',
        enabledLocales: ['en', 'ml', 'ar'],
        localizedContent: {
          ml: { festivalName: 'ഫെസ്റ്റ് 2019' },
          ar: { festivalName: 'مهرجان 2019' },
        },
        publicSections: { gallery: false },
      };

      expect(resolveLocalizedThemeText(theme, 'ml').festivalName).toBe('ഫെസ്റ്റ് 2019');
      expect(resolveLocalizedThemeText(theme, 'ml').institutionName).toBe('Campus Hub');
      expect(resolveLocalizedThemeText(theme, 'ar').festivalName).toBe('مهرجان 2019');
      expect(isPublicSectionEnabled(theme, 'gallery')).toBe(false);
      expect(isPublicSectionEnabled(theme, 'results')).toBe(true);
      expect(isPublicSectionEnabled({ showHouseChampionshipLeaderboard: false }, 'championship')).toBe(false);
    });
  });

  describe('Single-festival scope & portal URL resolution', () => {
    it('resolves primary festival ID and flat portal URLs cleanly', () => {
      expect(PRIMARY_FESTIVAL_ID).toBe('primary');
      expect(SINGLE_FEST_PORTAL_URLS.publicHome).toBe('/');
      expect(SINGLE_FEST_PORTAL_URLS.publicChampionship).toBe('/public/championship');
      expect(SINGLE_FEST_PORTAL_URLS.login).toBe('/login');
      expect(SINGLE_FEST_PORTAL_URLS.adminDashboard).toBe('/admin');
      expect(SINGLE_FEST_PORTAL_URLS.teamPortal).toBe('/team');
      expect(SINGLE_FEST_PORTAL_URLS.judgeLogin).toBe('/judge/login');
      expect(SINGLE_FEST_PORTAL_URLS.participantLogin).toBe('/participant/login');
    });
  });

  describe('Scoring profile compatibility & custom rulebooks', () => {
    it('matches all 40 legacy Sahithyolsav combinations and grade boundaries identically', () => {
      const grades: Grade[] = ['A+', 'A', 'B', 'C', 'NO_GRADE'];
      const positions: PrizePosition[] = [1, 2, 3, 'NO_PRIZE'];

      for (const compType of ['SOLO', 'GROUP'] as const) {
        for (const grade of grades) {
          for (const pos of positions) {
            expect(getChampionshipPointsWithProfile(compType, grade, pos, SAHITHYOLSAV_LEGACY_SCORING_PROFILE))
              .toBe(getChampionshipPoints(compType, grade, pos));
          }
        }
      }

      for (const pct of [0, 49.99, 50, 59.99, 60, 69.99, 70, 89.99, 90, 100]) {
        expect(calculateGradeFromPercentageWithProfile(pct, SAHITHYOLSAV_LEGACY_SCORING_PROFILE))
          .toBe(calculateGradeFromPercentage(pct));
      }

      const sample = [
        { registrationId: 'r1', bib: '#101', teamId: 't1', teamCode: 'T1', candidateName: 'A', score: 92, position: 1 as const },
        { registrationId: 'r2', bib: '#102', teamId: 't2', teamCode: 'T2', candidateName: 'B', score: 74, position: 2 as const },
      ];
      const legacy = evaluateCompetitionEntries('SOLO', sample, 100);
      const profiled = evaluateCompetitionEntriesWithProfile('SOLO', sample, 100, SAHITHYOLSAV_LEGACY_SCORING_PROFILE);
      expect(profiled[0]).toMatchObject({ ...legacy[0], scoringProfileId: 'sahithyolsav-v1', scoringProfileVersion: 1 });
      expect(profiled[1]).toMatchObject({ ...legacy[1], scoringProfileId: 'sahithyolsav-v1', scoringProfileVersion: 1 });
    });

    it('validates custom scoring profiles and supports configurable tie-breaker policies', () => {
      const customProfile: ScoringProfileSettings = {
        ...SAHITHYOLSAV_LEGACY_SCORING_PROFILE,
        id: 'custom-2019',
        name: 'Custom 2019 Profile',
        version: 2,
        isLegacyPreset: false,
        gradeBoundaries: [
          { grade: 'A+', minPercentage: 85 },
          { grade: 'A', minPercentage: 75 },
          { grade: 'B', minPercentage: 60 },
          { grade: 'C', minPercentage: 45 },
        ],
        pointsMatrix: {
          ...SAHITHYOLSAV_LEGACY_SCORING_PROFILE.pointsMatrix,
          SOLO: {
            ...SAHITHYOLSAV_LEGACY_SCORING_PROFILE.pointsMatrix.SOLO,
            'A+': { 1: 15, 2: 12, 3: 10, NO_PRIZE: 5 },
          },
        },
        tieBreakerPolicy: 'STANDARD_COMPETITION_RANK',
      };

      expect(() => validateScoringProfile(customProfile)).not.toThrow();
      expect(calculateGradeFromPercentageWithProfile(86, customProfile)).toBe('A+');
      expect(getChampionshipPointsWithProfile('SOLO', 'A+', 1, customProfile)).toBe(15);

      const tiedEntries = [
        { id: 'a', score: 90, primaryCriterionScore: 25 },
        { id: 'b', score: 90, primaryCriterionScore: 30 },
        { id: 'c', score: 85, primaryCriterionScore: 20 },
      ];

      expect(assignCompetitionPositionsWithPolicy(tiedEntries, 'SHARED_DENSE_RANK').map(e => [e.id, e.rank]))
        .toEqual([['a', 1], ['b', 1], ['c', 2]]);

      expect(assignCompetitionPositionsWithPolicy(tiedEntries, 'STANDARD_COMPETITION_RANK').map(e => [e.id, e.rank]))
        .toEqual([['a', 1], ['b', 1], ['c', 3]]);

      expect(assignCompetitionPositionsWithPolicy(tiedEntries, 'PRIMARY_CRITERION_TIEBREAK').map(e => [e.id, e.rank]))
        .toEqual([['b', 1], ['a', 2], ['c', 3]]);

      expect(() =>
        validateScoringProfile({
          ...customProfile,
          gradeBoundaries: [
            { grade: 'A+', minPercentage: 70 },
            { grade: 'A', minPercentage: 80 },
          ],
        })
      ).toThrow(/strictly descending/i);
    });
  });

  describe('Dynamic championship divisions & configurable timezones', () => {
    it('evaluates custom client divisions and respects configured timezones', () => {
      const divisions = validateChampionshipDivisions([
        { id: 'PRIMARY', label: 'Primary', categoryNames: ['Lower Primary', 'Upper Primary'] },
        { id: 'COLLEGE', label: 'College', categoryNames: ['Degree', 'PG'] },
      ]);

      expect(resolveConfiguredDivision('Upper Primary', divisions)).toBe('PRIMARY');
      expect(resolveConfiguredDivision('Degree', divisions)).toBe('COLLEGE');
      expect(resolveConfiguredDivision('Unknown', divisions)).toBeNull();

      const teamA: Team = {
        id: 't-a', code: 'A', name: 'Alpha', color: '#111111',
        managerName: '', managerEmail: '', managerPhone: '', zone: '',
        contestantsCount: 0, eventsCount: 0, totalPoints: 0, soloPoints: 0,
        groupPoints: 0, rank: 1, firstCount: 0, secondCount: 0, thirdCount: 0, portalAccess: true,
      };
      const results: CompetitionResult[] = [
        {
          id: 'res-1', competitionId: 'c1', competitionCode: 'C1', competitionName: 'Recitation',
          categoryName: 'Upper Primary', type: 'SOLO', stageName: 'Stage 1',
          marksStatus: 'COMPLETE', resultStatus: 'PUBLISHED', posterReleased: false,
          ranks: [{
            rank: 1, registrationId: 'reg-1', bib: '#1', candidateName: 'X',
            teamId: 't-a', teamCode: 'A', teamName: 'Alpha', teamColor: '#111111',
            score: 95, grade: 'A+', officialPoints: 11, totalEarnedPoints: 11,
          }],
        },
      ];

      const standings = buildConfiguredDivisionTeamStandings([teamA], results, 'PRIMARY', divisions);
      expect(standings).toHaveLength(1);
      expect(standings[0].totalPoints).toBe(11);

      // 2026-10-16T20:00:00Z is 2026-10-17 in Asia/Kolkata (+05:30), 2026-10-16 in America/New_York (-04:00)
      const instant = new Date('2026-10-16T20:00:00.000Z');
      expect(festivalCalendarDate('Asia/Kolkata', instant)).toBe('2026-10-17');
      expect(festivalCalendarDate('America/New_York', instant)).toBe('2026-10-16');
      expect(getFestivalStatus({ festivalStartDate: '2026-10-16', festivalEndDate: '2026-10-18', timezone: 'America/New_York' }, '2026-10-16').label)
        .toBe('LIVE · Day 1 of 3');
    });
  });
});
