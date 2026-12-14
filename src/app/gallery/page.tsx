'use client';

import { useCallback, useEffect, useState } from 'react';
import { useFest } from '@/context/FestContext';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { PublicPageDisabledState } from '@/components/layout/PublicPageDisabledState';
import { isPublicPageVisible } from '@/domain/publicI18n';
import { GALLERY_ALBUMS, type PublicGalleryImage } from '@/domain/gallery';
import { ArrowDown, Check, ChevronLeft, ChevronRight, Download, Image as ImageIcon, Loader2, Share2, X } from 'lucide-react';

interface GalleryResponse {
  images: PublicGalleryImage[];
  total: number;
  nextOffset: number;
  hasMore: boolean;
}

export default function PublicGalleryPage() {
  const { scopedHeaders, theme } = useFest();
  const [selectedAlbum, setSelectedAlbum] = useState('ALL');
  const [images, setImages] = useState<PublicGalleryImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [error, setError] = useState('');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const fetchGallery = useCallback(async (offset: number, append: boolean) => {
    const params = new URLSearchParams({ offset: String(offset), limit: '12' });
    if (selectedAlbum !== 'ALL') params.set('albumId', selectedAlbum);
    const response = await fetch(`/api/gallery?${params.toString()}`, {
      cache: 'no-store',
      headers: scopedHeaders()
    });
    const payload = await response.json() as GalleryResponse & { error?: string };
    if (!response.ok) throw new Error(payload.error || 'Gallery photos could not be loaded.');
    setImages(current => append ? [...current, ...payload.images] : payload.images);
    setHasMore(payload.hasMore);
    setNextOffset(payload.nextOffset);
  }, [selectedAlbum, scopedHeaders]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setActiveIndex(null);
    const params = new URLSearchParams({ offset: '0', limit: '12' });
    if (selectedAlbum !== 'ALL') params.set('albumId', selectedAlbum);
    fetch(`/api/gallery?${params.toString()}`, {
      cache: 'no-store',
      headers: scopedHeaders()
    })
      .then(async response => {
        const payload = await response.json() as GalleryResponse & { error?: string };
        if (!response.ok) throw new Error(payload.error || 'Gallery photos could not be loaded.');
        if (!active) return;
        setImages(payload.images);
        setHasMore(payload.hasMore);
        setNextOffset(payload.nextOffset);
      })
      .catch(reason => {
        if (active) setError(reason instanceof Error ? reason.message : 'Gallery photos could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [selectedAlbum, scopedHeaders]);

  useEffect(() => {
    if (activeIndex === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActiveIndex(null);
      if (event.key === 'ArrowRight') setActiveIndex(current => current === null ? null : (current + 1) % images.length);
      if (event.key === 'ArrowLeft') setActiveIndex(current => current === null ? null : (current - 1 + images.length) % images.length);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeIndex, images.length]);

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setError('');
    try {
      await fetchGallery(nextOffset, true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'More photos could not be loaded.');
    } finally {
      setLoadingMore(false);
    }
  };

  const activeImage = activeIndex === null ? null : images[activeIndex];

  const handleSharePhoto = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  if (!isPublicPageVisible(theme, 'gallery')) {
    return (
      <PublicLayout>
        <PublicPageDisabledState
          title="Festival Photo Gallery Unavailable"
          description="The public photo gallery page is currently hidden by the festival administrator."
        />
      </PublicLayout>
    );
  }

  return (
    <PublicLayout>
      <div className="public-page-stack mx-auto w-full max-w-6xl space-y-8 py-4 sm:py-8">
        <header className="space-y-3 border-b border-[rgba(var(--fest-text-rgb,244,239,230),0.12)] pb-7">
          <span className="fest-kicker block">Gallery</span>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-[var(--fest-section-heading,var(--fest-text,#F4EFE6))]">
            In Pictures
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[var(--fest-text-muted,#BDB4A6)]">
            Moments, memories and highlights from {theme.festivalName?.trim() || 'the festival'}, straight from the festival floor.
          </p>
        </header>

        <section aria-label="Gallery photos" className="space-y-6">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedAlbum('ALL')}
              aria-pressed={selectedAlbum === 'ALL'}
              className={`rounded-full border px-3.5 py-1.5 sm:px-4 sm:py-2 text-xs font-bold transition-colors cursor-pointer ${
                selectedAlbum === 'ALL'
                  ? 'border-[var(--fest-accent,#E6B450)] bg-[var(--fest-accent,#E6B450)] text-[var(--fest-on-accent,#1E1B19)]'
                  : 'border-[var(--fest-container-border,rgba(255,255,255,0.15))] bg-[var(--fest-card,#272320)] text-[var(--fest-text-muted,#BDB4A6)] hover:border-[var(--fest-accent,#E6B450)] hover:text-[var(--fest-card-text,var(--fest-text,#F4EFE6))]'
              }`}
            >
              All Photos
            </button>
            {GALLERY_ALBUMS.map(album => (
              <button
                key={album.id}
                type="button"
                onClick={() => setSelectedAlbum(album.id)}
                aria-pressed={selectedAlbum === album.id}
                className={`rounded-full border px-3.5 py-1.5 sm:px-4 sm:py-2 text-xs font-bold transition-colors cursor-pointer ${
                  selectedAlbum === album.id
                    ? 'border-[var(--fest-accent,#E6B450)] bg-[var(--fest-accent,#E6B450)] text-[var(--fest-on-accent,#1E1B19)]'
                    : 'border-[var(--fest-container-border,rgba(255,255,255,0.15))] bg-[var(--fest-card,#272320)] text-[var(--fest-text-muted,#BDB4A6)] hover:border-[var(--fest-accent,#E6B450)] hover:text-[var(--fest-card-text,var(--fest-text,#F4EFE6))]'
                }`}
              >
                {album.name}
              </button>
            ))}
          </div>

          {error && (
            <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">{error}</div>
          )}

          {loading ? (
            <div className="flex min-h-56 items-center justify-center gap-3 text-sm text-[var(--fest-text-muted,#BDB4A6)]">
              <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--fest-accent, #E6B450)' }} /> Loading gallery…
            </div>
          ) : images.length === 0 ? (
            <div className="flex min-h-64 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--fest-container-border,rgba(255,255,255,0.15))] bg-[var(--fest-card,#272320)] px-6 text-center">
              <ImageIcon className="h-10 w-10 opacity-50" style={{ color: 'var(--fest-accent, #E6B450)' }} />
              <h2 className="mt-4 text-base font-bold text-[var(--fest-card-text,var(--fest-text,#F4EFE6))]">Photos are being added</h2>
              <p className="mt-2 max-w-md text-sm leading-6 text-[var(--fest-text-muted,#BDB4A6)]">
                Published festival photographs will appear here. Please check back soon.
              </p>
            </div>
          ) : (
            <div className="columns-2 gap-3 sm:columns-3">
              {images.map((image, index) => (
                <button
                  key={image.id}
                  type="button"
                  onClick={() => setActiveIndex(index)}
                  aria-label={`Open photo ${index + 1}`}
                  className="group relative mb-3 block w-full break-inside-avoid overflow-hidden rounded-sm border border-[var(--fest-container-border,rgba(255,255,255,0.15))] bg-[var(--fest-card,#272320)] text-left shadow-md hover:border-[var(--fest-accent,#E6B450)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fest-accent,#E6B450)] cursor-pointer"
                >
                  <img
                    src={image.imageUrl}
                    alt={image.altText || image.title}
                    loading="lazy"
                    decoding="async"
                    className="block h-auto max-h-[560px] w-full object-contain transition duration-500 group-hover:scale-[1.02]"
                  />
                </button>
              ))}
            </div>
          )}

          {!loading && hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={loadMore}
                disabled={loadingMore}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-[var(--fest-container-border,rgba(255,255,255,0.2))] bg-[var(--fest-card,#272320)] px-6 py-3 text-xs font-bold uppercase tracking-widest text-[var(--fest-card-text,var(--fest-text,#F4EFE6))] transition hover:border-[var(--fest-accent,#E6B450)] hover:text-[var(--fest-accent,#E6B450)] disabled:cursor-wait disabled:opacity-60 cursor-pointer"
              >
                {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowDown className="h-4 w-4" />}
                {loadingMore ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </section>
      </div>

      {activeImage && activeIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photo viewer"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#141210]/95 p-4 backdrop-blur-sm sm:p-8"
          onMouseDown={event => { if (event.target === event.currentTarget) setActiveIndex(null); }}
        >
          <button
            type="button"
            onClick={() => setActiveIndex(null)}
            aria-label="Close photo viewer"
            className="absolute right-4 top-4 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-black/40 text-white hover:bg-white/15 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
          {images.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => setActiveIndex((activeIndex - 1 + images.length) % images.length)}
                aria-label="Previous photo"
                className="absolute left-2 sm:left-6 top-1/2 z-10 inline-flex h-9 w-9 sm:h-11 sm:w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white hover:bg-white/15 cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5 sm:h-6 sm:w-6" />
              </button>
              <button
                type="button"
                onClick={() => setActiveIndex((activeIndex + 1) % images.length)}
                aria-label="Next photo"
                className="absolute right-2 sm:right-6 top-1/2 z-10 inline-flex h-9 w-9 sm:h-11 sm:w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white hover:bg-white/15 cursor-pointer"
              >
                <ChevronRight className="h-5 w-5 sm:h-6 sm:w-6" />
              </button>
            </>
          )}
          <div className="flex max-h-full w-full max-w-6xl flex-col items-center justify-center gap-4 px-10 sm:px-16">
            <img
              src={activeImage.imageUrl}
              alt={activeImage.altText || activeImage.title}
              className="max-h-[74vh] max-w-full object-contain rounded-sm"
              decoding="async"
            />
            <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
              {activeImage.title && (
                <span className="text-[#BDB4A6] font-medium">{activeImage.title}</span>
              )}
              <a
                href={activeImage.imageUrl}
                download
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-black/40 px-3 py-1.5 font-bold uppercase tracking-wider text-[#F4EFE6] hover:border-white/40"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </a>
              <button
                type="button"
                onClick={() => void handleSharePhoto(activeImage.imageUrl)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-black/40 px-3 py-1.5 font-bold uppercase tracking-wider text-[#F4EFE6] hover:border-white/40 cursor-pointer"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Share2 className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'Copied' : 'Share'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </PublicLayout>
  );
}
