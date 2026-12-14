'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { getSupabaseAccessToken } from '@/lib/supabase/clientAuth';
import { useFest } from '@/context/FestContext';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import {
  type ScoringGrade,
  type ScoringNormalizedPosition,
  type ScoringProfileSettings,
  type TieBreakerPolicy,
} from '@/domain/platformConfig';
import {
  SAHITHYOLSAV_LEGACY_SCORING_PROFILE,
  buildNeutralBlankScoringProfile,
} from '@/domain/scoring';
import { Award, CheckCircle2, Plus, RefreshCw, Sparkles } from 'lucide-react';

const GRADE_ROWS: ScoringGrade[] = ['A+', 'A', 'B', 'C', 'NO_GRADE'];
const POSITION_COLS: Array<{ key: ScoringNormalizedPosition; label: string }> = [
  { key: 1, label: '1st Place' },
  { key: 2, label: '2nd Place' },
  { key: 3, label: '3rd Place' },
  { key: 'NO_PRIZE', label: 'No Prize' },
];

export function ScoringProfileLibrary() {
  const { scopedHeaders, festivalId } = useFest();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeProfile, setActiveProfile] = useState<ScoringProfileSettings>(SAHITHYOLSAV_LEGACY_SCORING_PROFILE);
  const [profiles, setProfiles] = useState<ScoringProfileSettings[]>([SAHITHYOLSAV_LEGACY_SCORING_PROFILE]);
  const [showBuilder, setShowBuilder] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const [draft, setDraft] = useState<ScoringProfileSettings>(() => buildNeutralBlankScoringProfile());

  const loadProfiles = useCallback(async () => {
    const token = await getSupabaseAccessToken();
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/admin/scoring-profiles', {
        headers: scopedHeaders({ Authorization: `Bearer ${token}` }),
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not load scoring profiles.');
      if (data.activeProfile) setActiveProfile(data.activeProfile);
      if (Array.isArray(data.profiles)) setProfiles(data.profiles);
    } catch (err: unknown) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to load mark systems.',
      });
    } finally {
      setLoading(false);
    }
  }, [scopedHeaders]);

  useEffect(() => {
    loadProfiles();
  }, [loadProfiles, festivalId]);

  const handleActivateSahithyolsav = async () => {
    if (saving) return;
    const token = await getSupabaseAccessToken();
    if (!token) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/scoring-profiles', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify({ action: 'ACTIVATE_SAHITHYOLSAV' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to activate Sahithyolsav point system.');
      if (data.activeProfile) setActiveProfile(data.activeProfile);
      setFeedback({
        tone: 'success',
        text: 'Sahithyolsav Point System (sahithyolsav-v1) is now active for future confirmations.',
      });
      await loadProfiles();
    } catch (err: unknown) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Could not activate Sahithyolsav system.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleActivateProfile = async (profileId: string) => {
    if (saving) return;
    const token = await getSupabaseAccessToken();
    if (!token) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/scoring-profiles', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify({ action: 'ACTIVATE', profileId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not activate scoring profile.');
      if (data.activeProfile) setActiveProfile(data.activeProfile);
      setFeedback({
        tone: 'success',
        text: `Activated "${data.activeProfile?.name || profileId}". Existing published results keep their stamped rules.`,
      });
      await loadProfiles();
    } catch (err: unknown) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Could not activate profile.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleOpenNewBuilder = () => {
    const clean = buildNeutralBlankScoringProfile();
    clean.id = `custom-system-${Date.now().toString().slice(-4)}`;
    clean.name = 'Custom Points System';
    setDraft(clean);
    setShowBuilder(true);
    setFeedback(null);
  };

  const handleCloneProfile = (source: ScoringProfileSettings) => {
    setDraft({
      ...structuredClone(source),
      id: `${source.id}-custom`,
      name: `${source.name} (Copy)`,
      isLegacyPreset: false,
    });
    setShowBuilder(true);
    setFeedback(null);
  };

  const updateMatrixCell = (
    compType: 'SOLO' | 'GROUP',
    grade: ScoringGrade,
    pos: ScoringNormalizedPosition,
    val: string
  ) => {
    const numeric = Math.max(0, Number(val) || 0);
    setDraft(prev => ({
      ...prev,
      pointsMatrix: {
        ...prev.pointsMatrix,
        [compType]: {
          ...prev.pointsMatrix[compType],
          [grade]: {
            ...prev.pointsMatrix[compType][grade],
            [pos]: numeric,
          },
        },
      },
    }));
  };

  const updateBoundary = (grade: 'A+' | 'A' | 'B' | 'C', val: string) => {
    const pct = Math.min(100, Math.max(0, Number(val) || 0));
    setDraft(prev => ({
      ...prev,
      gradeBoundaries: prev.gradeBoundaries.map(rule =>
        rule.grade === grade ? { ...rule, minPercentage: pct } : rule
      ),
    }));
  };

  const handleSaveCustomProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const token = await getSupabaseAccessToken();
    if (!token) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/scoring-profiles', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify({
          action: 'SAVE',
          profile: draft,
          activate: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save scoring profile.');
      setShowBuilder(false);
      setFeedback({
        tone: 'success',
        text: `Saved & activated "${data.profile?.name || draft.name}" (v${data.profile?.version || 1}).`,
      });
      await loadProfiles();
    } catch (err: unknown) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to save custom mark system.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      id="scoring-library"
      className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-6 space-y-5"
    >
      <div className="flex flex-col gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-blue-700">
            <Award className="h-3.5 w-3.5" />
            <span>Mark &amp; Point System Library</span>
          </div>
          <h2 className="mt-2 text-lg font-bold text-slate-900">
            Active Scoring Rules: {activeProfile.name} (v{activeProfile.version})
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Choose the built-in Sahithyolsav point system or build a custom mark &amp; point matrix. Previously published results keep their stamped profile version.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={activeProfile.id === SAHITHYOLSAV_LEGACY_SCORING_PROFILE.id ? 'secondary' : 'outline'}
            size="sm"
            isLoading={saving}
            onClick={handleActivateSahithyolsav}
            leftIcon={<Sparkles className="h-4 w-4 text-amber-600" />}
          >
            {activeProfile.id === SAHITHYOLSAV_LEGACY_SCORING_PROFILE.id
              ? 'Sahithyolsav Point System Active'
              : 'Use Sahithyolsav Point System'}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleOpenNewBuilder}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            + Add New Mark System
          </Button>
          <Button variant="ghost" size="sm" onClick={loadProfiles} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
            feedback.tone === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Custom Builder Form */}
      {showBuilder && (
        <form
          onSubmit={handleSaveCustomProfile}
          className="rounded-xl border border-blue-200 bg-slate-50 p-4 sm:p-5 space-y-5"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Create / Update Custom Mark System</h3>
              <p className="text-xs text-slate-500">Define Solo &amp; Group points, grades, and tie-breaking behavior.</p>
            </div>
            <button
              type="button"
              onClick={() => setShowBuilder(false)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700">Profile Name</span>
              <input
                type="text"
                required
                value={draft.name}
                onChange={e => setDraft(prev => ({ ...prev, name: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700">Profile Slug / ID</span>
              <input
                type="text"
                required
                value={draft.id}
                onChange={e => setDraft(prev => ({ ...prev, id: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700">Tie-Breaker Policy</span>
              <select
                value={draft.tieBreakerPolicy}
                onChange={e =>
                  setDraft(prev => ({ ...prev, tieBreakerPolicy: e.target.value as TieBreakerPolicy }))
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="SHARED_DENSE_RANK">Shared Dense Rank</option>
                <option value="STANDARD_COMPETITION_RANK">Standard Competition Rank</option>
                <option value="PRIMARY_CRITERION_TIEBREAK">Primary Criterion Tie-Break</option>
                <option value="MANUAL_ADMIN_OVERRIDE">Manual Admin Override</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-6 rounded-lg border border-slate-200 bg-white p-3.5">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.useGrades}
                onChange={e => setDraft(prev => ({ ...prev, useGrades: e.target.checked }))}
                className="h-4 w-4 accent-blue-600"
              />
              <span>Enable Grade Thresholds (A+ / A / B / C)</span>
            </label>

            {draft.useGrades && (
              <div className="flex flex-wrap items-center gap-3">
                {(['A+', 'A', 'B', 'C'] as const).map(gradeKey => {
                  const current = draft.gradeBoundaries.find(b => b.grade === gradeKey)?.minPercentage ?? 0;
                  return (
                    <label key={gradeKey} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <span>{gradeKey} &ge;</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={current}
                        onChange={e => updateBoundary(gradeKey, e.target.value)}
                        className="w-16 rounded border border-slate-300 px-2 py-1 text-xs text-slate-900"
                      />
                      <span>%</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {(['SOLO', 'GROUP'] as const).map(compType => (
              <div key={compType} className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-3">
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-800">
                  {compType} Points Matrix
                </h4>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-slate-500">
                      <th className="py-1.5 pr-2">Grade</th>
                      {POSITION_COLS.map(col => (
                        <th key={String(col.key)} className="py-1.5 px-1">{col.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(draft.useGrades ? GRADE_ROWS : (['NO_GRADE'] as ScoringGrade[])).map(grade => (
                      <tr key={grade} className="border-b border-slate-100 last:border-b-0">
                        <td className="py-1.5 pr-2 font-bold text-slate-700">{grade}</td>
                        {POSITION_COLS.map(col => (
                          <td key={String(col.key)} className="py-1 px-1">
                            <input
                              type="number"
                              min={0}
                              step="0.5"
                              value={draft.pointsMatrix[compType][grade][col.key]}
                              onChange={e => updateMatrixCell(compType, grade, col.key, e.target.value)}
                              className="w-16 rounded border border-slate-300 px-2 py-1 text-xs text-slate-900"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setShowBuilder(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={saving}>
              Save &amp; Activate Mark System
            </Button>
          </div>
        </form>
      )}

      {/* Saved Profiles Library List */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {profiles.map(profile => {
          const isActive = profile.id === activeProfile.id;
          return (
            <div
              key={profile.id}
              className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                isActive ? 'border-blue-500 bg-blue-50/40' : 'border-slate-200 bg-slate-50/50'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-slate-500">{profile.id}</span>
                  {isActive ? (
                    <Badge variant="success" size="sm">
                      <CheckCircle2 className="mr-1 h-3 w-3" /> Active v{profile.version}
                    </Badge>
                  ) : (
                    <Badge variant="default" size="sm">v{profile.version}</Badge>
                  )}
                </div>
                <h3 className="mt-1.5 text-sm font-bold text-slate-900">{profile.name}</h3>
                <p className="mt-1 text-xs text-slate-600">
                  {profile.useGrades ? 'Grade-Weighted Matrix' : 'Rank-Only Points'} · Solo 1st:{' '}
                  {profile.pointsMatrix.SOLO[profile.useGrades ? 'A+' : 'NO_GRADE'][1]} pts · Group 1st:{' '}
                  {profile.pointsMatrix.GROUP[profile.useGrades ? 'A+' : 'NO_GRADE'][1]} pts
                </p>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-200/70">
                {!isActive && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saving}
                    onClick={() => handleActivateProfile(profile.id)}
                  >
                    Activate
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleCloneProfile(profile)}
                >
                  Clone / Customize
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
