'use client';

import React, { useMemo } from 'react';
import type { Participant, PublicThemeSettings } from '@/types/fest';
import type { IdCardPalette } from '@/domain/idCardDesign';
import { extractIdCardData, buildIdCardSvg, type IdCardAssets } from '@/domain/idCardSvg';
import { getParticipantInitials, isStockPhotoPlaceholder } from '@/components/domain/ParticipantPhoto';

export interface IdCardBadgeProps {
  participant: Participant;
  festivalName: string;
  institutionName?: string;
  festivalNameFont?: string;
  registeredCompetitionsCount?: number | null;
  qrDataUrl?: string;
  photoDataUri?: string;
  idSuffix?: string;
  loadingQr?: boolean;
  fetchError?: string | null;
  theme?: Partial<PublicThemeSettings> | null;
  palette?: IdCardPalette;
  className?: string;
}

/**
 * Shared 74mm x 105mm Participant ID Card Component.
 * Powered by the canonical SVG renderer (buildIdCardSvg) ensuring 100% visual parity across:
 * - Admin ID Card Preview
 * - Team Manager ID Card Preview
 * - Participant ID Card Preview
 * - Physical 74mm x 105mm Print
 */
export const IdCardBadge: React.FC<IdCardBadgeProps> = ({
  participant,
  festivalName,
  institutionName,
  festivalNameFont,
  registeredCompetitionsCount,
  qrDataUrl,
  photoDataUri,
  idSuffix,
  theme,
  palette,
  className = ''
}) => {
  const cardData = useMemo(() => {
    return extractIdCardData(participant, {
      festivalName,
      institutionName,
      festivalNameFont,
      theme,
      palette,
      ...(registeredCompetitionsCount !== undefined ? { registeredCompetitionsCount } : {})
    });
  }, [participant, festivalName, institutionName, festivalNameFont, theme, palette, registeredCompetitionsCount]);

  const assets: IdCardAssets = useMemo(() => {
    const rawPhoto = participant.photoUrl?.trim();
    const validPhoto = photoDataUri || (rawPhoto && !isStockPhotoPlaceholder(rawPhoto) ? rawPhoto : undefined);

    return {
      photoDataUri: validPhoto,
      qrDataUri: qrDataUrl,
      photoFallbackInitials: getParticipantInitials(participant.name),
      ...(idSuffix ? { idSuffix } : {})
    };
  }, [participant.photoUrl, participant.name, qrDataUrl, photoDataUri, idSuffix]);

  const svgMarkup = useMemo(() => {
    return buildIdCardSvg(cardData, assets);
  }, [cardData, assets]);

  return (
    <div
      data-testid="participant-id-card"
      data-status="VERIFIED"
      className={`id-card-element relative flex items-center justify-center bg-white text-[#111827] select-none overflow-hidden ${className}`}
      style={{
        aspectRatio: '74 / 105',
        width: '100%',
        fontFamily: 'var(--font-montserrat), system-ui, -apple-system, sans-serif'
      }}
      dangerouslySetInnerHTML={{ __html: svgMarkup }}
    />
  );
};
