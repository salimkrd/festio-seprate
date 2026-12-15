import ExcelJS from 'exceljs';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import {
  rowToCategoryRecord,
  rowToCompetitionRecord,
  rowToParticipantRecord,
  rowToTeamRecord,
} from '@/lib/supabase/mappers';
import { resolveCategoryEligibilityPolicy } from '@/domain/eligibility';
import type { Category, Competition, JudgingCriterion, Participant, Team } from '@/types/fest';

export const SETUP_SHEET_NAMES = {
  categories: 'Categories',
  teams: 'Teams',
  competitions: 'Competitions',
  participants: 'Participants',
  instructions: 'Instructions',
} as const;

export interface SetupExportCounts {
  categories: number;
  teams: number;
  competitions: number;
  participants: number;
}

export interface SetupWorkbookRows {
  categories: Array<{
    code: string;
    name: string;
    ageRange: string;
    classRange: string;
    eligibility: string;
    participantEligibility: string;
    eligibleCategories?: string;
    chestNumberStart?: number | string;
    status: string;
  }>;
  teams: Array<{
    code: string;
    name: string;
    color: string;
    zone: string;
    status: string;
  }>;
  competitions: Array<{
    code: string;
    name: string;
    categoryCode: string;
    categoryName: string;
    type: string;
    performanceMode: string;
    groupSize: number;
    durationMinutes: number;
    maxEntriesPerTeam: number;
    criteria: string;
  }>;
  participants: Array<{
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
  }>;
}

function formatCriteriaText(criteria?: JudgingCriterion[]): string {
  if (!Array.isArray(criteria) || criteria.length === 0) return '';
  return criteria
    .map((c) => `${String(c.name || '').trim()}:${Number(c.maxMarks) || 0}`)
    .filter((item) => !item.startsWith(':'))
    .join('; ');
}

function styleHeaderRow(sheet: ExcelJS.Worksheet, fillHex = '1E293B'): void {
  const row = sheet.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: `FF${fillHex}` },
  };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 24;
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
}

export class FestivalSetupExportService {
  /**
   * Builds a clean 4-sheet ExcelJS Workbook matching the Super Admin Bulk Import schema.
   */
  static buildWorkbookFromRows(
    rows: SetupWorkbookRows,
    options?: { includeInstructions?: boolean }
  ): ExcelJS.Workbook {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'FESTIO Super Admin';
    workbook.created = new Date();

    // 1. Categories Sheet
    const catSheet = workbook.addWorksheet(SETUP_SHEET_NAMES.categories);
    catSheet.columns = [
      { header: 'Code', key: 'code', width: 16 },
      { header: 'Name', key: 'name', width: 28 },
      { header: 'Age Range', key: 'ageRange', width: 16 },
      { header: 'Class Range', key: 'classRange', width: 18 },
      { header: 'Eligibility', key: 'eligibility', width: 32 },
      { header: 'Participant Eligibility', key: 'participantEligibility', width: 22 },
      { header: 'Eligible Categories', key: 'eligibleCategories', width: 28 },
      { header: 'Chest No Start', key: 'chestNumberStart', width: 16 },
      { header: 'Status', key: 'status', width: 12 },
    ];
    styleHeaderRow(catSheet, '312E81');
    rows.categories.forEach((row) => catSheet.addRow(row));

    // 2. Teams Sheet
    const teamSheet = workbook.addWorksheet(SETUP_SHEET_NAMES.teams);
    teamSheet.columns = [
      { header: 'Code', key: 'code', width: 14 },
      { header: 'Name', key: 'name', width: 30 },
      { header: 'Color', key: 'color', width: 14 },
      { header: 'Zone', key: 'zone', width: 24 },
      { header: 'Status', key: 'status', width: 12 },
    ];
    styleHeaderRow(teamSheet, '0F766E');
    rows.teams.forEach((row) => teamSheet.addRow(row));

    // 3. Competitions Sheet
    const compSheet = workbook.addWorksheet(SETUP_SHEET_NAMES.competitions);
    compSheet.columns = [
      { header: 'Code', key: 'code', width: 14 },
      { header: 'Name', key: 'name', width: 32 },
      { header: 'Category Code', key: 'categoryCode', width: 18 },
      { header: 'Category Name', key: 'categoryName', width: 24 },
      { header: 'Type', key: 'type', width: 12 },
      { header: 'Performance Mode', key: 'performanceMode', width: 18 },
      { header: 'Group Size', key: 'groupSize', width: 13 },
      { header: 'Duration Minutes', key: 'durationMinutes', width: 18 },
      { header: 'Max Entries Per Team', key: 'maxEntriesPerTeam', width: 22 },
      { header: 'Criteria', key: 'criteria', width: 48 },
    ];
    styleHeaderRow(compSheet, '1D4ED8');
    rows.competitions.forEach((row) => compSheet.addRow(row));

    // 4. Participants Sheet
    const partSheet = workbook.addWorksheet(SETUP_SHEET_NAMES.participants);
    partSheet.columns = [
      { header: 'Name', key: 'name', width: 28 },
      { header: 'Team Code', key: 'teamCode', width: 14 },
      { header: 'Team Name', key: 'teamName', width: 24 },
      { header: 'Category Code', key: 'categoryCode', width: 18 },
      { header: 'Category Name', key: 'categoryName', width: 22 },
      { header: 'Class / Grade', key: 'classGrade', width: 16 },
      { header: 'DOB (YYYY-MM-DD)', key: 'dob', width: 18 },
      { header: 'Place', key: 'place', width: 20 },
      { header: 'Phone', key: 'phone', width: 18 },
      { header: 'Email', key: 'email', width: 26 },
      { header: 'Remarks', key: 'remarks', width: 28 },
    ];
    styleHeaderRow(partSheet, '0F172A');
    rows.participants.forEach((row) => partSheet.addRow(row));

    if (options?.includeInstructions !== false) {
      const infoSheet = workbook.addWorksheet(SETUP_SHEET_NAMES.instructions);
      infoSheet.columns = [
        { header: 'Sheet', key: 'sheet', width: 18 },
        { header: 'Rule / Format Notes', key: 'notes', width: 88 },
      ];
      styleHeaderRow(infoSheet, '475569');
      infoSheet.addRows([
        {
          sheet: 'General',
          notes: 'Import processes sheets in order: Categories -> Teams -> Competitions -> Participants. Existing duplicates are automatically skipped.',
        },
        {
          sheet: 'Categories',
          notes: 'Code & Name are required. Chest No Start (e.g. 1001, 2001, 3001) is auto-assigned from youngest/lowest tier to highest if blank. Participant Eligibility: CATEGORY_ONLY, OPEN_TO_ALL, or OPEN_TO_SELECTED (list target Category Codes comma-separated in Eligible Categories).',
        },
        {
          sheet: 'Teams',
          notes: 'Name is required. Code is auto-generated from Name if left blank. Teams are created in AWAITING_MANAGER status (assign managers later in Admin).',
        },
        {
          sheet: 'Competitions',
          notes: 'Name and Category Code (or Category Name) are required. Fresh sequential Competition Codes (CMP-01, CMP-02...) are generated automatically on import; duplicates are skipped only if Name + Category match.',
        },
        {
          sheet: 'Participants',
          notes: 'Name, Team Code (or Team Name), and Category Code (or Category Name) are required. Category-wise Chest Numbers (e.g. #1001+, #2001+, #3001+) are assigned automatically. DOB should be YYYY-MM-DD.',
        },
      ]);
    }

    return workbook;
  }

  /**
   * Generates a sample .xlsx template with realistic example rows so Super Admins can fill & upload immediately.
   */
  static buildSampleTemplateWorkbook(): ExcelJS.Workbook {
    return this.buildWorkbookFromRows(
      {
        categories: [
          {
            code: 'CAT-JR',
            name: 'Junior',
            ageRange: '11-14 yrs',
            classRange: 'Class 5-7',
            eligibility: 'Upper Primary Students',
            participantEligibility: 'CATEGORY_ONLY',
            chestNumberStart: 1001,
            status: 'ACTIVE',
          },
          {
            code: 'CAT-SR',
            name: 'Senior',
            ageRange: '15-17 yrs',
            classRange: 'Class 8-10',
            eligibility: 'High School Students',
            participantEligibility: 'CATEGORY_ONLY',
            chestNumberStart: 2001,
            status: 'ACTIVE',
          },
        ],
        teams: [
          {
            code: 'ABH',
            name: 'Abhinaya House',
            color: '#2563EB',
            zone: 'North Wing',
            status: 'ACTIVE',
          },
          {
            code: 'KAH',
            name: 'Kalakshetra House',
            color: '#0D9488',
            zone: 'South Wing',
            status: 'ACTIVE',
          },
        ],
        competitions: [
          {
            code: 'CMP-01',
            name: 'Elocution (English)',
            categoryCode: 'CAT-JR',
            categoryName: 'Junior',
            type: 'SOLO',
            performanceMode: 'STAGE',
            groupSize: 1,
            durationMinutes: 60,
            maxEntriesPerTeam: 2,
            criteria: 'Content & Accuracy:35; Delivery & Articulation:35; Overall Impression:30',
          },
          {
            code: 'CMP-02',
            name: 'Group Song',
            categoryCode: 'CAT-SR',
            categoryName: 'Senior',
            type: 'GROUP',
            performanceMode: 'STAGE',
            groupSize: 5,
            durationMinutes: 90,
            maxEntriesPerTeam: 1,
            criteria: 'Melody & Rhythm:40; Harmony:35; Presentation:25',
          },
        ],
        participants: [
          {
            name: 'Amina Fathima',
            teamCode: 'ABH',
            teamName: 'Abhinaya House',
            categoryCode: 'CAT-JR',
            categoryName: 'Junior',
            classGrade: 'Class 6',
            dob: '2014-05-12',
            place: 'Kozhikode',
            phone: '9876543210',
            email: '',
            remarks: '',
          },
          {
            name: 'Rohan Krishna',
            teamCode: 'KAH',
            teamName: 'Kalakshetra House',
            categoryCode: 'CAT-SR',
            categoryName: 'Senior',
            classGrade: 'Class 9',
            dob: '2011-08-21',
            place: 'Malappuram',
            phone: '9876543211',
            email: '',
            remarks: '',
          },
        ],
      },
      { includeInstructions: true }
    );
  }

  /**
   * Exports an existing festival's setup entities (Categories, Teams, Competitions, Participants)
   * into the exact 4-sheet .xlsx format so it can be edited and imported into another festival.
   * Strips out marks, results, registrations, Bib numbers, and Team Manager secrets.
   */
  static async exportFestivalSetupWorkbook(): Promise<{
    workbook: ExcelJS.Workbook;
    counts: SetupExportCounts;
  }> {
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database Service Unavailable: Cannot export festival setup.');
    }

    const [catRes, teamRes, compRes, partRes] = await Promise.all([
      admin.from('categories').select('*'),
      admin.from('teams').select('*'),
      admin.from('competitions').select('*'),
      admin.from('participants').select('*'),
    ]);

    const categories = (catRes.data || [])
      .map((row) => rowToCategoryRecord(row) as unknown as Partial<Category> & { id: string })
      .sort((a, b) => String(a.code || a.name || '').localeCompare(String(b.code || b.name || '')));

    const teams = (teamRes.data || [])
      .map((row) => rowToTeamRecord(row) as unknown as Partial<Team> & { id: string })
      .sort((a, b) => String(a.code || a.name || '').localeCompare(String(b.code || b.name || '')));

    const competitions = (compRes.data || [])
      .map((row) => rowToCompetitionRecord(row) as unknown as Partial<Competition> & { id: string })
      .sort((a, b) => String(a.code || a.name || '').localeCompare(String(b.code || b.name || '')));

    const participants = (partRes.data || [])
      .map((row) => rowToParticipantRecord(row) as unknown as Partial<Participant> & { id: string })
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

    const catById = new Map(categories.map((c) => [c.id, c]));
    const teamById = new Map(teams.map((t) => [t.id, t]));

    const rows: SetupWorkbookRows = {
      categories: categories.map((c) => {
        const policy = resolveCategoryEligibilityPolicy(c as Category);
        const eligibleCategories =
          policy === 'OPEN_TO_SELECTED' && Array.isArray(c.eligibleCategoryIds)
            ? c.eligibleCategoryIds
                .map((targetId) => {
                  const target = catById.get(targetId);
                  return target?.code || target?.name || targetId;
                })
                .filter(Boolean)
                .join(', ')
            : '';
        return {
          code: String(c.code || '').trim(),
          name: String(c.name || '').trim(),
          ageRange: String(c.ageRange || '').trim(),
          classRange: String(c.classRange || '').trim(),
          eligibility: String(c.eligibility || '').trim(),
          participantEligibility: policy,
          eligibleCategories,
          chestNumberStart: Number.isInteger(Number(c.chestNumberStart)) && Number(c.chestNumberStart) > 0
            ? Number(c.chestNumberStart)
            : '',
          status: c.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
        };
      }),
      teams: teams.map((t) => ({
        code: String(t.code || '').trim(),
        name: String(t.name || '').trim(),
        color: String(t.color || '#2563EB').trim(),
        zone: String(t.zone || 'Campus Center').trim(),
        status: t.status === 'DISABLED' ? 'DISABLED' : 'ACTIVE',
      })),
      competitions: competitions.map((comp) => {
        const cat = comp.categoryId ? catById.get(comp.categoryId) : undefined;
        return {
          code: String(comp.code || '').trim(),
          name: String(comp.name || '').trim(),
          categoryCode: String(cat?.code || '').trim(),
          categoryName: String(cat?.name || comp.categoryName || '').trim(),
          type: comp.type === 'GROUP' ? 'GROUP' : 'SOLO',
          performanceMode: comp.performanceMode === 'OFF_STAGE' ? 'OFF_STAGE' : 'STAGE',
          groupSize: comp.type === 'GROUP' ? Math.max(2, Number(comp.groupSize) || 2) : 1,
          durationMinutes: Math.max(5, Number(comp.durationMinutes) || 60),
          maxEntriesPerTeam: Math.max(1, Number(comp.maxEntriesPerTeam) || 2),
          criteria: formatCriteriaText(comp.criteria),
        };
      }),
      participants: participants.map((p) => {
        const team = p.teamId ? teamById.get(p.teamId) : undefined;
        const cat = p.categoryId ? catById.get(p.categoryId) : undefined;
        return {
          name: String(p.name || '').trim(),
          teamCode: String(team?.code || p.teamCode || '').trim(),
          teamName: String(team?.name || p.teamName || '').trim(),
          categoryCode: String(cat?.code || '').trim(),
          categoryName: String(cat?.name || p.categoryName || '').trim(),
          classGrade: String(p.classGrade || '').trim(),
          dob: String(p.dob || '').trim(),
          place: String(p.place || '').trim(),
          phone: String(p.phone || '').trim(),
          email: String(p.email || '').trim(),
          remarks: String(p.remarks || '').trim(),
        };
      }),
    };

    const workbook = this.buildWorkbookFromRows(rows, { includeInstructions: true });
    return {
      workbook,
      counts: {
        categories: rows.categories.length,
        teams: rows.teams.length,
        competitions: rows.competitions.length,
        participants: rows.participants.length,
      },
    };
  }

  static async workbookToBuffer(workbook: ExcelJS.Workbook): Promise<Buffer> {
    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }
}
