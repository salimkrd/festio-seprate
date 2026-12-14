'use client';

import React, { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { getSupabaseAccessToken } from '@/lib/supabase/clientAuth';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Wifi,
} from 'lucide-react';
import type { BulkImportPreviewResult } from '@/services/festivalBulkImportService';
import type {
  ErpAuthType,
  ErpClassCategoryRule,
  ErpFieldMapping,
  ErpIntegrationPublicConfig,
} from '@/services/erpIntegrationService';
import type { FestivalConsoleRecord } from '@/types/fest';

interface FestErpConnectorPanelProps {
  festival: FestivalConsoleRecord;
  currentUser: User | null;
  onDataChanged: (message: string) => Promise<void>;
  onFeedback: (feedback: { type: 'success' | 'error'; text: string } | null) => void;
}

const DEFAULT_MAPPING: ErpFieldMapping = {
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

export function FestErpConnectorPanel({
  festival,
  currentUser,
  onDataChanged,
  onFeedback,
}: FestErpConnectorPanelProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [enabled, setEnabled] = useState(true);
  const [providerLabel, setProviderLabel] = useState('Institution ERP');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [authType, setAuthType] = useState<ErpAuthType>('BEARER');
  const [authHeaderName, setAuthHeaderName] = useState('X-API-Key');
  const [secretPlaintext, setSecretPlaintext] = useState('');
  const [hasSecret, setHasSecret] = useState(false);
  const [secretPreview, setSecretPreview] = useState('');
  const [responseDataPath, setResponseDataPath] = useState('');
  const [fieldMapping, setFieldMapping] = useState<ErpFieldMapping>(DEFAULT_MAPPING);
  const [classRules, setClassRules] = useState<ErpClassCategoryRule[]>([]);
  const [teamAliasText, setTeamAliasText] = useState('');
  const [defaultTeamCode, setDefaultTeamCode] = useState('');
  const [defaultCategoryCode, setDefaultCategoryCode] = useState('');
  const [encryptionConfigured, setEncryptionConfigured] = useState(true);
  const [lastSyncInfo, setLastSyncInfo] = useState<{
    at?: string;
    status?: string;
    summary?: string;
  }>({});

  const [testResult, setTestResult] = useState<{
    totalRecords: number;
    sampleKeys: string[];
    sampleRecords: Array<Record<string, unknown>>;
  } | null>(null);
  const [syncPreview, setSyncPreview] = useState<(BulkImportPreviewResult & { fetchedCount: number }) | null>(null);

  useEffect(() => {
    if (!currentUser) return;
    let mounted = true;
    getSupabaseAccessToken()
      .then((token) =>
        fetch(`/api/super-admin/festivals/${encodeURIComponent(festival.id)}/erp`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        })
      )
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not load ERP settings.');
        if (!mounted || !data.config) return;
        setEncryptionConfigured(data.encryptionConfigured !== false);
        const cfg = data.config as ErpIntegrationPublicConfig;
        setEnabled(cfg.enabled);
        setProviderLabel(cfg.providerLabel || 'Institution ERP');
        setEndpointUrl(cfg.endpointUrl || '');
        setAuthType(cfg.authType || 'NONE');
        setAuthHeaderName(cfg.authHeaderName || 'X-API-Key');
        setHasSecret(cfg.hasSecret);
        setSecretPreview(cfg.secretPreview || '');
        setResponseDataPath(cfg.responseDataPath || '');
        setFieldMapping({ ...DEFAULT_MAPPING, ...(cfg.fieldMapping || {}) });
        setClassRules(Array.isArray(cfg.classToCategoryRules) ? cfg.classToCategoryRules : []);
        setTeamAliasText(
          Object.entries(cfg.teamAliases || {})
            .map(([k, v]) => `${k}=${v}`)
            .join('\n')
        );
        setDefaultTeamCode(cfg.defaultTeamCode || '');
        setDefaultCategoryCode(cfg.defaultCategoryCode || '');
        setLastSyncInfo({
          at: cfg.lastSyncAt,
          status: cfg.lastSyncStatus,
          summary: cfg.lastSyncSummary,
        });
      })
      .catch((err) => {
        if (mounted) {
          onFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Failed to load ERP settings.',
          });
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [festival.id, currentUser, onFeedback]);

  const parseAliases = (): Record<string, string> => {
    const map: Record<string, string> = {};
    teamAliasText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .forEach((line) => {
        const eq = line.indexOf('=');
        if (eq > 0) {
          const left = line.slice(0, eq).trim();
          const right = line.slice(eq + 1).trim();
          if (left && right) map[left] = right;
        }
      });
    return map;
  };

  const buildPayload = () => ({
    enabled,
    providerLabel,
    endpointUrl,
    authType,
    authHeaderName,
    ...(secretPlaintext.trim() ? { secretPlaintext: secretPlaintext.trim() } : {}),
    responseDataPath,
    fieldMapping,
    teamAliases: parseAliases(),
    classToCategoryRules: classRules.filter((r) => r.matchPattern.trim() && r.categoryCodeOrName.trim()),
    defaultTeamCode,
    defaultCategoryCode,
  });

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || saving) return;
    onFeedback(null);
    setSaving(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch(`/api/super-admin/festivals/${encodeURIComponent(festival.id)}/erp`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(buildPayload()),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save ERP config.');
      setHasSecret(Boolean(data.config?.hasSecret));
      setSecretPreview(data.config?.secretPreview || '');
      setSecretPlaintext('');
      onFeedback({ type: 'success', text: 'ERP connection settings saved securely.' });
    } catch (err) {
      onFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save ERP settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    if (!currentUser || testing) return;
    onFeedback(null);
    setTesting(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch(`/api/super-admin/festivals/${encodeURIComponent(festival.id)}/erp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'test',
          config: buildPayload(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Connection test failed.');
      setTestResult(data);
      onFeedback({
        type: 'success',
        text: `Connected! Found ${data.totalRecords} student record(s) from ERP.`,
      });
    } catch (err) {
      setTestResult(null);
      onFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'ERP connection test failed.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSyncAction = async (action: 'preview' | 'commit') => {
    if (!currentUser) return;
    onFeedback(null);
    const setBusy = action === 'preview' ? setPreviewing : setSyncing;
    setBusy(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch(`/api/super-admin/festivals/${encodeURIComponent(festival.id)}/erp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `ERP ${action} failed.`);

      if (action === 'preview') {
        setSyncPreview(data);
      } else {
        setSyncPreview(null);
        const added = data.createdCounts?.participants || 0;
        const skipped = data.summary?.participants?.skippedDuplicates || 0;
        const ranges = Array.isArray(data.assignedChestRanges) ? data.assignedChestRanges : [];
        const chestInfo = ranges.length > 0
          ? ` (Chest Nos: ${ranges.map((r: { categoryName: string; from: string; to: string }) => `${r.categoryName} ${r.from}–${r.to}`).join(', ')})`
          : '';
        setLastSyncInfo({
          at: new Date().toISOString(),
          status: 'SUCCESS',
          summary: `Fetched ${data.fetchedCount}, added ${added}, skipped ${skipped}.`,
        });
        await onDataChanged(`ERP Sync complete: added ${added} participants, skipped ${skipped}${chestInfo}.`);
      }
    } catch (err) {
      onFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : `ERP ${action} failed.`,
      });
    } finally {
      setBusy(false);
    }
  };

  const isLocalHost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const handleLoadLocalDemoPreset = () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3000';
    setEnabled(true);
    setProviderLabel('Demo Campus ERP');
    setEndpointUrl(`${origin}/api/dev/mock-erp/students`);
    setResponseDataPath('data.students');
    setAuthType('BEARER');
    setSecretPlaintext('demo-erp-token-2026');
    setFieldMapping({
      externalId: 'admissionNo',
      name: 'fullName',
      team: 'house',
      category: '',
      classGrade: 'class',
      dob: 'dob',
      place: 'city',
      phone: 'mobile',
      email: 'email',
      remarks: '',
    });
    setClassRules([
      { matchPattern: '+1, +2', categoryCodeOrName: 'SEC' },
      { matchPattern: 'UG, PG', categoryCodeOrName: 'MAS' },
    ]);
    setTeamAliasText('Qahira House=QHR\nBukhara House=BKR');
    setTestResult(null);
    setSyncPreview(null);
    onFeedback({
      type: 'success',
      text: 'Loaded local demo ERP settings. Click "Test Connection", then "Save ERP Config" -> "Preview ERP Sync".',
    });
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[#DCE4F7] bg-white p-6 flex items-center gap-2 text-xs text-[#475569]">
        <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5]" />
        <span>Loading ERP connector configuration...</span>
      </div>
    );
  }

  return (
    <form onSubmit={handleSaveConfig} className="space-y-4">
      <div className="rounded-2xl border border-[#DCE4F7] bg-white p-5 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
              <Database className="h-4 w-4 text-[#4F46E5]" />
              <span>School / College ERP Student Sync</span>
            </h3>
            <p className="mt-0.5 text-[#475569]">
              Connect an institution REST API to import participants directly. API tokens are encrypted and never exposed to client browsers.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 font-semibold text-[#1E293B] cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 rounded text-[#4F46E5]"
            />
            <span>Enabled</span>
          </label>
        </div>

        {!encryptionConfigured && (
          <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-[11px] text-[#92400E] flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#D97706]" />
            <span>
              <strong>Live Secret Missing:</strong> Configure <code>ERP_ENCRYPTION_SECRET</code> or{' '}
              <code>QR_SIGNING_SECRET</code> in your server environment variables before saving ERP API tokens in production.
            </span>
          </div>
        )}

        {lastSyncInfo.at && (
          <div className="rounded-xl border border-[#DCE4F7] bg-[#F8FAFF] px-3 py-2 text-[11px] text-[#475569]">
            Last sync ({new Date(lastSyncInfo.at).toLocaleString()}):{' '}
            <strong className={lastSyncInfo.status === 'ERROR' ? 'text-[#E11D48]' : 'text-[#059669]'}>
              {lastSyncInfo.status}
            </strong>{' '}
            — {lastSyncInfo.summary}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-[#334155] mb-1">ERP / Institution Label</label>
            <input
              type="text"
              value={providerLabel}
              onChange={(e) => setProviderLabel(e.target.value)}
              placeholder="e.g. Campus ERP"
              className="w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-xs text-[#0F172A]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#334155] mb-1">JSON Array Path (optional)</label>
            <input
              type="text"
              value={responseDataPath}
              onChange={(e) => setResponseDataPath(e.target.value)}
              placeholder="e.g. data.students (blank = auto-detect)"
              className="w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-xs font-mono text-[#0F172A]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold text-[#334155] mb-1">Students API Endpoint URL (HTTPS)</label>
            <input
              type="url"
              required
              value={endpointUrl}
              onChange={(e) => setEndpointUrl(e.target.value)}
              placeholder="https://erp.school.edu/api/v1/students"
              className="w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-xs font-mono text-[#0F172A]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#334155] mb-1">Authentication Type</label>
            <select
              value={authType}
              onChange={(e) => setAuthType(e.target.value as ErpAuthType)}
              className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A]"
            >
              <option value="NONE">None (Public / Signed URL)</option>
              <option value="BEARER">Bearer Token (Authorization header)</option>
              <option value="API_KEY_HEADER">API Key Custom Header</option>
              <option value="BASIC">Basic Auth (user:password)</option>
            </select>
          </div>
          {authType === 'API_KEY_HEADER' && (
            <div>
              <label className="block font-semibold text-[#334155] mb-1">API Key Header Name</label>
              <input
                type="text"
                value={authHeaderName}
                onChange={(e) => setAuthHeaderName(e.target.value)}
                placeholder="X-API-Key"
                className="w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-xs font-mono text-[#0F172A]"
              />
            </div>
          )}
          {authType !== 'NONE' && (
            <div className={authType === 'API_KEY_HEADER' ? 'sm:col-span-2' : ''}>
              <label className="block font-semibold text-[#334155] mb-1">
                Token / Secret {hasSecret && <span className="text-[#059669]">(Saved: {secretPreview})</span>}
              </label>
              <input
                type="password"
                value={secretPlaintext}
                onChange={(e) => setSecretPlaintext(e.target.value)}
                placeholder={hasSecret ? 'Leave blank to keep existing secret' : 'Paste API token or key'}
                className="w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-xs font-mono text-[#0F172A]"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!endpointUrl.trim() || testing}
            onClick={handleTestConnection}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] hover:bg-[#E0E7FF] disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-[#3730A3] cursor-pointer"
          >
            {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wifi className="h-3.5 w-3.5" />}
            <span>{testing ? 'Testing...' : 'Test Connection & Inspect Fields'}</span>
          </button>
          {isLocalHost && (
            <button
              type="button"
              onClick={handleLoadLocalDemoPreset}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] hover:bg-[#D1FAE5] px-3.5 py-2 text-xs font-bold text-[#065F46] cursor-pointer"
            >
              <span>Load Local Demo ERP</span>
            </button>
          )}
        </div>

        {testResult && (
          <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3 space-y-2 text-[11px]">
            <p className="font-bold text-[#065F46]">
              Sample OK — {testResult.totalRecords} records detected. Available JSON keys:
            </p>
            <div className="flex flex-wrap gap-1">
              {testResult.sampleKeys.map((k) => (
                <code key={k} className="rounded bg-white px-1.5 py-0.5 font-mono text-[#0F172A] border border-[#A7F3D0]">
                  {k}
                </code>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Field Mapping */}
      <div className="rounded-2xl border border-[#DCE4F7] bg-white p-5 space-y-3 text-xs">
        <h4 className="font-bold text-[#0F172A]">JSON Field Mapping</h4>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {(
            [
              ['externalId', 'Admission / ERP ID'],
              ['name', 'Student Name *'],
              ['team', 'Team / House Field'],
              ['category', 'Category Field'],
              ['classGrade', 'Class / Grade Field'],
              ['dob', 'DOB Field'],
              ['place', 'Place / City'],
              ['phone', 'Phone'],
              ['email', 'Email'],
            ] as Array<[keyof ErpFieldMapping, string]>
          ).map(([key, label]) => (
            <div key={key}>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">{label}</label>
              <input
                type="text"
                value={fieldMapping[key] || ''}
                onChange={(e) => setFieldMapping((prev) => ({ ...prev, [key]: e.target.value }))}
                className="w-full rounded-lg border border-[#CBD5E1] px-2.5 py-1.5 text-xs font-mono text-[#0F172A]"
              />
            </div>
          ))}
        </div>

        {/* Class to Category Rules */}
        <div className="pt-2 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#0F172A]">Class-to-Category Rules (optional)</span>
            <button
              type="button"
              onClick={() =>
                setClassRules((prev) => [...prev, { matchPattern: '', categoryCodeOrName: '' }])
              }
              className="inline-flex items-center gap-1 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF] px-2.5 py-1 text-[11px] font-bold text-[#4338CA] cursor-pointer"
            >
              <Plus className="h-3 w-3" /> Add Rule
            </button>
          </div>
          <p className="text-[11px] text-[#64748B]">
            If ERP only has Class/Grade (e.g. Class 5, 6, 7), map ranges like <code>5-7</code> or{' '}
            <code>8,9,10</code> to Category Codes (e.g. <code>CAT-JR</code>).
          </p>
          {classRules.map((rule, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                type="text"
                value={rule.matchPattern}
                onChange={(e) =>
                  setClassRules((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, matchPattern: e.target.value } : r))
                  )
                }
                placeholder="Class pattern (e.g. 5-7)"
                className="flex-1 rounded-lg border border-[#CBD5E1] px-2.5 py-1.5 text-xs"
              />
              <span className="text-[#64748B]">→</span>
              <input
                type="text"
                value={rule.categoryCodeOrName}
                onChange={(e) =>
                  setClassRules((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, categoryCodeOrName: e.target.value } : r))
                  )
                }
                placeholder="Category Code (e.g. CAT-JR)"
                className="flex-1 rounded-lg border border-[#CBD5E1] px-2.5 py-1.5 text-xs font-mono"
              />
              <button
                type="button"
                onClick={() => setClassRules((prev) => prev.filter((_, i) => i !== idx))}
                className="p-1.5 text-[#E11D48] hover:bg-[#FFF1F2] rounded-lg cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
          <div className="sm:col-span-1">
            <label className="block text-[11px] font-semibold text-[#475569] mb-1">
              Default Team Code (fallback)
            </label>
            <input
              type="text"
              value={defaultTeamCode}
              onChange={(e) => setDefaultTeamCode(e.target.value.toUpperCase())}
              placeholder="e.g. ABH"
              className="w-full rounded-lg border border-[#CBD5E1] px-2.5 py-1.5 text-xs font-mono"
            />
          </div>
          <div className="sm:col-span-1">
            <label className="block text-[11px] font-semibold text-[#475569] mb-1">
              Default Category Code (fallback)
            </label>
            <input
              type="text"
              value={defaultCategoryCode}
              onChange={(e) => setDefaultCategoryCode(e.target.value.toUpperCase())}
              placeholder="e.g. CAT-GEN"
              className="w-full rounded-lg border border-[#CBD5E1] px-2.5 py-1.5 text-xs font-mono"
            />
          </div>
          <div className="sm:col-span-1">
            <label className="block text-[11px] font-semibold text-[#475569] mb-1">
              Team Aliases (ERP=Code per line)
            </label>
            <textarea
              rows={2}
              value={teamAliasText}
              onChange={(e) => setTeamAliasText(e.target.value)}
              placeholder={'Red House=RED\nBlue House=BLU'}
              className="w-full rounded-lg border border-[#CBD5E1] px-2.5 py-1 text-[11px] font-mono"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E2E8F0]">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>{saving ? 'Saving...' : 'Save ERP Config'}</span>
          </button>
          <button
            type="button"
            disabled={!endpointUrl.trim() || previewing}
            onClick={() => handleSyncAction('preview')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            {previewing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            <span>{previewing ? 'Fetching...' : 'Preview ERP Sync'}</span>
          </button>
        </div>

        {syncPreview && (
          <div className="rounded-xl border border-[#C7D2FE] bg-[#F8FAFF] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#0F172A]">
                ERP Sync Preview ({syncPreview.fetchedCount} fetched)
              </span>
              <span className="text-[11px] font-bold text-[#059669]">
                +{syncPreview.summary.participants.toCreate} new ·{' '}
                {syncPreview.summary.participants.skippedDuplicates} skipped ·{' '}
                {syncPreview.summary.participants.errors} errors
              </span>
            </div>
            {syncPreview.errors.length > 0 && (
              <div className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-2.5 max-h-32 overflow-y-auto text-[11px] text-[#9F1239]">
                <p className="font-bold flex items-center gap-1 mb-1">
                  <AlertCircle className="h-3.5 w-3.5" /> Mapping Errors:
                </p>
                {syncPreview.errors.slice(0, 15).map((e, idx) => (
                  <p key={idx}>• Row {e.rowNumber}: {e.message}</p>
                ))}
              </div>
            )}
            <button
              type="button"
              disabled={!syncPreview.canCommit || syncPreview.summary.participants.toCreate === 0 || syncing}
              onClick={() => handleSyncAction('commit')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white cursor-pointer"
            >
              {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              <span>
                {syncing
                  ? 'Syncing...'
                  : `Confirm Sync (${syncPreview.summary.participants.toCreate} participants)`}
              </span>
            </button>
          </div>
        )}
      </div>
    </form>
  );
}
