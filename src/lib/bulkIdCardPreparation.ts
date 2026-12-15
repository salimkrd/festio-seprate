import QRCode from 'qrcode';
import { getSupabaseAccessToken } from '@/lib/supabase/clientAuth';
import { ID_CARD_QR_OPTIONS } from '@/domain/idCardDesign';
import { isStockPhotoPlaceholder } from '@/components/domain/ParticipantPhoto';
import { blobToDataUri } from '@/utils/canvasExport';
import type { Participant } from '@/types/fest';

export interface PreparedBulkIdCardItem {
  participant: Participant;
  qrDataUrl: string;
  qrPayload: string;
  photoDataUri?: string;
  registeredCompetitionsCount: number;
}

export interface PrepareBulkIdCardsResult {
  items: PreparedBulkIdCardItem[];
  skippedMissingBib: Array<{ id: string; name: string }>;
}

export async function prepareBulkIdCards(options: {
  participants: readonly Participant[];
  scopedHeaders: (headers?: Record<string, string>) => Record<string, string>;
  onProgress?: (phase: 'QR' | 'PHOTOS', completed: number, total: number) => void;
}): Promise<PrepareBulkIdCardsResult> {
  const { participants, scopedHeaders, onProgress } = options;
  if (participants.length === 0) {
    return { items: [], skippedMissingBib: [] };
  }

  const token = await getSupabaseAccessToken();
  if (!token) {
    throw new Error('Authentication required: Please sign in as an Administrator to export ID cards.');
  }

  onProgress?.('QR', 0, participants.length);

  const res = await fetch('/api/admin/participants/bulk-qr', {
    method: 'POST',
    headers: scopedHeaders({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    }),
    body: JSON.stringify({
      participantIds: participants.map((p) => p.id),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    credentials?: Record<
      string,
      {
        token: string;
        payload: string;
        compactPayload: string;
        registeredCompetitionsCount: number;
      }
    >;
    skippedMissingBib?: Array<{ id: string; name: string }>;
  };

  if (!res.ok || !data.credentials) {
    throw new Error(data.error || 'Failed to issue signed QR credentials for participants.');
  }

  const validParticipants = participants.filter((p) => Boolean(data.credentials?.[p.id]));
  const items: PreparedBulkIdCardItem[] = [];

  for (let idx = 0; idx < validParticipants.length; idx++) {
    const p = validParticipants[idx];
    const cred = data.credentials[p.id];
    const preferredPayload = (cred.compactPayload || cred.payload || '').trim();
    if (!preferredPayload) continue;
    const qrDataUrl = await QRCode.toDataURL(preferredPayload, {
      ...ID_CARD_QR_OPTIONS,
      color: { ...ID_CARD_QR_OPTIONS.color },
    });
    items.push({
      participant: p,
      qrDataUrl,
      qrPayload: preferredPayload,
      registeredCompetitionsCount: cred.registeredCompetitionsCount ?? 0,
    });
    onProgress?.('QR', idx + 1, validParticipants.length);
  }

  // Fetch participant photos in small concurrency batches with graceful initials fallback
  const photoCandidates = items.filter((item) => {
    const url = item.participant.photoUrl?.trim();
    return Boolean(url && !isStockPhotoPlaceholder(url));
  });

  if (photoCandidates.length > 0) {
    const BATCH_SIZE = 6;
    let completedPhotos = 0;
    onProgress?.('PHOTOS', 0, photoCandidates.length);

    for (let i = 0; i < photoCandidates.length; i += BATCH_SIZE) {
      const batch = photoCandidates.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (item) => {
          try {
            const photoRes = await fetch(
              `/api/participant/photo/${encodeURIComponent(item.participant.id)}`,
              {
                cache: 'no-store',
                credentials: 'same-origin',
                headers: scopedHeaders({ Authorization: `Bearer ${token}` }),
              }
            );
            if (!photoRes.ok) return;
            const blob = await photoRes.blob();
            if (!blob.type.startsWith('image/')) return;
            item.photoDataUri = await blobToDataUri(blob);
          } catch {
            // Gracefully fall back to participant initials inside SVG renderer
          } finally {
            completedPhotos += 1;
            onProgress?.('PHOTOS', completedPhotos, photoCandidates.length);
          }
        })
      );
    }
  }

  return {
    items,
    skippedMissingBib: Array.isArray(data.skippedMissingBib) ? data.skippedMissingBib : [],
  };
}
