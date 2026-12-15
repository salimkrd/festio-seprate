import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { writeAuditLog } from '@/lib/supabase/audit';
import {
  rowToCategoryRecord,
  rowToCompetitionRecord,
  rowToParticipantRecord,
  rowToTeamRecord,
} from '@/lib/supabase/mappers';
import { PRIMARY_FESTIVAL_ID } from '@/lib/festival/scope';
import { getNextCompetitionCode, normalizeCompetitionCode } from '@/domain/competitionCode';
import type { Database, Json } from '@/types/supabase';
import {
  isOpenCategoryPolicy,
  normalizeEligibleCategoryIds,
  resolveCategoryEligibilityPolicy,
} from '@/domain/eligibility';
import {
  computeNextCategoryChestNumber,
  formatChestNumber,
  getParticipantChestCounterDocId,
  resolveCategoryChestStarts,
  type CategoryChestConfigLike,
} from '@/domain/chestNumbering';
import { TeamService } from '@/services/teamService';
import type {
  Category,
  CategoryParticipantEligibility,
  Competition,
  CompetitionPerformanceMode,
  CompetitionType,
  JudgingCriterion,
  Participant,
  Team,
} from '@/types/fest';
import type { FirestoreTeamPrivate } from '@/types/firestore';

export type ImportSheetKey = 'categories' | 'teams' | 'competitions' | 'participants';

export interface ImportIssue {
  sheet: ImportSheetKey | 'workbook';
  rowNumber: number;
  message: string;
}

export interface ParsedCategoryRow {
  rowNumber: number;
  code: string;
  name: string;
  ageRange: string;
  classRange: string;
  eligibility: string;
  participantEligibility: CategoryParticipantEligibility;
  eligibleCategoriesRaw?: string;
  chestNumberStart?: number;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface ParsedTeamRow {
  rowNumber: number;
  code: string;
  name: string;
  color: string;
  zone: string;
  status: 'ACTIVE' | 'DISABLED';
}

export interface ParsedCompetitionRow {
  rowNumber: number;
  code: string;
  name: string;
  categoryCode: string;
  categoryName: string;
  type: CompetitionType;
  performanceMode: CompetitionPerformanceMode;
  groupSize: number;
  durationMinutes: number;
  maxEntriesPerTeam: number;
  criteria: JudgingCriterion[];
}

export interface ParsedParticipantRow {
  rowNumber: number;
  name: string;
  teamCode: string;
  teamName: string;
  categoryCode: string;
  categoryName: string;
  classGrade: string;
  dob: string;
  place: string;
  phone: string;
  email: string;
  remarks: string;
  erpExternalId?: string;
}

export interface ParsedSetupWorkbook {
  categories: ParsedCategoryRow[];
  teams: ParsedTeamRow[];
  competitions: ParsedCompetitionRow[];
  participants: ParsedParticipantRow[];
  detectedSheets: ImportSheetKey[];
}

export interface EntityImportSummary {
  totalRows: number;
  toCreate: number;
  skippedDuplicates: number;
  errors: number;
}

export interface BulkImportPreviewResult {
  canCommit: boolean;
  detectedSheets: ImportSheetKey[];
  summary: Record<ImportSheetKey, EntityImportSummary>;
  errors: ImportIssue[];
  warnings: ImportIssue[];
  sampleCreates: {
    categories: Array<{ code: string; name: string }>;
    teams: Array<{ code: string; name: string }>;
    competitions: Array<{ code: string; name: string; categoryName: string; type: CompetitionType }>;
    participants: Array<{ name: string; teamCode: string; categoryName: string; dob: string }>;
  };
}

export interface CategoryChestRangeSummary {
  categoryId: string;
  categoryName: string;
  from: string;
  to: string;
}

export interface BulkImportCommitResult extends BulkImportPreviewResult {
  committed: true;
  createdCounts: Record<ImportSheetKey, number>;
  assignedChestRanges?: CategoryChestRangeSummary[];
}

const DEFAULT_TEAM_PALETTE = [
  '#2563EB',
  '#0D9488',
  '#D97706',
  '#DC2626',
  '#7C3AED',
  '#059669',
  '#DB2777',
  '#4F46E5',
];

export const DEFAULT_JUDGING_CRITERIA: JudgingCriterion[] = [
  { id: 'cr-1', name: 'Subject Mastery & Accuracy', maxMarks: 35 },
  { id: 'cr-2', name: 'Artistic Delivery & Articulation', maxMarks: 35 },
  { id: 'cr-3', name: 'Overall Impression & Timing', maxMarks: 30 },
];

function normalizeHeaderKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (value instanceof Date) {
    const year = value.getUTCFullYear();
    const month = String(value.getUTCMonth() + 1).padStart(2, '0');
    const day = String(value.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text || '').join('').trim();
    }
    if ('text' in value && typeof value.text === 'string') {
      return value.text.trim();
    }
    if ('result' in value && value.result !== undefined) {
      return cellToString(value.result as ExcelJS.CellValue);
    }
  }
  return String(value).trim();
}

export function normalizeDobValue(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const year = raw.getUTCFullYear();
    const month = String(raw.getUTCMonth() + 1).padStart(2, '0');
    const day = String(raw.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1000 && raw < 100000) {
    // Excel serial date (epoch 1899-12-30)
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(raw) * 86400000;
    const d = new Date(utcMs);
    return d.toISOString().slice(0, 10);
  }
  const str = String(raw).trim();
  if (!str) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;

  // Support YYYY/MM/DD or YYYY.MM.DD
  const ymdSlash = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/.exec(str);
  if (ymdSlash) {
    return `${ymdSlash[1]}-${ymdSlash[2].padStart(2, '0')}-${ymdSlash[3].padStart(2, '0')}`;
  }

  // Support DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(str);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // Fallback ISO timestamp prefix
  if (/^\d{4}-\d{2}-\d{2}T/.test(str)) {
    return str.slice(0, 10);
  }
  return str;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function parseCriteriaString(raw: string): JudgingCriterion[] {
  const clean = raw.trim();
  if (!clean) {
    return DEFAULT_JUDGING_CRITERIA.map((c) => ({ ...c }));
  }

  if (clean.startsWith('[')) {
    try {
      const parsed = JSON.parse(clean) as Array<{ id?: string; name?: string; maxMarks?: number }>;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const list = parsed
          .map((item, idx) => ({
            id: item.id?.trim() || `cr-${idx + 1}`,
            name: String(item.name || '').trim(),
            maxMarks: Math.max(1, Number(item.maxMarks) || 25),
          }))
          .filter((c) => c.name.length > 0);
        if (list.length > 0) return list;
      }
    } catch {
      // Fall through to delimiter format
    }
  }

  const parts = clean
    .split(/[;\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const criteria: JudgingCriterion[] = [];
  parts.forEach((part, idx) => {
    const colonIdx = part.lastIndexOf(':');
    if (colonIdx > 0) {
      const name = part.slice(0, colonIdx).trim();
      const marks = Number(part.slice(colonIdx + 1).trim());
      if (name && Number.isFinite(marks) && marks > 0) {
        criteria.push({ id: `cr-${idx + 1}`, name, maxMarks: Math.round(marks) });
      }
    } else if (part) {
      criteria.push({ id: `cr-${idx + 1}`, name: part, maxMarks: 25 });
    }
  });

  return criteria.length > 0 ? criteria : DEFAULT_JUDGING_CRITERIA.map((c) => ({ ...c }));
}

function readSheetRows(sheet: ExcelJS.Worksheet): Array<{ rowNumber: number; record: Record<string, string> }> {
  const headerRow = sheet.getRow(1);
  const colToKey = new Map<number, string>();
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const normalized = normalizeHeaderKey(cellToString(cell.value));
    if (normalized) colToKey.set(colNumber, normalized);
  });

  const rows: Array<{ rowNumber: number; record: Record<string, string> }> = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const record: Record<string, string> = {};
    let hasValue = false;
    colToKey.forEach((key, colNumber) => {
      const cell = row.getCell(colNumber);
      const val =
        key.includes('dob') || key.includes('birthdate') || key.includes('dateofbirth')
          ? normalizeDobValue(
              typeof cell.value === 'object' && cell.value && 'result' in cell.value
                ? cell.value.result
                : cell.value
            )
          : cellToString(cell.value);
      if (val) hasValue = true;
      record[key] = val;
    });
    if (hasValue) {
      rows.push({ rowNumber, record });
    }
  });
  return rows;
}

function pickField(record: Record<string, string>, aliases: string[]): string {
  for (const alias of aliases) {
    const val = record[normalizeHeaderKey(alias)];
    if (val !== undefined && val !== '') return val;
  }
  return '';
}

function normalizeHexColor(raw: string, fallbackIndex: number): string {
  const clean = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean.toUpperCase()}`;
  return DEFAULT_TEAM_PALETTE[fallbackIndex % DEFAULT_TEAM_PALETTE.length];
}

export async function parseSetupWorkbookBuffer(buffer: Buffer | ArrayBuffer): Promise<ParsedSetupWorkbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as ArrayBuffer);

  const detectedSheets: ImportSheetKey[] = [];
  const categories: ParsedCategoryRow[] = [];
  const teams: ParsedTeamRow[] = [];
  const competitions: ParsedCompetitionRow[] = [];
  const participants: ParsedParticipantRow[] = [];

  for (const sheet of workbook.worksheets) {
    const sheetName = sheet.name.trim().toLowerCase();
    if (sheetName === 'categories' || sheetName === 'category') {
      detectedSheets.push('categories');
      for (const { rowNumber, record } of readSheetRows(sheet)) {
        const rawEligibility = pickField(record, ['participantEligibility', 'eligibilityMode', 'access']).toUpperCase();
        const participantEligibility: CategoryParticipantEligibility =
          rawEligibility === 'OPEN_TO_ALL'
            ? 'OPEN_TO_ALL'
            : rawEligibility === 'OPEN_TO_SELECTED'
              ? 'OPEN_TO_SELECTED'
              : 'CATEGORY_ONLY';
        const eligibleCategoriesRaw = pickField(record, [
          'eligibleCategories',
          'eligibleCategoryCodes',
          'selectedCategories',
          'eligibleCategoryIds',
        ]);
        const rawStatus = pickField(record, ['status']).toUpperCase();
        const rawChestStart = Number(
          pickField(record, ['chestNumberStart', 'chestNoStart', 'chestStart', 'startingChestNo'])
        );
        categories.push({
          rowNumber,
          code: pickField(record, ['code', 'categoryCode']).toUpperCase(),
          name: pickField(record, ['name', 'categoryName', 'title']),
          ageRange: pickField(record, ['ageRange', 'age']),
          classRange: pickField(record, ['classRange', 'classes', 'gradeRange']),
          eligibility: pickField(record, ['eligibility', 'description', 'notes']),
          participantEligibility,
          ...(eligibleCategoriesRaw ? { eligibleCategoriesRaw } : {}),
          ...(Number.isInteger(rawChestStart) && rawChestStart > 0 ? { chestNumberStart: rawChestStart } : {}),
          status: rawStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
        });
      }
    } else if (sheetName === 'teams' || sheetName === 'team' || sheetName === 'houses') {
      detectedSheets.push('teams');
      readSheetRows(sheet).forEach(({ rowNumber, record }, idx) => {
        const name = pickField(record, ['name', 'teamName', 'houseName']);
        const rawCode = pickField(record, ['code', 'teamCode', 'houseCode']).toUpperCase();
        const rawStatus = pickField(record, ['status']).toUpperCase();
        teams.push({
          rowNumber,
          code: rawCode || (name ? TeamService.generateTeamCode(name) : ''),
          name,
          color: normalizeHexColor(pickField(record, ['color', 'hexColor']), idx),
          zone: pickField(record, ['zone', 'wing', 'campus']) || 'Campus Center',
          status: rawStatus === 'DISABLED' ? 'DISABLED' : 'ACTIVE',
        });
      });
    } else if (sheetName === 'competitions' || sheetName === 'competition' || sheetName === 'events') {
      detectedSheets.push('competitions');
      for (const { rowNumber, record } of readSheetRows(sheet)) {
        const rawType = pickField(record, ['type', 'format']).toUpperCase();
        const type: CompetitionType = rawType === 'GROUP' ? 'GROUP' : 'SOLO';
        const rawMode = pickField(record, ['performanceMode', 'mode', 'stageMode']).toUpperCase();
        const performanceMode: CompetitionPerformanceMode =
          rawMode === 'OFF_STAGE' || rawMode === 'OFFSTAGE' || rawMode === 'OFF STAGE'
            ? 'OFF_STAGE'
            : 'STAGE';
        const groupSizeRaw = Number(pickField(record, ['groupSize', 'membersPerGroup']));
        const durationRaw = Number(pickField(record, ['durationMinutes', 'duration']));
        const maxEntriesRaw = Number(pickField(record, ['maxEntriesPerTeam', 'maxEntries']));

        competitions.push({
          rowNumber,
          code: normalizeCompetitionCode(pickField(record, ['code', 'competitionCode'])),
          name: pickField(record, ['name', 'competitionName', 'title']),
          categoryCode: pickField(record, ['categoryCode', 'catCode']).toUpperCase(),
          categoryName: pickField(record, ['categoryName', 'category']),
          type,
          performanceMode,
          groupSize: type === 'GROUP' ? (Number.isFinite(groupSizeRaw) && groupSizeRaw >= 2 ? Math.round(groupSizeRaw) : 2) : 1,
          durationMinutes: Number.isFinite(durationRaw) && durationRaw > 0 ? Math.round(durationRaw) : 60,
          maxEntriesPerTeam: Number.isFinite(maxEntriesRaw) && maxEntriesRaw > 0 ? Math.round(maxEntriesRaw) : 2,
          criteria: parseCriteriaString(pickField(record, ['criteria', 'judgingCriteria'])),
        });
      }
    } else if (sheetName === 'participants' || sheetName === 'participant' || sheetName === 'students') {
      detectedSheets.push('participants');
      for (const { rowNumber, record } of readSheetRows(sheet)) {
        participants.push({
          rowNumber,
          name: pickField(record, ['name', 'participantName', 'studentName', 'fullName']),
          teamCode: pickField(record, ['teamCode', 'houseCode']).toUpperCase(),
          teamName: pickField(record, ['teamName', 'team', 'house', 'houseName']),
          categoryCode: pickField(record, ['categoryCode', 'catCode']).toUpperCase(),
          categoryName: pickField(record, ['categoryName', 'category']),
          classGrade: pickField(record, ['classGrade', 'class', 'grade']),
          dob: pickField(record, ['dob', 'dobyyyymmdd', 'dateOfBirth', 'birthDate']),
          place: pickField(record, ['place', 'locality', 'city']),
          phone: pickField(record, ['phone', 'mobile', 'contact']),
          email: pickField(record, ['email']),
          remarks: pickField(record, ['remarks', 'notes']),
        });
      }
    }
  }

  return {
    categories,
    teams,
    competitions,
    participants,
    detectedSheets: Array.from(new Set(detectedSheets)),
  };
}

export interface PlannedImportData {
  preview: BulkImportPreviewResult;
  categoriesToCreate: Array<Omit<Category, 'enrolledCount' | 'competitionsCount'> & { enrolledCount: number; competitionsCount: number; createdAt: string; updatedAt: string }>;
  teamsToCreate: Array<{ publicDoc: Team & { createdAt: string; updatedAt: string }; privateDoc: FirestoreTeamPrivate }>;
  competitionsToCreate: Array<Competition & { createdAt: string; updatedAt: string }>;
  participantsToCreate: Array<Omit<Participant, 'bib'> & { erpExternalId?: string; createdAt: string; updatedAt: string }>;
}

interface ExistingFestivalSnapshot {
  categories: Category[];
  teams: Team[];
  competitions: Competition[];
  participants: Array<Participant & { erpExternalId?: string }>;
}

function normKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function buildParticipantDedupeKey(teamId: string, name: string, dob: string): string {
  return `${teamId}::${normKey(name)}::${dob.trim()}`;
}

export function planBulkImport(
  parsed: ParsedSetupWorkbook,
  existing: ExistingFestivalSnapshot
): PlannedImportData {
  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];
  const now = new Date().toISOString();

  if (parsed.detectedSheets.length === 0) {
    errors.push({
      sheet: 'workbook',
      rowNumber: 1,
      message: 'No valid sheets found. Expected sheets named Categories, Teams, Competitions, or Participants.',
    });
  }

  // Lookup maps (include existing + newly planned)
  const categoryByCode = new Map<string, { id: string; name: string; code: string }>();
  const categoryByName = new Map<string, { id: string; name: string; code: string }>();
  for (const cat of existing.categories) {
    if (cat.code) categoryByCode.set(cat.code.trim().toUpperCase(), { id: cat.id, name: cat.name, code: cat.code });
    if (cat.name) categoryByName.set(normKey(cat.name), { id: cat.id, name: cat.name, code: cat.code });
  }

  const teamByCode = new Map<string, { id: string; name: string; code: string }>();
  const teamByName = new Map<string, { id: string; name: string; code: string }>();
  for (const team of existing.teams) {
    if (team.code) teamByCode.set(team.code.trim().toUpperCase(), { id: team.id, name: team.name, code: team.code });
    if (team.name) teamByName.set(normKey(team.name), { id: team.id, name: team.name, code: team.code });
  }

  const existingCompNameCat = new Set<string>(
    existing.competitions.map((c) => `${normKey(c.name)}::${c.categoryId}`)
  );
  const plannedCompRecordsForNextCode: Array<{ code: string }> = existing.competitions.map((c) => ({ code: c.code }));

  const existingParticipantKeys = new Set<string>();
  const existingErpIds = new Set<string>();
  for (const p of existing.participants) {
    existingParticipantKeys.add(buildParticipantDedupeKey(p.teamId, p.name, p.dob || ''));
    if (p.erpExternalId) existingErpIds.add(p.erpExternalId.trim());
  }

  // 1. Categories
  const categoriesToCreate: PlannedImportData['categoriesToCreate'] = [];
  const categoryPolicyById = new Map<string, CategoryParticipantEligibility>(
    existing.categories.map((cat) => [cat.id, resolveCategoryEligibilityPolicy(cat)])
  );
  const pendingSelectedResolves: Array<{
    entry: PlannedImportData['categoriesToCreate'][number];
    row: ParsedCategoryRow;
  }> = [];
  let catSkipped = 0;
  let catErrors = 0;

  for (const row of parsed.categories) {
    if (!row.code || !row.name) {
      catErrors += 1;
      errors.push({
        sheet: 'categories',
        rowNumber: row.rowNumber,
        message: 'Category Code and Name are both required.',
      });
      continue;
    }

    if (categoryByCode.has(row.code) || categoryByName.has(normKey(row.name))) {
      catSkipped += 1;
      warnings.push({
        sheet: 'categories',
        rowNumber: row.rowNumber,
        message: `Skipped duplicate category "${row.name}" (${row.code}).`,
      });
      continue;
    }

    const id = `cat-${randomUUID().slice(0, 8)}`;
    const isOpen = isOpenCategoryPolicy(row.participantEligibility);
    const entry = {
      id,
      code: row.code,
      name: row.name,
      ageRange: row.ageRange,
      classRange: row.classRange,
      eligibility: row.eligibility,
      participantEligibility: row.participantEligibility,
      eligibleCategoryIds: [] as string[],
      chestNumberMode: (!isOpen && row.chestNumberStart ? 'MANUAL' : 'AUTO') as 'AUTO' | 'MANUAL',
      ...(!isOpen && row.chestNumberStart ? { chestNumberStart: row.chestNumberStart } : {}),
      status: row.status,
      enrolledCount: 0,
      competitionsCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    categoriesToCreate.push(entry);
    categoryPolicyById.set(id, row.participantEligibility);
    categoryByCode.set(row.code, { id, name: row.name, code: row.code });
    categoryByName.set(normKey(row.name), { id, name: row.name, code: row.code });
    if (row.participantEligibility === 'OPEN_TO_SELECTED') {
      pendingSelectedResolves.push({ entry, row });
    }
  }

  for (const { entry, row } of pendingSelectedResolves) {
    const rawTokens = String(row.eligibleCategoriesRaw || '')
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (rawTokens.length === 0) {
      catErrors += 1;
      errors.push({
        sheet: 'categories',
        rowNumber: row.rowNumber,
        message: `Category "${row.name}" is OPEN_TO_SELECTED but has no target categories in "Eligible Categories".`,
      });
      continue;
    }

    const resolvedIds: string[] = [];
    for (const token of rawTokens) {
      const target =
        categoryByCode.get(token.toUpperCase()) || categoryByName.get(normKey(token));
      if (!target) {
        catErrors += 1;
        errors.push({
          sheet: 'categories',
          rowNumber: row.rowNumber,
          message: `Category "${row.name}" references unknown target category "${token}".`,
        });
        continue;
      }
      if (target.id === entry.id || isOpenCategoryPolicy(categoryPolicyById.get(target.id))) {
        catErrors += 1;
        errors.push({
          sheet: 'categories',
          rowNumber: row.rowNumber,
          message: `Category "${row.name}" cannot include open/self category "${token}" inside OPEN_TO_SELECTED.`,
        });
        continue;
      }
      resolvedIds.push(target.id);
    }
    entry.eligibleCategoryIds = normalizeEligibleCategoryIds(resolvedIds);
  }

  // Assign category-wise starting chest numbers (1001, 2001, 3001, 4001...) ordered from lowest to highest tier
  // OPEN_TO_ALL categories are skipped automatically.
  if (categoriesToCreate.length > 0) {
    const resolvedStarts = resolveCategoryChestStarts([
      ...existing.categories,
      ...categoriesToCreate,
    ]);
    for (const cat of categoriesToCreate) {
      const assignedStart = resolvedStarts.get(cat.id);
      if (assignedStart !== undefined) {
        cat.chestNumberStart = assignedStart;
      } else {
        delete cat.chestNumberStart;
      }
    }
  }

  // 2. Teams (always AWAITING_MANAGER on bulk import)
  const teamsToCreate: PlannedImportData['teamsToCreate'] = [];
  let teamSkipped = 0;
  let teamErrors = 0;

  for (const row of parsed.teams) {
    if (!row.name) {
      teamErrors += 1;
      errors.push({
        sheet: 'teams',
        rowNumber: row.rowNumber,
        message: 'Team Name is required.',
      });
      continue;
    }

    const existingMatch = teamByName.get(normKey(row.name)) || (row.code ? teamByCode.get(row.code) : undefined);
    if (existingMatch) {
      teamSkipped += 1;
      warnings.push({
        sheet: 'teams',
        rowNumber: row.rowNumber,
        message: `Skipped duplicate team "${row.name}" (${row.code}).`,
      });
      continue;
    }

    const teamId = TeamService.generateTeamId(row.name);
    const publicDoc: Team & { createdAt: string; updatedAt: string } = {
      id: teamId,
      name: row.name,
      code: row.code,
      color: row.color,
      zone: row.zone,
      managerName: '',
      managerEmail: '',
      managerPhone: '',
      contestantsCount: 0,
      eventsCount: 0,
      totalPoints: 0,
      soloPoints: 0,
      groupPoints: 0,
      rank: 0,
      firstCount: 0,
      secondCount: 0,
      thirdCount: 0,
      portalAccess: false,
      status: row.status,
      provisioningStatus: 'AWAITING_MANAGER',
      invitationStatus: 'PENDING',
      createdAt: now,
      updatedAt: now,
    };
    const privateDoc: FirestoreTeamPrivate = {
      teamId,
      managerName: '',
      managerEmail: '',
      managerPhone: '',
      portalAccess: false,
      provisioningStatus: 'AWAITING_MANAGER',
      invitationStatus: 'PENDING',
      createdAt: now,
      updatedAt: now,
    };

    teamsToCreate.push({ publicDoc, privateDoc });
    teamByCode.set(row.code, { id: teamId, name: row.name, code: row.code });
    teamByName.set(normKey(row.name), { id: teamId, name: row.name, code: row.code });
  }

  // 3. Competitions
  const competitionsToCreate: PlannedImportData['competitionsToCreate'] = [];
  let compSkipped = 0;
  let compErrors = 0;

  for (const row of parsed.competitions) {
    if (!row.name) {
      compErrors += 1;
      errors.push({
        sheet: 'competitions',
        rowNumber: row.rowNumber,
        message: 'Competition Name is required.',
      });
      continue;
    }

    const matchedCat =
      (row.categoryCode ? categoryByCode.get(row.categoryCode) : undefined) ||
      (row.categoryName ? categoryByName.get(normKey(row.categoryName)) : undefined);

    if (!matchedCat) {
      compErrors += 1;
      errors.push({
        sheet: 'competitions',
        rowNumber: row.rowNumber,
        message: `Category "${row.categoryCode || row.categoryName || '(blank)'}" not found in Categories sheet or existing festival.`,
      });
      continue;
    }

    const compKey = `${normKey(row.name)}::${matchedCat.id}`;
    if (existingCompNameCat.has(compKey)) {
      compSkipped += 1;
      warnings.push({
        sheet: 'competitions',
        rowNumber: row.rowNumber,
        message: `Skipped duplicate competition "${row.name.trim()}" in category "${matchedCat.name}".`,
      });
      continue;
    }

    // Always let the system assign a fresh sequential code regardless of imported file code
    const code = getNextCompetitionCode(plannedCompRecordsForNextCode);
    existingCompNameCat.add(compKey);
    plannedCompRecordsForNextCode.push({ code });

    competitionsToCreate.push({
      id: `cmp-${randomUUID().slice(0, 8)}`,
      code,
      name: row.name.trim(),
      categoryId: matchedCat.id,
      categoryName: matchedCat.name,
      type: row.type,
      performanceMode: row.performanceMode,
      groupSize: row.type === 'GROUP' ? Math.max(2, row.groupSize) : 1,
      entriesCount: 0,
      stageId: '',
      stageName: '',
      assignedJudges: [],
      status: 'SCHEDULED',
      date: '',
      timeSlot: '',
      durationMinutes: row.durationMinutes,
      maxEntriesPerTeam: row.maxEntriesPerTeam,
      criteria: row.criteria,
      createdAt: now,
      updatedAt: now,
    });
  }

  // 4. Participants
  const participantsToCreate: PlannedImportData['participantsToCreate'] = [];
  let partSkipped = 0;
  let partErrors = 0;

  for (const row of parsed.participants) {
    if (!row.name) {
      partErrors += 1;
      errors.push({
        sheet: 'participants',
        rowNumber: row.rowNumber,
        message: 'Participant Name is required.',
      });
      continue;
    }

    const matchedTeam =
      (row.teamCode ? teamByCode.get(row.teamCode) : undefined) ||
      (row.teamName ? teamByName.get(normKey(row.teamName)) : undefined);
    if (!matchedTeam) {
      partErrors += 1;
      errors.push({
        sheet: 'participants',
        rowNumber: row.rowNumber,
        message: `Team "${row.teamCode || row.teamName || '(blank)'}" not found in Teams sheet or existing festival.`,
      });
      continue;
    }

    const matchedCat =
      (row.categoryCode ? categoryByCode.get(row.categoryCode) : undefined) ||
      (row.categoryName ? categoryByName.get(normKey(row.categoryName)) : undefined);
    if (!matchedCat) {
      partErrors += 1;
      errors.push({
        sheet: 'participants',
        rowNumber: row.rowNumber,
        message: `Category "${row.categoryCode || row.categoryName || '(blank)'}" not found in Categories sheet or existing festival.`,
      });
      continue;
    }

    if (row.dob && !isValidIsoDate(row.dob)) {
      partErrors += 1;
      errors.push({
        sheet: 'participants',
        rowNumber: row.rowNumber,
        message: `Invalid DOB "${row.dob}". Expected YYYY-MM-DD (or DD-MM-YYYY).`,
      });
      continue;
    }

    if (row.erpExternalId && existingErpIds.has(row.erpExternalId)) {
      partSkipped += 1;
      warnings.push({
        sheet: 'participants',
        rowNumber: row.rowNumber,
        message: `Skipped existing ERP student "${row.name}" (ID: ${row.erpExternalId}).`,
      });
      continue;
    }

    const dedupeKey = buildParticipantDedupeKey(matchedTeam.id, row.name, row.dob);
    if (existingParticipantKeys.has(dedupeKey)) {
      partSkipped += 1;
      warnings.push({
        sheet: 'participants',
        rowNumber: row.rowNumber,
        message: `Skipped duplicate participant "${row.name}" in team "${matchedTeam.code}".`,
      });
      continue;
    }

    existingParticipantKeys.add(dedupeKey);
    if (row.erpExternalId) existingErpIds.add(row.erpExternalId);

    participantsToCreate.push({
      id: `part-${randomUUID()}`,
      name: row.name,
      place: row.place.slice(0, 100),
      email: row.email,
      phone: row.phone,
      teamId: matchedTeam.id,
      teamCode: matchedTeam.code,
      teamName: matchedTeam.name,
      categoryId: matchedCat.id,
      categoryName: matchedCat.name,
      classGrade: row.classGrade,
      dob: row.dob,
      photoUrl: '',
      registeredEventIds: [],
      idStatus: 'GENERATED',
      remarks: row.remarks,
      ...(row.erpExternalId ? { erpExternalId: row.erpExternalId } : {}),
      createdAt: now,
      updatedAt: now,
    });
  }

  return {
    preview: {
      canCommit: errors.length === 0,
      detectedSheets: parsed.detectedSheets,
      summary: {
        categories: {
          totalRows: parsed.categories.length,
          toCreate: categoriesToCreate.length,
          skippedDuplicates: catSkipped,
          errors: catErrors,
        },
        teams: {
          totalRows: parsed.teams.length,
          toCreate: teamsToCreate.length,
          skippedDuplicates: teamSkipped,
          errors: teamErrors,
        },
        competitions: {
          totalRows: parsed.competitions.length,
          toCreate: competitionsToCreate.length,
          skippedDuplicates: compSkipped,
          errors: compErrors,
        },
        participants: {
          totalRows: parsed.participants.length,
          toCreate: participantsToCreate.length,
          skippedDuplicates: partSkipped,
          errors: partErrors,
        },
      },
      errors,
      warnings,
      sampleCreates: {
        categories: categoriesToCreate.slice(0, 5).map((c) => ({ code: c.code, name: c.name })),
        teams: teamsToCreate.slice(0, 5).map((t) => ({ code: t.publicDoc.code, name: t.publicDoc.name })),
        competitions: competitionsToCreate
          .slice(0, 5)
          .map((c) => ({ code: c.code, name: c.name, categoryName: c.categoryName, type: c.type })),
        participants: participantsToCreate
          .slice(0, 8)
          .map((p) => ({ name: p.name, teamCode: p.teamCode, categoryName: p.categoryName, dob: p.dob })),
      },
    },
    categoriesToCreate,
    teamsToCreate,
    competitionsToCreate,
    participantsToCreate,
  };
}

export class FestivalBulkImportService {
  static async loadExistingSnapshot(): Promise<ExistingFestivalSnapshot> {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Service Unavailable.');

    const [catRes, teamRes, compRes, partRes] = await Promise.all([
      admin.from('categories').select('*'),
      admin.from('teams').select('*'),
      admin.from('competitions').select('*'),
      admin.from('participants').select('*'),
    ]);

    return {
      categories: (catRes.data || []).map((row) => rowToCategoryRecord(row) as unknown as Category),
      teams: (teamRes.data || []).map((row) => rowToTeamRecord(row) as unknown as Team),
      competitions: (compRes.data || []).map((row) => rowToCompetitionRecord(row) as unknown as Competition),
      participants: (partRes.data || []).map(
        (row) => rowToParticipantRecord(row) as unknown as Participant & { erpExternalId?: string }
      ),
    };
  }

  /**
   * Reserves sequential category-wise Chest Numbers (#1001+, #2001+, #3001+...) atomically
   * via per-category counters in `system_counters` (`participantChest_{categoryId}`).
   */
  static async reserveCategoryChestNumbers(
    planned: PlannedImportData
  ): Promise<{
    assignedByParticipantId: Map<string, string>;
    assignedChestRanges: CategoryChestRangeSummary[];
  }> {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Service Unavailable.');

    const assignedByParticipantId = new Map<string, string>();
    const assignedChestRanges: CategoryChestRangeSummary[] = [];
    if (planned.participantsToCreate.length === 0) {
      return { assignedByParticipantId, assignedChestRanges };
    }

    const byCategory = new Map<string, typeof planned.participantsToCreate>();
    for (const part of planned.participantsToCreate) {
      const list = byCategory.get(part.categoryId) || [];
      list.push(part);
      byCategory.set(part.categoryId, list);
    }

    const categoryIds = Array.from(byCategory.keys());
    const counterIds = categoryIds.map((catId) => getParticipantChestCounterDocId(catId));

    const [catsRes, partsRes, countersRes] = await Promise.all([
      admin.from('categories').select('*'),
      admin.from('participants').select('category_id, bib'),
      admin.from('system_counters').select('*').in('id', counterIds),
    ]);

    const allCategories: CategoryChestConfigLike[] = [
      ...(catsRes.data || []).map((row) => rowToCategoryRecord(row) as unknown as CategoryChestConfigLike),
      ...planned.categoriesToCreate,
    ];
    const catNameById = new Map(allCategories.map((c) => [c.id, c.name || c.code || c.id]));

    const existingParticipants: Array<{ categoryId?: string; bib?: string }> = (partsRes.data || []).map(
      (row) => ({
        categoryId: String(row.category_id || ''),
        bib: String(row.bib || ''),
      })
    );

    const counterById = new Map<string, number>();
    for (const c of countersRes.data || []) {
      counterById.set(c.id, Number(c.value));
    }

    const now = new Date().toISOString();
    const counterUpserts: Database['public']['Tables']['system_counters']['Insert'][] = [];

    categoryIds.forEach((catId, idx) => {
      const parts = byCategory.get(catId) || [];
      const counterId = counterIds[idx];
      const counterLastValue = counterById.get(counterId);
      let firstNum: number | null = null;
      let lastNum: number | null = null;

      let rollingCounter =
        counterLastValue !== undefined && Number.isInteger(counterLastValue)
          ? counterLastValue
          : undefined;

      for (const part of parts) {
        const nextNum = computeNextCategoryChestNumber({
          categoryId: catId,
          allCategories,
          existingParticipants,
          counterLastValue: rollingCounter,
        });
        const formatted = formatChestNumber(nextNum);
        assignedByParticipantId.set(part.id, formatted);
        existingParticipants.push({ categoryId: catId, bib: formatted });
        rollingCounter = nextNum;
        if (firstNum === null) firstNum = nextNum;
        lastNum = nextNum;
      }

      if (firstNum !== null && lastNum !== null) {
        counterUpserts.push({
          id: counterId,
          value: lastNum,
          updated_at: now,
        });
        assignedChestRanges.push({
          categoryId: catId,
          categoryName: catNameById.get(catId) || catId,
          from: formatChestNumber(firstNum),
          to: formatChestNumber(lastNum),
        });
      }
    });

    if (counterUpserts.length > 0) {
      const { error: counterErr } = await admin
        .from('system_counters')
        .upsert(counterUpserts, { onConflict: 'id' });
      if (counterErr) {
        throw new Error(`Database Error updating chest counters: ${counterErr.message}`);
      }
    }

    return { assignedByParticipantId, assignedChestRanges };
  }

  static async commitPlannedData(params: {
    planned: PlannedImportData;
    actor: { uid: string; email: string };
    auditAction: string;
    auditDetails?: Record<string, unknown>;
  }): Promise<BulkImportCommitResult> {
    const { planned, actor, auditAction, auditDetails } = params;
    if (!planned.preview.canCommit) {
      throw new Error(
        planned.preview.errors[0]?.message || 'Validation Error: Resolve import errors before committing.'
      );
    }

    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Service Unavailable.');

    const { assignedByParticipantId, assignedChestRanges } =
      await this.reserveCategoryChestNumbers(planned);

    const now = new Date().toISOString();

    if (planned.categoriesToCreate.length > 0) {
      const catRows: Database['public']['Tables']['categories']['Insert'][] =
        planned.categoriesToCreate.map((cat) => ({
          id: cat.id,
          name: cat.name,
          code: cat.code,
          eligibility: cat.eligibility || '',
          age_range: cat.ageRange || '',
          class_range: cat.classRange || '',
          status: cat.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
          participant_eligibility: resolveCategoryEligibilityPolicy(cat as Category),
          eligible_category_ids: normalizeEligibleCategoryIds(cat.eligibleCategoryIds),
          chest_number_start:
            typeof cat.chestNumberStart === 'number' ? cat.chestNumberStart : null,
          chest_number_mode: cat.chestNumberMode || 'AUTO',
          created_at: cat.createdAt || now,
          updated_at: cat.updatedAt || now,
        }));
      const { error } = await admin.from('categories').upsert(catRows, { onConflict: 'id' });
      if (error) throw new Error(`Database Error inserting categories: ${error.message}`);
    }

    if (planned.teamsToCreate.length > 0) {
      const teamRows: Database['public']['Tables']['teams']['Insert'][] =
        planned.teamsToCreate.map(({ publicDoc }) => ({
          id: publicDoc.id,
          name: publicDoc.name,
          code: publicDoc.code,
          color: publicDoc.color,
          zone: publicDoc.zone,
          status: publicDoc.status === 'DISABLED' ? 'DISABLED' : 'ACTIVE',
          created_at: publicDoc.createdAt || now,
          updated_at: publicDoc.updatedAt || now,
        }));
      const { error: teamErr } = await admin.from('teams').upsert(teamRows, { onConflict: 'id' });
      if (teamErr) throw new Error(`Database Error inserting teams: ${teamErr.message}`);

      const privateRows: Database['public']['Tables']['team_private']['Insert'][] =
        planned.teamsToCreate.map(({ publicDoc, privateDoc }) => ({
          team_id: publicDoc.id,
          manager_name: privateDoc.managerName || null,
          manager_email: privateDoc.managerEmail || null,
          manager_phone: privateDoc.managerPhone || null,
          portal_access: privateDoc.portalAccess !== false,
          provisioning_status: privateDoc.provisioningStatus || 'AWAITING_MANAGER',
          invitation_status: privateDoc.invitationStatus || 'PENDING',
          invitation_redeemed: Boolean(privateDoc.invitationRedeemed),
          created_at: privateDoc.createdAt || now,
          updated_at: privateDoc.updatedAt || now,
        }));
      const { error: privErr } = await admin
        .from('team_private')
        .upsert(privateRows, { onConflict: 'team_id' });
      if (privErr) throw new Error(`Database Error inserting team private profiles: ${privErr.message}`);
    }

    if (planned.competitionsToCreate.length > 0) {
      const compRows: Database['public']['Tables']['competitions']['Insert'][] =
        planned.competitionsToCreate.map((comp) => ({
          id: comp.id,
          code: comp.code,
          name: comp.name,
          category_id: comp.categoryId,
          category_name: comp.categoryName,
          type: comp.type === 'GROUP' ? 'GROUP' : 'SOLO',
          performance_mode: comp.performanceMode === 'OFF_STAGE' ? 'OFF_STAGE' : 'STAGE',
          group_size: comp.groupSize ?? null,
          stage_id: comp.stageId || null,
          stage_name: comp.stageName || '',
          assigned_judges: (comp.assignedJudges || []) as unknown as NonNullable<Json>,
          status: comp.status || 'SCHEDULED',
          schedule_status: comp.scheduleStatus || 'SCHEDULED',
          date: comp.date || '',
          time_slot: comp.timeSlot || '',
          duration_minutes: comp.durationMinutes || 60,
          max_entries_per_team: comp.maxEntriesPerTeam || 2,
          criteria: (comp.criteria || []) as unknown as NonNullable<Json>,
          created_at: comp.createdAt || now,
          updated_at: comp.updatedAt || now,
        }));
      const { error: compErr } = await admin
        .from('competitions')
        .upsert(compRows, { onConflict: 'id' });
      if (compErr) throw new Error(`Database Error inserting competitions: ${compErr.message}`);
    }

    if (planned.participantsToCreate.length > 0) {
      const CHUNK_SIZE = 250;
      const partRows: Array<Database['public']['Tables']['participants']['Insert'] & { erp_external_id?: string | null }> =
        planned.participantsToCreate.map((part) => ({
          id: part.id,
          bib: assignedByParticipantId.get(part.id) || '#1001',
          name: part.name,
          place: part.place || null,
          email: part.email || '',
          phone: part.phone || '',
          team_id: part.teamId,
          team_code: part.teamCode,
          team_name: part.teamName,
          category_id: part.categoryId,
          category_name: part.categoryName,
          class_grade: part.classGrade || '',
          division: part.division || '',
          dob: part.dob || '',
          photo_url: part.photoUrl || '',
          registered_event_ids: (part.registeredEventIds || []) as NonNullable<Json>,
          id_status: part.idStatus || 'GENERATED',
          remarks: part.remarks || null,
          erp_external_id: part.erpExternalId || null,
          created_at: part.createdAt || now,
          updated_at: part.updatedAt || now,
        }));

      for (let i = 0; i < partRows.length; i += CHUNK_SIZE) {
        const chunk = partRows.slice(i, i + CHUNK_SIZE);
        const { error: partErr } = await admin
          .from('participants')
          .upsert(chunk as Database['public']['Tables']['participants']['Insert'][], { onConflict: 'id' });
        if (partErr) throw new Error(`Database Error inserting participants: ${partErr.message}`);
      }
    }

    const createdCounts: Record<ImportSheetKey, number> = {
      categories: planned.categoriesToCreate.length,
      teams: planned.teamsToCreate.length,
      competitions: planned.competitionsToCreate.length,
      participants: planned.participantsToCreate.length,
    };

    await writeAuditLog(admin, {
      action: auditAction,
      actorId: actor.uid,
      actorEmail: actor.email,
      actorRole: 'SUPER_ADMIN',
      targetCollection: 'festival_config',
      targetDocId: PRIMARY_FESTIVAL_ID,
      details: { createdCounts, assignedChestRanges, ...auditDetails },
      timestamp: now,
    });

    return {
      ...planned.preview,
      committed: true,
      createdCounts,
      ...(assignedChestRanges.length > 0 ? { assignedChestRanges } : {}),
    };
  }

  static async previewWorkbookImport(buffer: Buffer | ArrayBuffer): Promise<BulkImportPreviewResult> {
    const [parsed, existing] = await Promise.all([
      parseSetupWorkbookBuffer(buffer),
      this.loadExistingSnapshot(),
    ]);
    return planBulkImport(parsed, existing).preview;
  }

  static async commitWorkbookImport(params: {
    buffer: Buffer | ArrayBuffer;
    actor: { uid: string; email: string };
  }): Promise<BulkImportCommitResult> {
    const [parsed, existing] = await Promise.all([
      parseSetupWorkbookBuffer(params.buffer),
      this.loadExistingSnapshot(),
    ]);
    const planned = planBulkImport(parsed, existing);

    return this.commitPlannedData({
      planned,
      actor: params.actor,
      auditAction: 'BULK_IMPORT_FESTIVAL_SETUP',
    });
  }
}
