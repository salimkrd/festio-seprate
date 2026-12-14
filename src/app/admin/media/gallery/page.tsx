'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AdminLayout } from '@/components/layout/AdminLayout';
import { useFest } from '@/context/FestContext';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getSupabaseAccessToken } from '@/lib/supabase/clientAuth';
import { GALLERY_ALBUMS, type GalleryImage, type GalleryStatus } from '@/domain/gallery';
import {
  COMPRESSION_PRESETS,
  compressImageFile,
  formatFileSize,
  MAX_COMPRESSIBLE_GALLERY_IMAGE_BYTES,
  MAX_RAW_GALLERY_IMAGE_BYTES,
  type GalleryCompressionPreset,
} from '@/lib/imageCompressor';
import { ArrowLeft, CheckCircle2, ImagePlus, Loader2, RefreshCw, Save, Sparkles, Trash2, UploadCloud } from 'lucide-react';

interface PendingImage {
  id: string;
  file: File;
  previewUrl: string;
  title: string;
  caption: string;
  altText: string;
  originalSize: number;
  compressedSize: number;
  wasCompressed: boolean;
  dimensionsLabel?: string;
}

const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];

export default function GalleryManagerPage() {
  const { scopedHeaders, portalUrls } = useFest();
  const [images, setImages] = useState<GalleryImage[]>([]);
  const [pending, setPending] = useState<PendingImage[]>([]);
  const pendingRef = useRef<PendingImage[]>([]);
  const [uploadAlbum, setUploadAlbum] = useState<string>(GALLERY_ALBUMS[0].id);
  const [compressionPreset, setCompressionPreset] = useState<GalleryCompressionPreset>('200kb');
  const [compressingProgress, setCompressingProgress] = useState('');
  const [filterAlbum, setFilterAlbum] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [savingId, setSavingId] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [publishingAll, setPublishingAll] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => { pendingRef.current = pending; }, [pending]);
  useEffect(() => () => pendingRef.current.forEach(item => URL.revokeObjectURL(item.previewUrl)), []);

  const getToken = async () => {
    const token = await getSupabaseAccessToken();
    if (!token) throw new Error('Administrator session not found. Please sign in again.');
    return token;
  };

  const loadImages = useCallback(async () => {
    const token = await getToken();
    const response = await fetch('/api/gallery?manage=1', {
      headers: scopedHeaders({ Authorization: `Bearer ${token}` }),
      cache: 'no-store',
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not load gallery photos.');
    setImages(payload.images || []);
  }, [scopedHeaders]);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setLoading(false);
      setError('Authentication service is not available.');
      return;
    }

    const syncImages = async () => {
      const token = await getSupabaseAccessToken();
      if (!token) {
        setLoading(false);
        setError('Please sign in as an administrator to manage gallery photos.');
        return;
      }
      void loadImages()
        .catch(reason => setError(reason instanceof Error ? reason.message : 'Could not load gallery photos.'))
        .finally(() => setLoading(false));
    };

    void syncImages();
    const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) {
        setLoading(false);
        setError('Please sign in as an administrator to manage gallery photos.');
        return;
      }
      void loadImages()
        .catch(reason => setError(reason instanceof Error ? reason.message : 'Could not load gallery photos.'))
        .finally(() => setLoading(false));
    });
    return () => {
      authSub.subscription.unsubscribe();
    };
  }, [loadImages]);

  const chooseFiles = async (files: FileList | null) => {
    if (!files?.length || compressingProgress || uploading) return;
    setError('');
    setNotice('');

    const availableSlots = Math.max(0, 20 - pendingRef.current.length);
    if (availableSlots === 0) {
      setError('You can queue up to 20 photos at a time. Upload or clear existing items first.');
      return;
    }

    const isAutoCompress = compressionPreset !== 'off';
    const maxInputBytes = isAutoCompress ? MAX_COMPRESSIBLE_GALLERY_IMAGE_BYTES : MAX_RAW_GALLERY_IMAGE_BYTES;
    const chosen = Array.from(files).slice(0, availableSlots);
    const errors: string[] = [];
    const candidates: File[] = [];

    for (const file of chosen) {
      if (!allowedTypes.includes(file.type.toLowerCase())) {
        errors.push(`${file.name}: use a JPG, PNG, or WebP image.`);
        continue;
      }
      if (file.size < 1) {
        errors.push(`${file.name}: selected file is empty.`);
        continue;
      }
      if (file.size > maxInputBytes) {
        errors.push(
          isAutoCompress
            ? `${file.name}: image must be 25 MB or smaller.`
            : `${file.name}: exceeds 4 MB raw limit. Turn on Auto-Compress for larger photos.`
        );
        continue;
      }
      candidates.push(file);
    }

    if (!candidates.length) {
      if (errors.length) setError(errors[0]);
      return;
    }

    try {
      let compressedCount = 0;
      for (let index = 0; index < candidates.length; index += 1) {
        const rawFile = candidates[index];
        const title = rawFile.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Festival photo';

        let finalFile = rawFile;
        let originalSize = rawFile.size;
        let compressedSize = rawFile.size;
        let wasCompressed = false;
        let dimensionsLabel: string | undefined;

        if (isAutoCompress) {
          const preset = COMPRESSION_PRESETS[compressionPreset];
          setCompressingProgress(`Optimizing ${index + 1} of ${candidates.length} (${preset.shortLabel}): ${title}`);
          try {
            const compressed = await compressImageFile(rawFile, {
              targetBytes: preset.targetBytes,
              maxDimensionPx: preset.maxDimensionPx,
            });
            if (compressed.file.size > MAX_RAW_GALLERY_IMAGE_BYTES) {
              errors.push(`${rawFile.name}: could not compress below 4 MB.`);
              continue;
            }
            finalFile = compressed.file;
            originalSize = compressed.originalSize;
            compressedSize = compressed.compressedSize;
            wasCompressed = compressed.wasCompressed;
            dimensionsLabel = `${compressed.width}×${compressed.height}`;
            if (wasCompressed) compressedCount += 1;
          } catch (reason) {
            errors.push(`${rawFile.name}: ${reason instanceof Error ? reason.message : 'Compression failed.'}`);
            continue;
          }
        }

        const item: PendingImage = {
          id: crypto.randomUUID(),
          file: finalFile,
          previewUrl: URL.createObjectURL(finalFile),
          title: title.slice(0, 100),
          caption: '',
          altText: title.slice(0, 300),
          originalSize,
          compressedSize,
          wasCompressed,
          dimensionsLabel,
        };

        setPending(current => {
          if (current.length >= 20) {
            URL.revokeObjectURL(item.previewUrl);
            return current;
          }
          return [...current, item];
        });
      }

      if (errors.length) {
        setError(errors[0]);
      } else if (compressedCount > 0 && compressionPreset !== 'off') {
        const shortTarget = COMPRESSION_PRESETS[compressionPreset].shortLabel;
        setNotice(`${compressedCount} photo${compressedCount === 1 ? '' : 's'} auto-compressed (${shortTarget}) and ready to upload.`);
      }
    } finally {
      setCompressingProgress('');
    }
  };

  const patchPending = (id: string, updates: Partial<Pick<PendingImage, 'title' | 'caption' | 'altText'>>) => {
    setPending(current => current.map(item => item.id === id ? { ...item, ...updates } : item));
  };

  const removePending = (id: string) => {
    setPending(current => {
      const item = current.find(entry => entry.id === id);
      if (item) URL.revokeObjectURL(item.previewUrl);
      return current.filter(entry => entry.id !== id);
    });
  };

  const uploadPhotos = async () => {
    if (!pending.length || uploading) return;
    setUploading(true);
    setError('');
    setNotice('');
    let uploaded = 0;
    const failed: PendingImage[] = [];
    try {
      const token = await getToken();
      const queue = [...pending];
      for (let index = 0; index < queue.length; index += 1) {
        const item = queue[index];
        setUploadProgress(`Uploading ${index + 1} of ${queue.length}: ${item.title}`);
        const form = new FormData();
        form.append('image', item.file);
        form.append('albumId', uploadAlbum);
        form.append('title', item.title);
        form.append('caption', item.caption);
        form.append('altText', item.altText || item.title);
        try {
          const response = await fetch('/api/gallery', {
            method: 'POST',
            headers: scopedHeaders({ Authorization: `Bearer ${token}` }),
            body: form,
          });
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.error || 'Upload failed.');
          uploaded += 1;
          URL.revokeObjectURL(item.previewUrl);
        } catch (reason) {
          failed.push(item);
          setError(`${item.title}: ${reason instanceof Error ? reason.message : 'Upload failed.'}`);
        }
      }
      setPending(failed);
      await loadImages();
      if (uploaded) setNotice(`${uploaded} photo${uploaded === 1 ? '' : 's'} uploaded as drafts. Publish them when they are ready.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Photo upload could not be completed.');
    } finally {
      setUploading(false);
      setUploadProgress('');
    }
  };

  const updateImage = async (image: GalleryImage) => {
    setSavingId(image.id);
    setError('');
    setNotice('');
    try {
      const token = await getToken();
      const response = await fetch('/api/gallery', {
        method: 'PATCH',
        headers: scopedHeaders({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          id: image.id,
          albumId: image.albumId,
          title: image.title,
          caption: image.caption,
          altText: image.altText,
          status: image.status,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not save the photo.');
      setImages(current => current.map(item => item.id === image.id ? payload.image : item));
      setNotice('Photo details saved.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save the photo.');
    } finally {
      setSavingId('');
    }
  };

  const publishAllDrafts = async () => {
    const draftCount = images.filter(image => image.status === 'DRAFT').length;
    if (!draftCount || publishingAll) return;
    if (!window.confirm(`Publish all ${draftCount} draft photos across every album? They will become visible on the public gallery.`)) return;

    setPublishingAll(true);
    setError('');
    setNotice('');
    try {
      const token = await getToken();
      const response = await fetch('/api/gallery', {
        method: 'PATCH',
        headers: scopedHeaders({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }),
        body: JSON.stringify({ action: 'PUBLISH_ALL_DRAFTS' }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not publish draft photos.');
      await loadImages();
      const count = Number(payload.publishedCount || 0);
      setNotice(`${count} draft photo${count === 1 ? '' : 's'} published successfully. They are now visible on the public gallery.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not publish draft photos.');
    } finally {
      setPublishingAll(false);
    }
  };

  const deleteImage = async (image: GalleryImage) => {
    if (!window.confirm(`Delete "${image.title}" permanently? This also removes the image file from storage.`)) return;
    setDeletingId(image.id);
    setError('');
    setNotice('');
    try {
      const token = await getToken();
      const response = await fetch(`/api/gallery?id=${encodeURIComponent(image.id)}`, {
        method: 'DELETE',
        headers: scopedHeaders({ Authorization: `Bearer ${token}` }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not delete the photo.');
      setImages(current => current.filter(item => item.id !== image.id));
      setNotice('Photo deleted.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete the photo.');
    } finally {
      setDeletingId('');
    }
  };

  const draftCount = images.filter(image => image.status === 'DRAFT').length;

  const visibleImages = images.filter(image =>
    (filterAlbum === 'ALL' || image.albumId === filterAlbum) &&
    (filterStatus === 'ALL' || image.status === filterStatus)
  );

  return (
    <AdminLayout>
      <div className="mx-auto w-full max-w-[1600px] space-y-6 pb-10">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Link href={`${portalUrls.adminDashboard}/media`} className="mb-3 inline-flex items-center gap-2 text-xs font-semibold text-slate-500 transition hover:text-blue-700">
              <ArrowLeft className="h-4 w-4" /> Back to Media Studio
            </Link>
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-blue-700">
              <ImagePlus className="h-4 w-4" /> Festival Media
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">Photo Gallery Manager</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              Upload festival photos, organise them into albums, and control which images appear on the public gallery.
            </p>
          </div>
          <button
            type="button"
            onClick={() => { setLoading(true); void loadImages().catch(reason => setError(reason instanceof Error ? reason.message : 'Refresh failed.')).finally(() => setLoading(false)); }}
            disabled={loading}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh photos
          </button>
        </header>

        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
        {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-950">Upload new photos</h2>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                {compressionPreset === 'off'
                  ? 'Select up to 20 JPG, PNG, or WebP images. Each image must be smaller than 4 MB.'
                  : `Select up to 20 JPG, PNG, or WebP photos (up to 25 MB each). Large images are auto-compressed ${COMPRESSION_PRESETS[compressionPreset].shortLabel} before upload.`}
              </p>
            </div>
            <span className="self-start rounded-full bg-blue-50 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-blue-700">Draft by default</span>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_280px]">
            <label className={`flex min-h-36 flex-col items-center justify-center rounded-xl border-2 border-dashed px-5 py-6 text-center transition ${
              compressingProgress || uploading
                ? 'cursor-wait border-blue-200 bg-blue-50/40 opacity-80'
                : 'cursor-pointer border-slate-200 bg-slate-50 hover:border-blue-300 hover:bg-blue-50/40'
            }`}>
              {compressingProgress ? (
                <>
                  <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
                  <span className="mt-2 text-sm font-semibold text-slate-800">{compressingProgress}</span>
                  <span className="mt-1 text-xs text-slate-500">Shrinking resolution and file size automatically…</span>
                </>
              ) : (
                <>
                  <UploadCloud className="h-7 w-7 text-blue-600" />
                  <span className="mt-2 text-sm font-semibold text-slate-800">Choose photos</span>
                  <span className="mt-1 text-xs text-slate-500">
                    {compressionPreset === 'off'
                      ? 'Up to 20 images (max 4 MB each)'
                      : `Up to 20 images (even 10–25 MB DSLR photos auto-shrink ${COMPRESSION_PRESETS[compressionPreset].shortLabel})`}
                  </span>
                </>
              )}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                disabled={Boolean(compressingProgress) || uploading}
                className="sr-only"
                onChange={event => { void chooseFiles(event.currentTarget.files); event.currentTarget.value = ''; }}
              />
            </label>

            <div className="space-y-3">
              <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
                Upload album
                <select
                  value={uploadAlbum}
                  onChange={event => setUploadAlbum(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                >
                  {GALLERY_ALBUMS.map(album => <option key={album.id} value={album.id}>{album.name}</option>)}
                </select>
              </label>

              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <Sparkles className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                    Auto-Compress
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    compressionPreset === 'off'
                      ? 'bg-slate-200 text-slate-600'
                      : 'bg-emerald-100 text-emerald-700'
                  }`}>
                    {compressionPreset === 'off' ? 'Off' : 'Active'}
                  </span>
                </div>
                <div role="group" aria-label="Image compression target" className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-white p-1">
                  {(
                    [
                      ['200kb', '< 200 KB'],
                      ['250kb', '< 250 KB'],
                      ['off', 'Off'],
                    ] as const
                  ).map(([presetKey, label]) => {
                    const active = compressionPreset === presetKey;
                    return (
                      <button
                        key={presetKey}
                        type="button"
                        aria-pressed={active}
                        disabled={Boolean(compressingProgress) || uploading}
                        onClick={() => setCompressionPreset(presetKey)}
                        className={`rounded-md px-2 py-1.5 text-[11px] font-bold transition cursor-pointer disabled:opacity-50 ${
                          active
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] leading-4 text-slate-500">
                  {compressionPreset === 'off'
                    ? 'Uploads original files unchanged (4 MB max per file).'
                    : `Automatically resizes and converts large photos to WebP under ${compressionPreset === '200kb' ? '200 KB' : '250 KB'}.`}
                </p>
              </div>
            </div>
          </div>

          {pending.length > 0 && (
            <div className="mt-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-bold text-slate-800">{pending.length} photo{pending.length === 1 ? '' : 's'} ready to upload</p>
                <button type="button" onClick={() => { pending.forEach(item => URL.revokeObjectURL(item.previewUrl)); setPending([]); }} disabled={uploading || Boolean(compressingProgress)} className="text-xs font-semibold text-rose-600 hover:text-rose-700 disabled:opacity-50">Clear selection</button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {pending.map(item => (
                  <article key={item.id} className="flex min-w-0 gap-3 rounded-xl border border-slate-200 p-3">
                    <img src={item.previewUrl} alt="" className="h-24 w-24 shrink-0 rounded-lg bg-slate-100 object-cover" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <input value={item.title} onChange={event => patchPending(item.id, { title: event.target.value })} aria-label="Photo title" maxLength={100} className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500" />
                      <input value={item.caption} onChange={event => patchPending(item.id, { caption: event.target.value })} aria-label="Photo caption" maxLength={300} placeholder="Caption (optional)" className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-blue-500" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                          item.wasCompressed
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}>
                          {item.wasCompressed
                            ? `${formatFileSize(item.originalSize)} → ${formatFileSize(item.compressedSize)}`
                            : formatFileSize(item.compressedSize)}
                          {item.dimensionsLabel ? ` · ${item.dimensionsLabel}` : ''}
                        </span>
                        <button type="button" onClick={() => removePending(item.id)} disabled={uploading || Boolean(compressingProgress)} className="text-[11px] font-semibold text-rose-600 hover:underline disabled:opacity-50">Remove</button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
              <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-slate-500">{compressingProgress || uploadProgress || 'Uploads are processed one at a time. Photos remain private until published.'}</p>
                <button type="button" onClick={uploadPhotos} disabled={uploading || Boolean(compressingProgress) || !pending.length} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60">
                  {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                  {uploading ? 'Uploading…' : 'Upload photos as drafts'}
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="space-y-4">
          <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end md:justify-between">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-950">Photo library <span className="ml-1 text-xs font-medium text-slate-400">({images.length})</span></h2>
              <p className="mt-1 text-xs text-slate-500">Edit individual photos or publish all draft photos across every album at once.</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
                <select value={filterAlbum} onChange={event => setFilterAlbum(event.target.value)} aria-label="Filter by album" className="min-h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700">
                  <option value="ALL">All albums</option>
                  {GALLERY_ALBUMS.map(album => <option key={album.id} value={album.id}>{album.name}</option>)}
                </select>
                <select value={filterStatus} onChange={event => setFilterStatus(event.target.value)} aria-label="Filter by status" className="min-h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700">
                  <option value="ALL">All statuses</option>
                  <option value="DRAFT">Draft</option>
                  <option value="PUBLISHED">Published</option>
                  <option value="ARCHIVED">Archived</option>
                </select>
              </div>
              <button
                type="button"
                onClick={publishAllDrafts}
                disabled={loading || publishingAll || draftCount === 0}
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-center text-xs font-bold leading-snug text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {publishingAll ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
                <span>{publishingAll ? 'Publishing…' : `Publish All Drafts (${draftCount})`}</span>
              </button>
            </div>
          </div>

          {loading ? (
            <div className="flex min-h-40 items-center justify-center gap-2 text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin" /> Loading photos…</div>
          ) : visibleImages.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
              <ImagePlus className="mx-auto h-9 w-9 text-slate-300" />
              <p className="mt-3 text-sm font-semibold text-slate-700">No photos match this filter</p>
              <p className="mt-1 text-xs text-slate-500">Upload festival photos above to start building the gallery.</p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {visibleImages.map(image => (
                <article key={image.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="relative aspect-[16/10] bg-slate-100">
                    <img src={image.imageUrl} alt={image.altText || image.title} className="h-full w-full object-cover" loading="lazy" />
                    <span className={`absolute left-3 top-3 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider shadow-sm ${image.status === 'PUBLISHED' ? 'bg-emerald-100 text-emerald-800' : image.status === 'ARCHIVED' ? 'bg-slate-200 text-slate-700' : 'bg-amber-100 text-amber-800'}`}>{image.status}</span>
                  </div>
                  <div className="space-y-3 p-4">
                    <label className="block space-y-1 text-[11px] font-semibold text-slate-500">
                      Title
                      <input value={image.title} onChange={event => setImages(current => current.map(item => item.id === image.id ? { ...item, title: event.target.value } : item))} maxLength={100} className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500" />
                    </label>
                    <label className="block space-y-1 text-[11px] font-semibold text-slate-500">
                      Caption
                      <textarea value={image.caption} onChange={event => setImages(current => current.map(item => item.id === image.id ? { ...item, caption: event.target.value } : item))} rows={2} maxLength={300} className="w-full resize-y rounded-lg border border-slate-200 px-3 py-2.5 text-xs text-slate-700 outline-none focus:border-blue-500" />
                    </label>
                    <label className="block space-y-1 text-[11px] font-semibold text-slate-500">
                      Album
                      <select value={image.albumId} onChange={event => setImages(current => current.map(item => item.id === image.id ? { ...item, albumId: event.target.value as GalleryImage['albumId'] } : item))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 outline-none focus:border-blue-500">
                        {GALLERY_ALBUMS.map(album => <option key={album.id} value={album.id}>{album.name}</option>)}
                      </select>
                    </label>
                    <label className="block space-y-1 text-[11px] font-semibold text-slate-500">
                      Visibility
                      <select value={image.status} onChange={event => setImages(current => current.map(item => item.id === image.id ? { ...item, status: event.target.value as GalleryStatus } : item))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 outline-none focus:border-blue-500">
                        <option value="DRAFT">Draft — private</option>
                        <option value="PUBLISHED">Published — public</option>
                        <option value="ARCHIVED">Archived — hidden</option>
                      </select>
                    </label>
                    <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <button type="button" onClick={() => updateImage(image)} disabled={savingId === image.id || deletingId === image.id} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60">
                        {savingId === image.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                        Save changes
                      </button>
                      <button type="button" onClick={() => deleteImage(image)} disabled={deletingId === image.id || savingId === image.id} aria-label={`Delete ${image.title}`} className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 disabled:opacity-60">
                        {deletingId === image.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs leading-5 text-blue-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <p><strong>Publishing rule:</strong> Every new upload starts as a private draft. Choose Published and save to show the photo on the public /gallery page. Archived and Draft photos remain hidden.</p>
        </div>
      </div>
    </AdminLayout>
  );
}
