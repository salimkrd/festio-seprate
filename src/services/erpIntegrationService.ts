import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { writeAuditLog } from '@/lib/supabase/audit';
import { PRIMARY_FESTIVAL_ID } from '@/lib/festival/scope';
import {
  FestivalBulkImportService,
  normalizeDobValue,
  planBulkImport,
  type BulkImportCommitResult,
  type BulkImportPreviewResult,
  type ParsedParticipantRow,
} from '@/services/festivalBulkImportService';
import type { Json } from '@/types/supabase';

export type ErpAuthType = 'NONE' | 'BEARER' | 'API_KEY_HEADER' | 'BASIC';

export interface ErpFieldMapping {
  externalId: string;
  name: string;
  team: string;
  category: string;
  classGrade: string;
  dob: string;
  place: string;
  phone: string;
  email: string;
  remarks: string;
}

export interface ErpClassCategoryRule {
  matchPattern: string; // e.g. "5,6,7" or "5-7" or "Class 8"
  categoryCodeOrName: string;
}

export interface ErpIntegrationPublicConfig {
  enabled: boolean;
  providerLabel: string;
  endpointUrl: string;
  authType: ErpAuthType;
  authHeaderName: string;
  hasSecret: boolean;
  secretPreview: string;
  responseDataPath: string;
  fieldMapping: ErpFieldMapping;
  teamAliases: Record<string, string>;
  classToCategoryRules: ErpClassCategoryRule[];
  defaultTeamCode: string;
  defaultCategoryCode: string;
  lastSyncAt?: string;
  lastSyncStatus?: 'SUCCESS' | 'ERROR';
  lastSyncSummary?: string;
  updatedAt?: string;
}

export interface ErpConfigSaveInput {
  enabled?: boolean;
  providerLabel?: string;
  endpointUrl: string;
  authType?: ErpAuthType;
  authHeaderName?: string;
  secretPlaintext?: string; // If omitted on update, keep existing stored secret
  clearSecret?: boolean;
  responseDataPath?: string;
  fieldMapping?: Partial<ErpFieldMapping>;
  teamAliases?: Record<string, string>;
  classToCategoryRules?: ErpClassCategoryRule[];
  defaultTeamCode?: string;
  defaultCategoryCode?: string;
}

interface StoredErpIntegrationDoc extends Omit<ErpIntegrationPublicConfig, 'hasSecret' | 'secretPreview'> {
  secretEncrypted?: string;
  secretPreview?: string;
  updatedBy?: string;
}

export const DEFAULT_ERP_FIELD_MAPPING: ErpFieldMapping = {
  externalId: 'admissionNo',
  name: 'name',
  team: 'house',
  category: 'category',
  classGrade: 'class',
  dob: 'dob',
  place: 'place',
  phone: 'phone',
  email: 'email',
  remarks: 'remarks',
};

function getEncryptionKey(): Buffer {
  const rawSecret =
    process.env.ERP_ENCRYPTION_SECRET ||
    process.env.QR_SIGNING_SECRET ||
    process.env.PARTICIPANT_SESSION_SECRET ||
    process.env.SUPER_ADMIN_BOOTSTRAP_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    (process.env.NODE_ENV !== 'production' ? 'festio-local-dev-erp-encryption-key-v1' : '');

  if (!rawSecret) {
    throw new Error(
      'Configuration Error: ERP_ENCRYPTION_SECRET (or QR_SIGNING_SECRET) must be configured in production.'
    );
  }
  return createHash('sha256').update(rawSecret).digest();
}

export function encryptErpSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptErpSecret(ciphertext: string): string {
  const parts = ciphertext.split('.');
  if (parts.length !== 3) {
    throw new Error('Corrupted ERP credential payload.');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = getEncryptionKey();
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function maskSecret(secret: string): string {
  const clean = secret.trim();
  if (!clean) return '';
  if (clean.length <= 4) return 'â€¢â€¢â€¢â€¢';
  return `â€¢â€¢â€¢â€¢${clean.slice(-4)}`;
}

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower === 'metadata.google.internal' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }

  // Block private IPv4 ranges & link-local (169.254.0.0/16)
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }

  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
    return true;
  }
  return false;
}

export function validateErpEndpointUrl(rawUrl: string): URL {
  const clean = rawUrl.trim();
  if (!clean || clean.length > 2048) {
    throw new Error('Validation Error: A valid ERP Endpoint URL is required.');
  }
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error('Validation Error: Invalid ERP Endpoint URL format.');
  }

  const allowLocalHttp = process.env.NODE_ENV !== 'production';

  if (parsed.protocol !== 'https:' && !(allowLocalHttp && parsed.protocol === 'http:')) {
    throw new Error('Security Error: ERP Endpoint URL must use HTTPS.');
  }

  if (!allowLocalHttp && isPrivateOrBlockedHostname(parsed.hostname)) {
    throw new Error('Security Error: Private or internal ERP hostnames are not permitted.');
  }

  return parsed;
}

export function getNestedValue(record: unknown, path: string): unknown {
  if (!record || typeof record !== 'object' || !path.trim()) return undefined;
  const parts = path.trim().split('.').filter(Boolean);
  let current: unknown = record;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

export function extractRecordsArray(payload: unknown, responseDataPath?: string): Array<Record<string, unknown>> {
  let target: unknown = payload;
  if (responseDataPath?.trim()) {
    target = getNestedValue(payload, responseDataPath.trim());
  } else if (!Array.isArray(payload) && payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    const candidateKey = ['students', 'participants', 'data', 'items', 'records', 'results'].find((k) =>
      Array.isArray(obj[k])
    );
    if (candidateKey) {
      target = obj[candidateKey];
    } else if (obj.data && typeof obj.data === 'object') {
      const inner = obj.data as Record<string, unknown>;
      const innerKey = ['students', 'participants', 'items', 'records', 'results'].find((k) =>
        Array.isArray(inner[k])
      );
      if (innerKey) target = inner[innerKey];
    }
  }

  if (!Array.isArray(target)) {
    throw new Error(
      'ERP Response Error: Expected a JSON array of student records. Specify the Response Data Path (e.g. "data.students").'
    );
  }

  return target.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
}

/**
 * Matches a student's class/grade string (e.g. "Class 6", "6A", "VII", "8")
 * against configured classToCategoryRules such as "5,6,7" or "5-7" or "8".
 */
export function resolveCategoryFromClassRules(
  classGrade: string,
  rules: ErpClassCategoryRule[]
): string {
  const cleanClass = classGrade.trim().toLowerCase();
  if (!cleanClass || !Array.isArray(rules) || rules.length === 0) return '';

  const numericMatch = /(\d+)/.exec(cleanClass);
  const classNum = numericMatch ? Number(numericMatch[1]) : null;

  for (const rule of rules) {
    const pattern = String(rule.matchPattern || '').trim();
    const target = String(rule.categoryCodeOrName || '').trim();
    if (!pattern || !target) continue;

    const tokens = pattern
      .split(/[,\n;]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    for (const token of tokens) {
      const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(token);
      if (rangeMatch && classNum !== null) {
        const min = Number(rangeMatch[1]);
        const max = Number(rangeMatch[2]);
        if (classNum >= Math.min(min, max) && classNum <= Math.max(min, max)) {
          return target;
        }
      }

      const tokenLower = token.toLowerCase();
      if (cleanClass === tokenLower) return target;

      if (classNum !== null && /^\d+$/.test(tokenLower) && Number(tokenLower) === classNum) {
        return target;
      }

      if (cleanClass.startsWith(tokenLower + ' ') || cleanClass.includes(tokenLower)) {
        return target;
      }
    }
  }
  return '';
}

export function mapErpRecordsToParticipantRows(
  records: Array<Record<string, unknown>>,
  config: Pick<
    ErpIntegrationPublicConfig,
    'fieldMapping' | 'teamAliases' | 'classToCategoryRules' | 'defaultTeamCode' | 'defaultCategoryCode'
  >
): ParsedParticipantRow[] {
  const mapping = { ...DEFAULT_ERP_FIELD_MAPPING, ...config.fieldMapping };
  const aliasMap = new Map<string, string>();
  Object.entries(config.teamAliases || {}).forEach(([k, v]) => {
    if (k.trim() && v.trim()) aliasMap.set(k.trim().toLowerCase(), v.trim());
  });

  const str = (rec: Record<string, unknown>, path: string): string => {
    if (!path.trim()) return '';
    const val = getNestedValue(rec, path);
    if (val === null || val === undefined) return '';
    return String(val).trim();
  };

  return records.map((rec, idx) => {
    const rawTeam = str(rec, mapping.team) || config.defaultTeamCode || '';
    const aliasedTeam = aliasMap.get(rawTeam.toLowerCase()) || rawTeam;
    const classGrade = str(rec, mapping.classGrade);
    const directCategory = str(rec, mapping.category);
    const ruleCategory =
      !directCategory && classGrade
        ? resolveCategoryFromClassRules(classGrade, config.classToCategoryRules || [])
        : '';
    const resolvedCategory = directCategory || ruleCategory || config.defaultCategoryCode || '';

    const rawDob = mapping.dob ? getNestedValue(rec, mapping.dob) : '';
    const dob = normalizeDobValue(rawDob);
    const externalId = str(rec, mapping.externalId);

    return {
      rowNumber: idx + 1,
      name: str(rec, mapping.name),
      teamCode: aliasedTeam.toUpperCase(),
      teamName: aliasedTeam,
      categoryCode: resolvedCategory.toUpperCase(),
      categoryName: resolvedCategory,
      classGrade,
      dob,
      place: str(rec, mapping.place),
      phone: str(rec, mapping.phone),
      email: str(rec, mapping.email),
      remarks: str(rec, mapping.remarks),
      ...(externalId ? { erpExternalId: externalId } : {}),
    };
  });
}

const ERP_SETTINGS_KEY = 'erpIntegration';

export class ErpIntegrationService {
  static isEncryptionConfigured(): boolean {
    try {
      getEncryptionKey();
      return true;
    } catch {
      return false;
    }
  }

  private static async readStoredConfig(): Promise<StoredErpIntegrationDoc | null> {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Service Unavailable.');
    const { data, error } = await admin
      .from('settings')
      .select('value')
      .eq('key', ERP_SETTINGS_KEY)
      .maybeSingle();
    if (error) throw new Error(`Database Error: ${error.message}`);
    return data?.value && typeof data.value === 'object'
      ? (data.value as unknown as StoredErpIntegrationDoc)
      : null;
  }

  private static toPublicConfig(doc?: StoredErpIntegrationDoc | null): ErpIntegrationPublicConfig {
    return {
      enabled: Boolean(doc?.enabled),
      providerLabel: doc?.providerLabel || 'Institution ERP',
      endpointUrl: doc?.endpointUrl || '',
      authType: doc?.authType || 'NONE',
      authHeaderName: doc?.authHeaderName || 'X-API-Key',
      hasSecret: Boolean(doc?.secretEncrypted),
      secretPreview: doc?.secretPreview || '',
      responseDataPath: doc?.responseDataPath || '',
      fieldMapping: { ...DEFAULT_ERP_FIELD_MAPPING, ...(doc?.fieldMapping || {}) },
      teamAliases: doc?.teamAliases || {},
      classToCategoryRules: Array.isArray(doc?.classToCategoryRules) ? doc.classToCategoryRules : [],
      defaultTeamCode: doc?.defaultTeamCode || '',
      defaultCategoryCode: doc?.defaultCategoryCode || '',
      lastSyncAt: doc?.lastSyncAt,
      lastSyncStatus: doc?.lastSyncStatus,
      lastSyncSummary: doc?.lastSyncSummary,
      updatedAt: doc?.updatedAt,
    };
  }

  static async getConfig(): Promise<ErpIntegrationPublicConfig> {
    const stored = await this.readStoredConfig();
    return this.toPublicConfig(stored);
  }

  static async saveConfig(
    input: ErpConfigSaveInput,
    actor: { uid: string; email: string }
  ): Promise<ErpIntegrationPublicConfig> {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Service Unavailable.');

    if (input.endpointUrl.trim()) {
      validateErpEndpointUrl(input.endpointUrl);
    } else if (input.enabled) {
      throw new Error('Validation Error: Endpoint URL is required when ERP integration is enabled.');
    }

    const existing = await this.readStoredConfig();

    let secretEncrypted = existing?.secretEncrypted || '';
    let secretPreview = existing?.secretPreview || '';

    if (input.clearSecret) {
      secretEncrypted = '';
      secretPreview = '';
    } else if (input.secretPlaintext && input.secretPlaintext.trim()) {
      const cleanSecret = input.secretPlaintext.trim();
      secretEncrypted = encryptErpSecret(cleanSecret);
      secretPreview = maskSecret(cleanSecret);
    }

    const now = new Date().toISOString();
    const nextDoc: StoredErpIntegrationDoc = {
      enabled: input.enabled ?? existing?.enabled ?? true,
      providerLabel: (input.providerLabel ?? existing?.providerLabel ?? 'Institution ERP').trim().slice(0, 80),
      endpointUrl: input.endpointUrl.trim(),
      authType: input.authType ?? existing?.authType ?? 'NONE',
      authHeaderName: (input.authHeaderName ?? existing?.authHeaderName ?? 'X-API-Key').trim() || 'X-API-Key',
      secretEncrypted,
      secretPreview,
      responseDataPath: (input.responseDataPath ?? existing?.responseDataPath ?? '').trim(),
      fieldMapping: {
        ...DEFAULT_ERP_FIELD_MAPPING,
        ...(existing?.fieldMapping || {}),
        ...(input.fieldMapping || {}),
      },
      teamAliases: input.teamAliases ?? existing?.teamAliases ?? {},
      classToCategoryRules: input.classToCategoryRules ?? existing?.classToCategoryRules ?? [],
      defaultTeamCode: (input.defaultTeamCode ?? existing?.defaultTeamCode ?? '').trim().toUpperCase(),
      defaultCategoryCode: (input.defaultCategoryCode ?? existing?.defaultCategoryCode ?? '').trim().toUpperCase(),
      lastSyncAt: existing?.lastSyncAt,
      lastSyncStatus: existing?.lastSyncStatus,
      lastSyncSummary: existing?.lastSyncSummary,
      updatedAt: now,
      updatedBy: actor.uid,
    };

    const { error: upsertErr } = await admin.from('settings').upsert(
      {
        key: ERP_SETTINGS_KEY,
        value: nextDoc as unknown as NonNullable<Json>,
        is_public: false,
        updated_at: now,
        updated_by: actor.uid,
      },
      { onConflict: 'key' }
    );
    if (upsertErr) throw new Error(`Database Error: ${upsertErr.message}`);

    await writeAuditLog(admin, {
      action: 'UPDATE_ERP_INTEGRATION_CONFIG',
      actorId: actor.uid,
      actorEmail: actor.email,
      actorRole: 'SUPER_ADMIN',
      targetCollection: 'settings',
      targetDocId: PRIMARY_FESTIVAL_ID,
      details: {
        providerLabel: nextDoc.providerLabel,
        endpointUrl: nextDoc.endpointUrl,
        authType: nextDoc.authType,
        enabled: nextDoc.enabled,
      },
      timestamp: now,
    });

    return this.toPublicConfig(nextDoc);
  }

  private static async fetchErpRecords(
    stored: StoredErpIntegrationDoc,
    secretOverride?: string
  ): Promise<Array<Record<string, unknown>>> {
    if (!stored.endpointUrl?.trim()) {
      throw new Error('Validation Error: Configure the ERP Endpoint URL first.');
    }
    const parsedUrl = validateErpEndpointUrl(stored.endpointUrl);
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    const secret = secretOverride?.trim()
      ? secretOverride.trim()
      : stored.secretEncrypted
        ? decryptErpSecret(stored.secretEncrypted)
        : '';

    if (stored.authType === 'BEARER' && secret) {
      headers.Authorization = `Bearer ${secret}`;
    } else if (stored.authType === 'API_KEY_HEADER' && secret) {
      headers[stored.authHeaderName || 'X-API-Key'] = secret;
    } else if (stored.authType === 'BASIC' && secret) {
      headers.Authorization = `Basic ${Buffer.from(secret, 'utf8').toString('base64')}`;
    }

    const res = await fetch(parsedUrl.toString(), {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(15000),
      cache: 'no-store',
    });

    if (!res.ok) {
      throw new Error(`ERP Endpoint returned HTTP ${res.status} (${res.statusText || 'Error'}).`);
    }

    const payload = await res.json().catch(() => {
      throw new Error('ERP Response Error: Endpoint did not return valid JSON.');
    });

    return extractRecordsArray(payload, stored.responseDataPath);
  }

  static async testConnection(
    override?: ErpConfigSaveInput
  ): Promise<{
    ok: true;
    totalRecords: number;
    sampleKeys: string[];
    sampleRecords: Array<Record<string, unknown>>;
  }> {
    const existing = await this.readStoredConfig();

    const effective: StoredErpIntegrationDoc = {
      ...this.toPublicConfig(existing),
      secretEncrypted: existing?.secretEncrypted,
      ...(override
        ? {
            endpointUrl: override.endpointUrl ?? existing?.endpointUrl ?? '',
            authType: override.authType ?? existing?.authType ?? 'NONE',
            authHeaderName: override.authHeaderName ?? existing?.authHeaderName ?? 'X-API-Key',
            responseDataPath: override.responseDataPath ?? existing?.responseDataPath ?? '',
          }
        : {}),
    };

    const records = await this.fetchErpRecords(effective, override?.secretPlaintext);
    const sampleRecords = records.slice(0, 5);
    const sampleKeys = Array.from(
      new Set(sampleRecords.flatMap((r) => Object.keys(r)))
    ).slice(0, 40);

    return {
      ok: true,
      totalRecords: records.length,
      sampleKeys,
      sampleRecords,
    };
  }

  static async previewSync(): Promise<BulkImportPreviewResult & { fetchedCount: number }> {
    const stored = await this.readStoredConfig();
    if (!stored) {
      throw new Error('Validation Error: Save your ERP connection configuration before syncing.');
    }
    const records = await this.fetchErpRecords(stored);
    const participants = mapErpRecordsToParticipantRows(records, this.toPublicConfig(stored));
    const existing = await FestivalBulkImportService.loadExistingSnapshot();

    const planned = planBulkImport(
      {
        categories: [],
        teams: [],
        competitions: [],
        participants,
        detectedSheets: ['participants'],
      },
      existing
    );

    return {
      ...planned.preview,
      fetchedCount: records.length,
    };
  }

  static async commitSync(
    actor: { uid: string; email: string }
  ): Promise<BulkImportCommitResult & { fetchedCount: number }> {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database Service Unavailable.');

    const stored = await this.readStoredConfig();
    if (!stored) {
      throw new Error('Validation Error: Save your ERP connection configuration before syncing.');
    }

    try {
      const records = await this.fetchErpRecords(stored);
      const participants = mapErpRecordsToParticipantRows(records, this.toPublicConfig(stored));
      const existing = await FestivalBulkImportService.loadExistingSnapshot();
      const planned = planBulkImport(
        {
          categories: [],
          teams: [],
          competitions: [],
          participants,
          detectedSheets: ['participants'],
        },
        existing
      );

      const result = await FestivalBulkImportService.commitPlannedData({
        planned,
        actor,
        auditAction: 'ERP_SYNC_PARTICIPANTS',
        auditDetails: {
          providerLabel: stored.providerLabel,
          fetchedCount: records.length,
        },
      });

      const now = new Date().toISOString();
      const summary = `Fetched ${records.length}, added ${result.createdCounts.participants}, skipped ${result.summary.participants.skippedDuplicates}.`;
      const updatedDoc: StoredErpIntegrationDoc = {
        ...stored,
        lastSyncAt: now,
        lastSyncStatus: 'SUCCESS',
        lastSyncSummary: summary,
      };
      await admin.from('settings').upsert(
        {
          key: ERP_SETTINGS_KEY,
          value: updatedDoc as unknown as NonNullable<Json>,
          is_public: false,
          updated_at: now,
          updated_by: actor.uid,
        },
        { onConflict: 'key' }
      );

      return { ...result, fetchedCount: records.length };
    } catch (err) {
      const now = new Date().toISOString();
      const message = err instanceof Error ? err.message : 'ERP sync failed.';
      const errDoc: StoredErpIntegrationDoc = {
        ...stored,
        lastSyncAt: now,
        lastSyncStatus: 'ERROR',
        lastSyncSummary: message.slice(0, 240),
      };
      await admin.from('settings').upsert(
        {
          key: ERP_SETTINGS_KEY,
          value: errDoc as unknown as NonNullable<Json>,
          is_public: false,
          updated_at: now,
          updated_by: actor.uid,
        },
        { onConflict: 'key' }
      );
      throw err;
    }
  }
}
