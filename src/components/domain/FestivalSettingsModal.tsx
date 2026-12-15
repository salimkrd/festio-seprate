'use client';

import React, { useEffect, useState } from 'react';
import { useFest } from '@/context/FestContext';
import { getSupabaseAccessToken } from '@/lib/supabase/clientAuth';
import { normalizeFestivalSettings } from '@/domain/festivalSettings';
import {
  PUBLIC_SECTION_KEYS,
} from '@/domain/platformConfig';
import {
  PUBLIC_SECTION_LABELS,
  normalizePublicSections,
} from '@/domain/publicI18n';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { FestivalFontPicker } from '@/components/domain/FestivalFontPicker';
import { ScoringProfileLibrary } from '@/components/domain/ScoringProfileLibrary';
import { DEFAULT_FESTIVAL_NAME_FONT } from '@/domain/festivalFonts';
import type {
  PublicSectionKey,
  PublicThemeSettings,
} from '@/types/fest';

export type FestivalSettingsTab = 'identity' | 'sections' | 'registration' | 'scoring';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: FestivalSettingsTab;
}

async function validateAndUploadBrandImage(
  file: File,
  prefix: string,
  token: string,
  headersFn: (extra: Record<string, string>) => Record<string, string>,
  label: string
): Promise<string> {
  const extensionByType: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
  };
  const extension = extensionByType[file.type];
  if (!extension || file.size === 0 || file.size >= 5 * 1024 * 1024) {
    throw new Error(`Upload a nonempty PNG, JPG or WebP image smaller than 5 MB for the ${label}.`);
  }
  const signature = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const isPng = signature.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => signature[i] === v);
  const isJpeg = signature.length >= 3 && signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
  const isWebp =
    signature.length >= 12 &&
    String.fromCharCode(...signature.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...signature.slice(8, 12)) === 'WEBP';
  if (
    !(
      (file.type === 'image/png' && isPng) ||
      (file.type === 'image/jpeg' && isJpeg) ||
      (file.type === 'image/webp' && isWebp)
    )
  ) {
    throw new Error('Selected file content does not match its image type.');
  }
  const formData = new FormData();
  formData.append('file', file);
  formData.append('kind', 'logo');
  formData.append('prefix', prefix);
  const uploadRes = await fetch('/api/admin/storage/upload', {
    method: 'POST',
    headers: headersFn({ Authorization: `Bearer ${token}` }),
    body: formData,
  });
  const uploadData = await uploadRes.json().catch(() => ({}));
  if (!uploadRes.ok || !uploadData.url) {
    throw new Error(uploadData.error || `Could not upload ${label}.`);
  }
  return String(uploadData.url);
}

async function probePublicImageUrl(url: string, label: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const probe = new Image();
    const timeout = window.setTimeout(
      () => reject(new Error(`${label} URL took too long to load. Use a direct public PNG/JPG/WebP image URL.`)),
      8000
    );
    probe.onload = () => {
      window.clearTimeout(timeout);
      resolve();
    };
    probe.onerror = () => {
      window.clearTimeout(timeout);
      reject(new Error(`${label} URL does not load as an image. Use a direct public image URL.`));
    };
    probe.src = url;
  });
}

export function FestivalSettingsModal({ isOpen, onClose, initialTab }: Props) {
  const { theme, themeSyncState, updateTheme, scopedHeaders } = useFest();
  const [activeTab, setActiveTab] = useState<FestivalSettingsTab>(initialTab || 'identity');

  useEffect(() => {
    if (isOpen && initialTab) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  const [form, setForm] = useState({
    festivalName: theme.festivalName,
    festivalNameFont: theme.festivalNameFont || DEFAULT_FESTIVAL_NAME_FONT,
    institutionName: theme.institutionName,
    location: theme.location || '',
    logoUrl: theme.logoUrl || '',
    siteTitle: theme.siteTitle || '',
    siteDescription: theme.siteDescription || '',
    faviconUrl: theme.faviconUrl || '',
    festivalStartDate: theme.festivalStartDate || '',
    festivalEndDate: theme.festivalEndDate || '',
    tagline: theme.tagline || '',
    heroBannerText: theme.heroBannerText || '',
  });

  const [publicSections, setPublicSections] = useState<Record<PublicSectionKey, boolean>>(() =>
    normalizePublicSections(theme)
  );

  const [saving, setSaving] = useState(false);
  const [togglingLock, setTogglingLock] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const isRegistrationLocked = Boolean(theme.registrationLocked);

  const handleToggleRegistrationLock = async () => {
    if (togglingLock || saving || themeSyncState !== 'ready') return;
    setTogglingLock(true);
    setError('');
    setSaved(false);
    try {
      await updateTheme({ registrationLocked: !isRegistrationLocked });
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update registration lock setting.');
    } finally {
      setTogglingLock(false);
    }
  };
  const [logoPreviewFailed, setLogoPreviewFailed] = useState(false);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState('');
  const [faviconPreviewFailed, setFaviconPreviewFailed] = useState(false);
  const [faviconFile, setFaviconFile] = useState<File | null>(null);
  const [localFaviconPreviewUrl, setLocalFaviconPreviewUrl] = useState('');
  const [switchToTextWordmark, setSwitchToTextWordmark] = useState(false);

  useEffect(() => {
    if (!logoFile) {
      setLocalPreviewUrl('');
      return;
    }
    const objectUrl = URL.createObjectURL(logoFile);
    setLocalPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [logoFile]);

  useEffect(() => {
    if (!faviconFile) {
      setLocalFaviconPreviewUrl('');
      return;
    }
    const objectUrl = URL.createObjectURL(faviconFile);
    setLocalFaviconPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [faviconFile]);

  useEffect(() => {
    setLogoPreviewFailed(false);
  }, [form.logoUrl]);

  useEffect(() => {
    setFaviconPreviewFailed(false);
  }, [form.faviconUrl]);

  useEffect(() => {
    if (!isOpen || themeSyncState === 'loading') return;
    setForm({
      festivalName: theme.festivalName,
      festivalNameFont: theme.festivalNameFont || DEFAULT_FESTIVAL_NAME_FONT,
      institutionName: theme.institutionName,
      location: theme.location || '',
      logoUrl: theme.logoUrl || '',
      siteTitle: theme.siteTitle || '',
      siteDescription: theme.siteDescription || '',
      faviconUrl: theme.faviconUrl || '',
      festivalStartDate: theme.festivalStartDate || '',
      festivalEndDate: theme.festivalEndDate || '',
      tagline: theme.tagline || '',
      heroBannerText: theme.heroBannerText || '',
    });
    setPublicSections(normalizePublicSections(theme));
    setLogoFile(null);
    setFaviconFile(null);
    setSwitchToTextWordmark(false);
    setError(themeSyncState === 'error' ? 'Live festival settings could not be loaded. Refresh before editing.' : '');
    setSaved(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, themeSyncState]);

  const change = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm(old => ({ ...old, [key]: value }));
    setError('');
    setSaved(false);
  };

  const toggleSection = (key: PublicSectionKey, checked: boolean) => {
    setPublicSections(prev => ({ ...prev, [key]: checked }));
    setSaved(false);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    try {
      const identityChanges = normalizeFestivalSettings({
        ...form,
        ...(logoFile ? { logoUrl: '' } : {}),
        ...(faviconFile ? { faviconUrl: '' } : {}),
      });

      const changes: Partial<PublicThemeSettings> = {
        ...identityChanges,
        tagline: form.tagline.trim(),
        heroBannerText: form.heroBannerText.trim(),
        publicSections,
        showHouseChampionshipLeaderboard: publicSections.championship,
        ...(switchToTextWordmark
          ? { brandWordmarkUrl: '', footerBrandWordmarkUrl: '' }
          : {}),
      };

      setSaving(true);
      setError('');
      setSaved(false);

      if (logoFile || faviconFile) {
        const token = await getSupabaseAccessToken();
        if (!token) throw new Error('Sign in as Festival Admin to upload festival branding.');
        if (logoFile) {
          changes.logoUrl = await validateAndUploadBrandImage(
            logoFile,
            'festival-logo',
            token,
            scopedHeaders,
            'festival logo'
          );
        }
        if (faviconFile) {
          changes.faviconUrl = await validateAndUploadBrandImage(
            faviconFile,
            'festival-favicon',
            token,
            scopedHeaders,
            'website icon'
          );
        }
      }

      if (changes.logoUrl && !logoFile) {
        await probePublicImageUrl(changes.logoUrl, 'Logo');
      }
      if (changes.faviconUrl && !faviconFile) {
        await probePublicImageUrl(changes.faviconUrl, 'Website icon');
      }

      await updateTheme(changes);
      setForm(current => ({
        ...current,
        logoUrl: changes.logoUrl || '',
        faviconUrl: changes.faviconUrl || '',
      }));
      setLogoFile(null);
      setFaviconFile(null);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save festival settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="Festival & Public Site Settings"
      description="Festival Admin · Identity, Location, Public Sections & Mark & Point Systems"
      maxWidth={activeTab === 'scoring' ? '4xl' : 'xl'}
      footer={
        <div className="w-full flex flex-col-reverse gap-2 min-[400px]:flex-row min-[400px]:flex-wrap min-[400px]:items-center min-[400px]:justify-end">
          <Button variant="outline" size="sm" className="w-full min-[400px]:w-auto" onClick={onClose} disabled={saving}>
            Close
          </Button>
          {activeTab !== 'scoring' && activeTab !== 'registration' && (
            <Button
              variant="primary"
              size="sm"
              type="submit"
              form="festival-settings-form"
              className="w-full min-[400px]:w-auto"
              isLoading={saving}
              disabled={saving || themeSyncState !== 'ready'}
            >
              Save Settings
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
          {(
            [
              ['identity', 'Identity & Dates'],
              ['sections', 'Public Sections'],
              ['registration', 'Registration Lock'],
              ['scoring', 'Mark & Point Systems'],
            ] as const
          ).map(([tabId, tabLabel]) => (
            <button
              key={tabId}
              type="button"
              onClick={() => {
                setActiveTab(tabId);
                setError('');
                setSaved(false);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                activeTab === tabId
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tabLabel}
            </button>
          ))}
        </div>

        {activeTab === 'scoring' ? (
          <ScoringProfileLibrary />
        ) : activeTab === 'registration' ? (
          <div className="space-y-4">
            {themeSyncState === 'loading' && (
              <p role="status" className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs text-blue-800">
                Loading the latest published festival settings…
              </p>
            )}
            {themeSyncState === 'error' && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
                Could not load the latest festival settings. Refresh the page before making changes.
              </p>
            )}
            {error && (
              <p role="alert" className="rounded-lg bg-red-50 text-red-700 p-3 text-xs font-semibold">
                {error}
              </p>
            )}
            {saved && (
              <p role="status" className="rounded-lg bg-emerald-50 text-emerald-700 p-3 text-xs font-semibold">
                {isRegistrationLocked
                  ? 'Registration lock enabled. Both Team Managers and Admins are now blocked from adding or modifying entries.'
                  : 'Registration unlocked. Both Team Managers and Admins can now manage competition registrations.'}
              </p>
            )}

            <div className={`rounded-xl border p-4 transition ${
              isRegistrationLocked
                ? 'border-red-200 bg-red-50/70'
                : 'border-[#E1E7EF] bg-[#F8FAFC]'
            }`}>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">Registration Lock</h3>
                    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      isRegistrationLocked
                        ? 'bg-red-100 text-red-700 border border-red-200'
                        : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                    }`}>
                      {isRegistrationLocked ? 'LOCKED' : 'OPEN'}
                    </span>
                  </div>
                  <p className="text-xs leading-5 text-slate-600">
                    When turned on, competition registration is closed across this festival. Neither Team Managers nor Admins can add, approve, modify, or cancel competition registrations until you turn this off.
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={isRegistrationLocked}
                  aria-label="Toggle Registration Lock"
                  disabled={togglingLock || themeSyncState !== 'ready'}
                  onClick={() => void handleToggleRegistrationLock()}
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:opacity-50 ${
                    isRegistrationLocked ? 'bg-red-600' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                      isRegistrationLocked ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>
        ) : (
        <form id="festival-settings-form" onSubmit={submit} className="space-y-5">
        {themeSyncState === 'loading' && (
          <p role="status" className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs text-blue-800">
            Loading the latest published festival settings…
          </p>
        )}
        {themeSyncState === 'error' && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
            Could not load the latest festival settings. Refresh the page before making changes.
          </p>
        )}

        {error && (
          <p role="alert" className="rounded-lg bg-red-50 text-red-700 p-3 text-xs font-semibold">
            {error}
          </p>
        )}
        {saved && (
          <p role="status" className="rounded-lg bg-emerald-50 text-emerald-700 p-3 text-xs font-semibold">
            Festival settings saved and published across portals.
          </p>
        )}

        {activeTab === 'identity' && (
          <div className="space-y-4">
            <Input
              label="Festival Name"
              value={form.festivalName}
              required
              maxLength={100}
              onChange={e => change('festivalName', e.target.value)}
              placeholder="Annual Arts & Cultural Fest"
            />
            <FestivalFontPicker
              value={form.festivalNameFont}
              previewName={form.festivalName}
              onChange={value => change('festivalNameFont', value)}
            />
            {theme.brandWordmarkUrl?.trim() && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
                <p className="font-semibold">
                  Public Header &amp; Footer are currently using the uploaded Festival Name PNG from Theme Builder.
                </p>
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={switchToTextWordmark}
                    onChange={e => {
                      setSwitchToTextWordmark(e.target.checked);
                      setSaved(false);
                    }}
                    className="accent-amber-600"
                  />
                  <span>Clear PNG and display this Festival Name &amp; Font in Header and Footer on Save</span>
                </label>
              </div>
            )}
            <Input
              label="Institution / Host Name"
              value={form.institutionName}
              required
              maxLength={150}
              onChange={e => change('institutionName', e.target.value)}
              placeholder="College / Organization Name"
            />
            <Input
              label="Location / Venue"
              value={form.location}
              maxLength={150}
              onChange={e => change('location', e.target.value)}
              placeholder="e.g. Vavoor, Malappuram, Kerala"
            />
            <Input
              label="Hero Tagline"
              value={form.tagline}
              maxLength={200}
              onChange={e => change('tagline', e.target.value)}
              placeholder="Official Arts & Literary Festival"
            />
            <div>
              <label htmlFor="hero-banner-text" className="block text-xs font-semibold uppercase tracking-wider mb-1.5 text-slate-700">
                Hero Description
              </label>
              <textarea
                id="hero-banner-text"
                rows={2}
                maxLength={300}
                value={form.heroBannerText}
                onChange={e => change('heroBannerText', e.target.value)}
                className="w-full rounded-lg border border-[#E1E7EF] px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                placeholder="Celebrating creativity, culture, and live standings."
              />
            </div>

            <div>
              <div className="mb-3">
                <label htmlFor="festival-logo-file" className="block text-xs font-semibold uppercase tracking-wider mb-1.5">
                  Upload Festival Logo (Recommended)
                </label>
                <input
                  id="festival-logo-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="block w-full text-sm border border-[#E1E7EF] rounded-lg p-2 bg-white"
                  onChange={event => {
                    const file = event.target.files?.[0] || null;
                    if (file && (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size >= 5 * 1024 * 1024)) {
                      setError('Upload a PNG, JPG or WebP image smaller than 5 MB.');
                      setLogoFile(null);
                      return;
                    }
                    setLogoFile(file);
                    setLogoPreviewFailed(false);
                    setError('');
                    setSaved(false);
                  }}
                />
              </div>
              <Input
                label="Festival Logo URL (Optional)"
                type="url"
                value={form.logoUrl}
                placeholder="https://example.com/festival-logo.png"
                onChange={e => change('logoUrl', e.target.value)}
              />
              <div className="mt-3 rounded-lg border border-[#E1E7EF] bg-[#F8FAFC] p-3">
                <div className="flex items-center gap-3">
                  {localPreviewUrl ? (
                    <img src={localPreviewUrl} alt="Selected festival logo" className="w-14 h-14 bg-white rounded-lg object-contain border border-[#E1E7EF]" />
                  ) : form.logoUrl.trim() && !logoPreviewFailed ? (
                    <img
                      key={form.logoUrl.trim()}
                      src={form.logoUrl.trim()}
                      alt="New festival logo preview"
                      onError={() => setLogoPreviewFailed(true)}
                      className="w-14 h-14 bg-white rounded-lg object-contain border border-[#E1E7EF]"
                    />
                  ) : (
                    <div
                      role="img"
                      aria-label="Festival logo initial fallback"
                      className="w-14 h-14 rounded-lg bg-[#2563EB] text-white flex items-center justify-center font-bold text-2xl"
                    >
                      {form.festivalName.trim().charAt(0).toUpperCase() || 'F'}
                    </div>
                  )}
                  <span className="text-xs text-[#526070]">
                    {logoFile ? 'Selected upload · Save Settings to publish' : form.logoUrl.trim() ? 'Preview of Logo URL' : 'No logo uploaded'}
                  </span>
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-[#526070]">
                Also used automatically as the website browser tab icon &amp; link share logo (PNG or JPG recommended for WhatsApp/social preview cards).
              </p>
            </div>

            <div className="rounded-xl border border-[#DCE4F7] bg-[#F8FAFF] p-4 space-y-3.5">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-900">
                  Website Link &amp; Browser Tab Preview
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Customize the title, description, and icon shown in browser tabs and when sharing your website link on WhatsApp, Telegram, or Google.
                </p>
              </div>
              <Input
                label="Website Link & Browser Tab Title (Optional)"
                value={form.siteTitle}
                maxLength={120}
                onChange={e => change('siteTitle', e.target.value)}
                placeholder={
                  [form.festivalName.trim() || 'Annual Arts Fest', form.institutionName.trim()]
                    .filter(Boolean)
                    .join(' | ')
                }
              />
              <div>
                <label htmlFor="site-link-description" className="block text-xs font-semibold uppercase tracking-wider mb-1.5 text-slate-700">
                  Website Link Description (Optional)
                </label>
                <textarea
                  id="site-link-description"
                  rows={2}
                  maxLength={300}
                  value={form.siteDescription}
                  onChange={e => change('siteDescription', e.target.value)}
                  className="w-full rounded-lg border border-[#E1E7EF] bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                  placeholder="Defaults to your Hero Tagline & Description if left blank."
                />
              </div>
              <div className="space-y-2 pt-1">
                <label htmlFor="festival-favicon-file" className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                  Custom Website / Tab Icon Override (Optional)
                </label>
                <input
                  id="festival-favicon-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="block w-full text-xs border border-[#E1E7EF] rounded-lg p-2 bg-white"
                  onChange={event => {
                    const file = event.target.files?.[0] || null;
                    if (file && (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size >= 5 * 1024 * 1024)) {
                      setError('Upload a PNG, JPG or WebP image smaller than 5 MB.');
                      setFaviconFile(null);
                      return;
                    }
                    setFaviconFile(file);
                    setFaviconPreviewFailed(false);
                    setError('');
                    setSaved(false);
                  }}
                />
                <Input
                  label="Website Icon (Favicon) URL (Optional)"
                  type="url"
                  value={form.faviconUrl}
                  placeholder="Leave blank to use your Festival Logo automatically"
                  onChange={e => change('faviconUrl', e.target.value)}
                />
                <div className="flex items-center gap-2.5 text-[11px] text-[#526070]">
                  {localFaviconPreviewUrl ? (
                    <img src={localFaviconPreviewUrl} alt="Selected website icon" className="w-8 h-8 rounded bg-white object-contain border border-[#E1E7EF]" />
                  ) : form.faviconUrl.trim() && !faviconPreviewFailed ? (
                    <img
                      key={form.faviconUrl.trim()}
                      src={form.faviconUrl.trim()}
                      alt="Website icon preview"
                      onError={() => setFaviconPreviewFailed(true)}
                      className="w-8 h-8 rounded bg-white object-contain border border-[#E1E7EF]"
                    />
                  ) : null}
                  <span>
                    {faviconFile
                      ? 'Custom website icon selected · Save Settings to publish'
                      : form.faviconUrl.trim()
                        ? 'Using custom website icon override'
                        : form.logoUrl.trim() || logoFile
                          ? 'Using Festival Logo automatically as website icon'
                          : 'Using default platform icon until a Festival Logo is set'}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-[#111111] mb-2">Festival Date Range</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="From (Start Date)"
                  type="date"
                  required
                  value={form.festivalStartDate}
                  onChange={e => change('festivalStartDate', e.target.value)}
                />
                <Input
                  label="To (End Date)"
                  type="date"
                  required
                  min={form.festivalStartDate || undefined}
                  value={form.festivalEndDate}
                  onChange={e => change('festivalEndDate', e.target.value)}
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'sections' && (
          <div className="space-y-2.5">
            <p className="text-xs text-slate-600">
              Show or hide individual sections on your public festival pages. Admin & points calculation are unaffected.
            </p>
            {PUBLIC_SECTION_KEYS.map(key => {
              const info = PUBLIC_SECTION_LABELS[key];
              return (
                <label
                  key={key}
                  className="flex items-start justify-between gap-4 rounded-xl border border-[#E1E7EF] bg-[#F8FAFC] p-3.5 cursor-pointer"
                >
                  <div>
                    <p className="text-sm font-semibold text-[#111827]">{info.title}</p>
                    <p className="text-xs text-[#526070] mt-0.5">{info.description}</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={publicSections[key]}
                    onChange={e => toggleSection(key, e.target.checked)}
                    className="h-5 w-5 accent-[#86152C] mt-0.5 shrink-0"
                  />
                </label>
              );
            })}
          </div>
        )}
        </form>
        )}
      </div>
    </Modal>
  );
}
