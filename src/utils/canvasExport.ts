/**
 * Canvas Export Utility for Official Posters and Participant Digital IDs
 * Generates genuine high-resolution PNG downloads directly in the browser.
 */

import { CompetitionResult, Participant, PublicThemeSettings, PosterConfig } from '@/types/fest';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import { loadPosterFonts } from '@/domain/posterFonts';
import { getParticipantInitials } from '@/components/domain/ParticipantPhoto';
import { ID_CARD_DIMENSIONS, ID_CARD_QR_OPTIONS, type IdCardPalette } from '@/domain/idCardDesign';
import { extractIdCardData, buildIdCardSvg, type IdCardAssets } from '@/domain/idCardSvg';
import { paginateIdCardItems, type BulkIdCardLayoutConfig } from '@/domain/bulkIdCardPrint';

/**
 * Converts a Blob to a base64 Data URI safely across browser and test environments.
 */
export async function blobToDataUri(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('Failed to read image blob as data URI.'));
      };
      reader.onerror = () => reject(reader.error || new Error('FileReader error.'));
      reader.readAsDataURL(blob);
    });
  }
  const buffer = Buffer.from(await blob.arrayBuffer());
  return `data:${blob.type || 'image/jpeg'};base64,${buffer.toString('base64')}`;
}

/**
 * Generates and downloads a high-resolution Celebration Result Poster (PNG)
 */
export async function exportPosterAsPng(
  result: CompetitionResult,
  theme: PublicThemeSettings,
  config?: PosterConfig,
  templateName?: string
): Promise<void> {
  if (typeof window === 'undefined') throw new Error('Poster downloads require a browser.');
  const { validatePosterConfig, normalizePosterConfig, posterDimensions, posterSvgDataUrl } = await import('@/domain/poster');
  const checked = validatePosterConfig(normalizePosterConfig(config));
  const { width, height } = posterDimensions(checked.aspectRatio);
  await loadPosterFonts([
    ...(checked.elements ?? [])
      .filter(element => element.type === 'text' && element.field !== 'festivalName')
      .map(element => element.fontFamily),
    ...(checked.winnerContainer?.layers ?? [])
      .filter(layer => layer.type === 'text')
      .map(layer => layer.fontFamily),
  ]);
  await document.fonts.ready;
  const artwork = new Image();
  artwork.src = posterSvgDataUrl(result, theme, checked);
  await artwork.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Your browser could not prepare the poster.');
  context.drawImage(artwork, 0, 0, width, height);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('PNG generation failed.')), 'image/png'));
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const filenameParts = [`Poster_${(result.competitionCode || 'Result').replace(/[^a-zA-Z0-9_-]/g, '_')}`];
  if (templateName?.trim()) filenameParts.push(templateName.trim().replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, ''));
  link.download = filenameParts.join('_') + '.png';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function ensureIdCardFontsLoaded(festivalNameFont?: string): Promise<void> {
  if (typeof document !== 'undefined' && Boolean(document.head)) {
    try {
      await loadPosterFonts(['Sora', festivalNameFont].filter((f): f is string => Boolean(f)));
    } catch {
      /* Fallback system fonts if font loading fails */
    }
  }
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      /* Fallback system fonts if font loading fails */
    }
  }
}

async function renderSvgMarkupToCanvas(
  svgMarkup: string,
  scale: number,
  fillBackground = false
): Promise<HTMLCanvasElement> {
  const svgDataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  const artwork = new Image();
  artwork.src = svgDataUri;
  await artwork.decode();

  const width = Math.round(ID_CARD_DIMENSIONS.baseWidth * scale);
  const height = Math.round(ID_CARD_DIMENSIONS.baseHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser could not prepare canvas for ID card export.');
  if (fillBackground && typeof ctx.fillRect === 'function') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(artwork, 0, 0, width, height);
  return canvas;
}

/**
 * Generates and downloads a printable Participant Digital ID Card (PNG).
 * Rasterizes the exact canonical SVG artwork (buildIdCardSvg) to guarantee
 * 100% visual parity between on-screen preview, print, and downloaded PNG.
 */
export async function exportDigitalIdAsPng(
  participant: Participant,
  festivalName: string = 'Festival',
  options?: {
    token?: string;
    qrPayload?: string;
    photoBlob?: Blob;
    logoBlob?: Blob;
    festivalNameFont?: string;
    institutionName?: string;
    registeredCompetitionsCount?: number;
    theme?: Partial<PublicThemeSettings> | null;
    palette?: IdCardPalette;
  }
): Promise<void> {
  if (typeof window === 'undefined') return;

  // Do not silently substitute an initial when a genuine preview photo exists.
  const realPhotoUrl = participant.photoUrl?.trim();
  if (realPhotoUrl && !realPhotoUrl.includes('1534528741775-53994a69daeb') && !options?.photoBlob) {
    throw new Error('Participant photo must be loaded before the PNG can be exported.');
  }

  if (!options?.qrPayload || !options?.token) {
    throw new Error('Verified QR credentials are required before downloading a digital ID.');
  }

  // 1. Prepare genuine photo as base64 data URI to avoid canvas tainting
  let photoDataUri: string | undefined;
  if (options?.photoBlob) {
    try {
      photoDataUri = await blobToDataUri(options.photoBlob);
    } catch (photoErr) {
      console.error('[canvasExport] Photo blob conversion error:', photoErr);
      throw new Error('Participant photo could not be prepared for PNG export.');
    }
  }

  // 2. Generate signed QR badge as base64 data URI
  let qrDataUri: string;
  try {
    qrDataUri = await QRCode.toDataURL(options.qrPayload, {
      ...ID_CARD_QR_OPTIONS,
      color: { ...ID_CARD_QR_OPTIONS.color },
    });
  } catch (qrErr) {
    console.error('[canvasExport] QR rendering error:', qrErr);
    throw new Error('Unable to render the verified QR. No invalid badge was downloaded.');
  }

  // 3. Assemble data and render canonical SVG
  const cardData = extractIdCardData(participant, {
    festivalName,
    institutionName: options?.institutionName,
    festivalNameFont: options?.festivalNameFont,
    theme: options?.theme,
    palette: options?.palette,
    ...(options?.registeredCompetitionsCount !== undefined
      ? { registeredCompetitionsCount: options.registeredCompetitionsCount }
      : {})
  });

  const assets: IdCardAssets = {
    photoDataUri,
    qrDataUri,
    photoFallbackInitials: getParticipantInitials(participant.name)
  };

  const svgMarkup = buildIdCardSvg(cardData, assets);

  await ensureIdCardFontsLoaded(options?.festivalNameFont);
  const canvas = await renderSvgMarkupToCanvas(svgMarkup, ID_CARD_DIMENSIONS.exportScale);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(value => value
      ? resolve(value)
      : reject(new Error('Could not create the participant ID PNG.')), 'image/png');
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = `Digital_ID_${participant.bib}_${participant.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}.png`;
  link.href = url;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function exportBulkIdCardsPdf(
  items: ReadonlyArray<{
    participant: Participant;
    qrDataUrl: string;
    photoDataUri?: string;
    registeredCompetitionsCount: number;
  }>,
  options: {
    layout: BulkIdCardLayoutConfig;
    festivalName?: string;
    institutionName?: string;
    festivalNameFont?: string;
    theme?: Partial<PublicThemeSettings> | null;
    palette?: IdCardPalette;
    showCropMarks?: boolean;
    filename?: string;
    onProgress?: (completed: number, total: number) => void;
  }
): Promise<void> {
  if (typeof window === 'undefined') {
    throw new Error('Bulk PDF export requires a browser environment.');
  }
  if (items.length === 0) {
    throw new Error('No ID cards available to export.');
  }

  const { layout } = options;
  await ensureIdCardFontsLoaded(options.festivalNameFont || options.theme?.festivalNameFont);

  const doc = new jsPDF({
    orientation: layout.orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const totalGridW = layout.cols * layout.cardWidthMm + Math.max(0, layout.cols - 1) * layout.gapMm;
  const totalGridH = layout.rows * layout.cardHeightMm + Math.max(0, layout.rows - 1) * layout.gapMm;
  const startX = Math.max(layout.marginMm, (layout.pageWidthMm - totalGridW) / 2);
  const startY = Math.max(layout.marginMm, (layout.pageHeightMm - totalGridH) / 2);

  const pages = paginateIdCardItems(items, layout.id);
  let processed = 0;

  for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
    if (pageIdx > 0) doc.addPage('a4', layout.orientation);
    const pageItems = pages[pageIdx];

    for (let slotIdx = 0; slotIdx < pageItems.length; slotIdx++) {
      const item = pageItems[slotIdx];
      const col = slotIdx % layout.cols;
      const row = Math.floor(slotIdx / layout.cols);
      const x = startX + col * (layout.cardWidthMm + layout.gapMm);
      const y = startY + row * (layout.cardHeightMm + layout.gapMm);

      const cardData = extractIdCardData(item.participant, {
        festivalName: options.festivalName,
        institutionName: options.institutionName,
        festivalNameFont: options.festivalNameFont,
        registeredCompetitionsCount: item.registeredCompetitionsCount,
        theme: options.theme,
        palette: options.palette,
      });
      const svgMarkup = buildIdCardSvg(cardData, {
        photoDataUri: item.photoDataUri,
        qrDataUri: item.qrDataUrl,
        photoFallbackInitials: getParticipantInitials(item.participant.name),
      });

      const canvas = await renderSvgMarkupToCanvas(svgMarkup, 2.5, true);
      const imgData = canvas.toDataURL('image/jpeg', 0.94);
      doc.addImage(imgData, 'JPEG', x, y, layout.cardWidthMm, layout.cardHeightMm, undefined, 'FAST');

      if (options.showCropMarks !== false) {
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.2);
        const markLen = 2.2;
        // Subtle corner crop ticks outside card border
        doc.line(x - markLen, y, x - 0.4, y);
        doc.line(x, y - markLen, x, y - 0.4);
        doc.line(x + layout.cardWidthMm + 0.4, y, x + layout.cardWidthMm + markLen, y);
        doc.line(x + layout.cardWidthMm, y - markLen, x + layout.cardWidthMm, y - 0.4);
        doc.line(x - markLen, y + layout.cardHeightMm, x - 0.4, y + layout.cardHeightMm);
        doc.line(x, y + layout.cardHeightMm + 0.4, x, y + layout.cardHeightMm + markLen);
        doc.line(
          x + layout.cardWidthMm + 0.4,
          y + layout.cardHeightMm,
          x + layout.cardWidthMm + markLen,
          y + layout.cardHeightMm
        );
        doc.line(
          x + layout.cardWidthMm,
          y + layout.cardHeightMm + 0.4,
          x + layout.cardWidthMm,
          y + layout.cardHeightMm + markLen
        );
      }

      processed += 1;
      options.onProgress?.(processed, items.length);
    }
  }

  doc.save(options.filename || 'Participant_ID_Cards_A4.pdf');
}
