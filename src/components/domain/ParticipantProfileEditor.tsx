'use client';

import React, { useState } from 'react';
import { useSafeFest } from '@/context/FestContext';
import { uploadParticipantPhoto } from '@/lib/participantPhotoUpload';
import { AlertCircle, CheckCircle2, LoaderCircle, Pencil, Save, X } from 'lucide-react';

type EditableProfile = {
  name: string;
  place: string;
  classGrade: string;
  email: string;
  phone: string;
  photoUrl: string;
  remarks: string;
};

type Props = {
  participantId: string;
  profile: Partial<EditableProfile>;
  onSaved: () => Promise<void>;
};

export function ParticipantProfileEditor({ participantId, profile, onSaved }: Props) {
  const fest = useSafeFest();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedMessage, setSavedMessage] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [form, setForm] = useState<EditableProfile>({
    name: profile.name || '',
    place: profile.place || '',
    classGrade: profile.classGrade || '',
    email: profile.email || '',
    phone: profile.phone || '',
    photoUrl: profile.photoUrl || '',
    remarks: profile.remarks || ''
  });

  const openEditor = () => {
    setForm({
      name: profile.name || '',
      place: profile.place || '',
      classGrade: profile.classGrade || '',
      email: profile.email || '',
      phone: profile.phone || '',
      photoUrl: profile.photoUrl || '',
      remarks: profile.remarks || ''
    });
    setError('');
    setSavedMessage('');
    setPhotoFile(null);
    setOpen(true);
  };

  const closeEditor = () => {
    if (!saving) setOpen(false);
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    setSavedMessage('');

    try {
      const response = await fetch('/api/participant/profile', {
        method: 'PATCH',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: fest?.scopedHeaders({
          'Content-Type': 'application/json',
          Accept: 'application/json'
        }) ?? {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(form)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not save your profile.');

      if (photoFile) {
        await uploadParticipantPhoto(participantId, photoFile, 'participant');
      }
      await onSaved();
      setOpen(false);
      setSavedMessage('Your profile has been updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass = 'participant-portal__input min-h-11 w-full rounded-xl px-3.5 py-2.5 text-sm outline-none transition placeholder:opacity-60 disabled:cursor-not-allowed disabled:opacity-60';
  const labelClass = 'participant-portal__muted mb-1.5 block text-xs font-semibold';

  return (
    <>
      <button
        type="button"
        onClick={openEditor}
        className="participant-portal__btn-outline inline-flex min-h-11 w-full items-center justify-center gap-2 px-4 py-3 text-center text-sm font-bold shadow-sm"
      >
        <Pencil className="h-4 w-4 shrink-0" />
        <span className="min-w-0 break-words leading-snug">Edit My Profile</span>
      </button>

      {savedMessage && (
        <p role="status" className="participant-portal__points mt-1 flex items-center gap-1.5 text-xs font-medium">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> <span className="min-w-0 break-words">{savedMessage}</span>
        </p>
      )}

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-black/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onMouseDown={event => {
            if (event.target === event.currentTarget) closeEditor();
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="participant-profile-title"
            onSubmit={save}
            className="participant-portal__modal flex max-h-[96dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl shadow-2xl sm:max-h-[92dvh] sm:rounded-2xl"
          >
            <header className="flex shrink-0 items-start justify-between gap-4 border-b border-current/15 px-4 py-4 sm:px-6 sm:py-5">
              <div className="min-w-0">
                <div className="participant-portal__accent-text mb-1 inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em]">
                  <Pencil className="h-3 w-3" /> Profile settings
                </div>
                <h2 id="participant-profile-title" className="text-lg font-extrabold tracking-tight sm:text-xl">
                  Edit My Profile
                </h2>
                <p className="participant-portal__muted mt-1 text-xs leading-5">
                  Update your personal details, including the Place shown on your ID card.
                </p>
              </div>
              <button
                type="button"
                onClick={closeEditor}
                disabled={saving}
                aria-label="Close profile editor"
                className="participant-portal__btn-outline flex h-10 w-10 shrink-0 items-center justify-center rounded-xl disabled:opacity-40"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6 sm:py-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className={labelClass}>Full Student Name <span className="text-red-500">*</span></span>
                  <input
                    required
                    maxLength={120}
                    autoComplete="name"
                    value={form.name}
                    onChange={event => setForm(current => ({ ...current, name: event.target.value }))}
                    className={inputClass}
                    placeholder="Enter your full name"
                  />
                </label>
                <label className="block">
                  <span className={labelClass}>Place</span>
                  <input
                    maxLength={100}
                    autoComplete="address-level2"
                    value={form.place}
                    onChange={event => setForm(current => ({ ...current, place: event.target.value }))}
                    className={inputClass}
                    placeholder="Enter your place / locality"
                  />
                </label>
                <label className="block">
                  <span className={labelClass}>Class / Grade</span>
                  <input
                    maxLength={40}
                    value={form.classGrade}
                    onChange={event => setForm(current => ({ ...current, classGrade: event.target.value }))}
                    className={inputClass}
                    placeholder="e.g. Grade 12"
                  />
                </label>
                <label className="block">
                  <span className={labelClass}>Email</span>
                  <input
                    type="email"
                    maxLength={254}
                    autoComplete="email"
                    value={form.email}
                    onChange={event => setForm(current => ({ ...current, email: event.target.value }))}
                    className={inputClass}
                    placeholder="name@example.com"
                  />
                </label>
                <label className="block">
                  <span className={labelClass}>Contact Phone</span>
                  <input
                    type="tel"
                    maxLength={25}
                    autoComplete="tel"
                    value={form.phone}
                    onChange={event => setForm(current => ({ ...current, phone: event.target.value }))}
                    className={inputClass}
                    placeholder="+91"
                  />
                </label>
              </div>

              <label className="block">
                <span className={labelClass}>Participant Photo URL</span>
                <input
                  type="url"
                  maxLength={2048}
                  autoComplete="url"
                  value={form.photoUrl}
                  onChange={event => setForm(current => ({ ...current, photoUrl: event.target.value }))}
                  className={inputClass}
                  placeholder="https://…"
                />
                <span className="participant-portal__muted mt-1.5 block text-[11px] leading-4">
                  Use a direct public image URL, or upload a photo below. Google Photos / Drive sharing links may require sign-in.
                </span>
              </label>
              <label className="block">
                <span className={labelClass}>Or upload a photo</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={event => {
                    const file = event.target.files?.[0] || null;
                    if (!file) {
                      setPhotoFile(null);
                      return;
                    }
                    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
                      setError('Choose a JPG, PNG, or WebP image.');
                      event.target.value = '';
                      return;
                    }
                    if (file.size > 4 * 1024 * 1024) {
                      setError('Photo must be smaller than 4 MB.');
                      event.target.value = '';
                      return;
                    }
                    setPhotoFile(file);
                    setError('');
                  }}
                  className={`${inputClass} min-w-0 max-w-full overflow-hidden file:mr-2.5 file:rounded-lg file:border-0 file:bg-current/10 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-inherit`}
                />
                <span className="participant-portal__muted mt-1.5 block text-[11px] leading-4">JPG, PNG, or WebP · Maximum 4 MB. Uploaded directly to festival storage.</span>
                {photoFile && <span className="participant-portal__points mt-1 block break-all text-xs font-semibold">Selected: {photoFile.name} (will replace the URL above)</span>}
              </label>

              <label className="block">
                <span className={labelClass}>Stage / Accommodation Remarks</span>
                <textarea
                  rows={4}
                  maxLength={1000}
                  value={form.remarks}
                  onChange={event => setForm(current => ({ ...current, remarks: event.target.value }))}
                  className="participant-portal__input w-full resize-y rounded-xl px-3.5 py-3 text-sm outline-none transition placeholder:opacity-60"
                  placeholder="Add any relevant stage or accommodation information"
                />
                <span className="participant-portal__muted mt-1 block text-right text-[10px] tabular-nums">{form.remarks.length}/1000</span>
              </label>

              <div className="participant-portal__chip flex items-start gap-2.5 px-3.5 py-3">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p className="text-[11px] leading-5">
                  Chest number, date of birth, team, category, ID status, registrations and results are protected and cannot be edited here.
                </p>
              </div>

              {error && (
                <p role="alert" className="participant-portal__badge-live flex items-start gap-2 rounded-xl px-3.5 py-3 text-xs leading-5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
                </p>
              )}
            </div>

            <footer className="participant-portal__modal-bar flex shrink-0 flex-col-reverse gap-2 border-t px-4 py-3.5 sm:flex-row sm:justify-end sm:px-6 sm:py-4">
              <button
                type="button"
                onClick={closeEditor}
                disabled={saving}
                className="participant-portal__btn-outline min-h-11 w-full px-4 py-2.5 text-sm font-semibold disabled:opacity-50 sm:w-auto"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="participant-portal__btn-primary inline-flex min-h-11 w-full items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold disabled:cursor-wait disabled:opacity-60 sm:w-auto"
              >
                {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {saving ? 'Saving…' : 'Save Changes'}
              </button>
            </footer>
          </form>
        </div>
      )}
    </>
  );
}
