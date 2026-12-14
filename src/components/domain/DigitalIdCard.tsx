'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Participant, PublicThemeSettings } from '@/types/fest';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Printer, Download, Palette, Check } from 'lucide-react';
import { exportDigitalIdAsPng } from '@/utils/canvasExport';
import QRCode from 'qrcode';
import { getSupabaseAccessToken } from '@/lib/supabase/clientAuth';
import { isStockPhotoPlaceholder } from '@/components/domain/ParticipantPhoto';
import { useSafeFest, defaultTheme } from '@/context/FestContext';
import { IdCardBadge } from '@/components/domain/IdCardBadge';
import { ID_CARD_COLOR_PRESETS, ID_CARD_QR_OPTIONS, resolveIdCardPalette } from '@/domain/idCardDesign';
import { isValidHexColor } from '@/domain/platformConfig';

interface DigitalIdCardProps {
  participant: Participant | null;
  isOpen: boolean;
  onClose: () => void;
  authMode?: 'firebase' | 'participant';
  allowColorCustomize?: boolean;
}

export const DigitalIdCard: React.FC<DigitalIdCardProps> = ({
  participant,
  isOpen,
  onClose,
  authMode = 'firebase',
  allowColorCustomize = false,
}) => {
  const fest = useSafeFest();
  const theme = fest?.theme || defaultTheme;
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [registeredCompetitionsCount, setRegisteredCompetitionsCount] = useState<number | null>(null);
  const [signedToken, setSignedToken] = useState<string>('');
  const [signedPayload, setSignedPayload] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [showColorPanel, setShowColorPanel] = useState<boolean>(false);
  const [draftColors, setDraftColors] = useState<{
    idCardPreset?: PublicThemeSettings['idCardPreset'];
    idCardHeaderColor?: string;
    idCardAccentColor?: string;
    idCardFooterColor?: string;
    idCardBgColor?: string;
  } | null>(null);
  const [savingColors, setSavingColors] = useState<boolean>(false);
  const [colorSavedBanner, setColorSavedBanner] = useState<boolean>(false);
  const participantId = participant?.id;

  const effectiveTheme = useMemo<PublicThemeSettings>(
    () => (draftColors ? { ...theme, ...draftColors } : theme),
    [theme, draftColors]
  );
  const effectivePalette = useMemo(
    () => resolveIdCardPalette(effectiveTheme),
    [effectiveTheme]
  );

  useEffect(() => {
    if (!isOpen) {
      setDraftColors(null);
      setShowColorPanel(false);
      setColorSavedBanner(false);
    }
  }, [isOpen]);

  // Manage print isolation lifecycle when print is requested
  useEffect(() => {
    if (!isOpen) {
      document.body.classList.remove('id-card-print-active');
      return;
    }

    const handleBeforePrint = () => {
      document.body.classList.add('id-card-print-active');
    };
    const handleAfterPrint = () => {
      document.body.classList.remove('id-card-print-active');
    };

    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);

    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
      document.body.classList.remove('id-card-print-active');
    };
  }, [isOpen]);

  useEffect(() => {
    if (!participantId || !isOpen) {
      setQrDataUrl('');
      setRegisteredCompetitionsCount(null);
      setSignedToken('');
      setSignedPayload('');
      setFetchError(null);
      setLoading(false);
      return;
    }

    let isMounted = true;
    setLoading(true);
    setRegisteredCompetitionsCount(null);
    setFetchError(null);

    const fetchQrBadge = async () => {
      try {
        const idToken = authMode === 'firebase' ? await getSupabaseAccessToken() : '';
        if (authMode === 'firebase' && !idToken) {
          throw new Error('Authentication required to retrieve participant accreditation badge.');
        }

        const res = await fetch(
          authMode === 'participant' ? '/api/participant/qr' : `/api/participants/${participantId}/qr`,
          {
            headers: fest?.scopedHeaders(authMode === 'firebase' ? { Authorization: `Bearer ${idToken}` } : {}),
            cache: 'no-store'
          }
        );

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || 'Failed to retrieve signed QR accreditation code.');
        }

        const data = await res.json() as {
          token?: string;
          payload?: string;
          compactPayload?: string;
          registeredCompetitionsCount?: number;
        };
        if (!isMounted) return;
        const registeredCount = data.registeredCompetitionsCount;
        if (typeof registeredCount !== 'number' || !Number.isInteger(registeredCount) || registeredCount < 0) {
          throw new Error('Could not verify this participant’s registered competition count. Please reopen the ID card.');
        }
        const preferredQrPayload = (data.compactPayload || data.payload || '').trim();
        if (typeof data.token !== 'string' || !preferredQrPayload) {
          throw new Error('Could not retrieve the participant’s verified QR credentials.');
        }

        setRegisteredCompetitionsCount(registeredCount);
        setSignedToken(data.token);
        setSignedPayload(preferredQrPayload);

        const url = await QRCode.toDataURL(preferredQrPayload, {
          ...ID_CARD_QR_OPTIONS,
          color: { ...ID_CARD_QR_OPTIONS.color },
        });

        if (isMounted) {
          setQrDataUrl(url);
          setLoading(false);
        }
      } catch (err: unknown) {
        if (isMounted) {
          console.error('[DigitalIdCard] QR generation error:', err);
          setFetchError(err instanceof Error ? err.message : 'Error generating QR badge');
          setLoading(false);
        }
      }
    };

    fetchQrBadge();

    return () => {
      isMounted = false;
      setQrDataUrl('');
      setRegisteredCompetitionsCount(null);
      setSignedToken('');
      setSignedPayload('');
      setFetchError(null);
    };
  }, [participantId, isOpen, authMode]);

  if (!participant) return null;

  const handlePrint = () => {
    document.body.classList.add('id-card-print-active');
    window.print();
  };

  const handleDownload = async () => {
    if (!participant || !signedToken || !signedPayload || registeredCompetitionsCount === null || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      let photoBlob: Blob | undefined;
      const photoUrl = participant.photoUrl?.trim();
      if (photoUrl && !isStockPhotoPlaceholder(photoUrl)) {
        const idToken = authMode === 'firebase'
          ? await getSupabaseAccessToken()
          : undefined;
        if (authMode === 'firebase' && !idToken) {
          throw new Error('Please sign in again to download this participant photo.');
        }
        // The authenticated endpoint reads the authoritative participant photo URL.
        // This avoids CORS/tainted canvases for Firebase Storage and external photos.
        const response = await fetch('/api/participant/photo/' + encodeURIComponent(participant.id), {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: fest?.scopedHeaders(idToken ? { Authorization: 'Bearer ' + idToken } : {})
        });
        if (!response.ok) {
          throw new Error('The participant photo could not be loaded for PNG export. Please check the photo URL and retry.');
        }
        photoBlob = await response.blob();
        if (!photoBlob.type.startsWith('image/')) {
          throw new Error('The participant photo response is not an image.');
        }
      }

      await exportDigitalIdAsPng(participant, effectiveTheme.festivalName, {
        token: signedToken,
        qrPayload: signedPayload,
        photoBlob,
        festivalNameFont: effectiveTheme.festivalNameFont,
        institutionName: effectiveTheme.institutionName,
        registeredCompetitionsCount,
        theme: effectiveTheme,
        palette: effectivePalette,
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Unable to export Digital ID Card.');
    } finally {
      setExporting(false);
    }
  };

  const handleSaveCardColors = async () => {
    if (!fest?.updateTheme || !draftColors || savingColors) return;
    setSavingColors(true);
    setExportError(null);
    setColorSavedBanner(false);
    try {
      await fest.updateTheme(draftColors);
      setDraftColors(null);
      setColorSavedBanner(true);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not save ID card colors.');
    } finally {
      setSavingColors(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Official Participant Digital ID"
      description="Printable festival accreditation badge with security verification code"
      maxWidth="md"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="md" className="w-full min-[400px]:w-auto" onClick={onClose}>
              Close
            </Button>
            {allowColorCustomize && (
              <Button
                variant="outline"
                size="md"
                className="w-full min-[400px]:w-auto"
                leftIcon={<Palette className="w-4 h-4" />}
                onClick={() => setShowColorPanel(v => !v)}
              >
                {showColorPanel ? 'Hide Colors' : 'Card Color'}
              </Button>
            )}
          </div>
          <div className="grid w-full grid-cols-1 gap-2 min-[400px]:grid-cols-2 sm:flex sm:w-auto sm:flex-wrap">
            <Button
              variant="secondary"
              size="md"
              className="w-full sm:w-auto"
              leftIcon={<Download className="w-4 h-4" />}
              onClick={handleDownload}
              isLoading={exporting}
              disabled={loading || exporting || !qrDataUrl || registeredCompetitionsCount === null || !!fetchError}
            >
              Download PNG
            </Button>
            <Button
              variant="primary"
              size="md"
              className="w-full sm:w-auto"
              leftIcon={<Printer className="w-4 h-4" />}
              onClick={handlePrint}
              disabled={loading || registeredCompetitionsCount === null || !!fetchError}
            >
              Print ID Badge
            </Button>
          </div>
        </div>
      }
    >
      {exportError && (
        <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 rounded-lg p-3 mb-3">
          {exportError}
        </p>
      )}

      {fetchError && (
        <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 rounded-lg p-3 mb-3">
          {fetchError}
        </p>
      )}

      {allowColorCustomize && showColorPanel && (
        <div className="mb-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-neutral-800 uppercase tracking-wider text-[10px]">
              ID Card Color Theme
            </span>
            {colorSavedBanner && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                <Check className="w-3.5 h-3.5" /> Saved to festival
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ID_CARD_COLOR_PRESETS.map(preset => {
              const active = (effectiveTheme.idCardPreset || 'crimson') === preset.id;
              const swatchHex =
                preset.id === 'match-theme'
                  ? theme.primaryColor || preset.headerColor
                  : preset.headerColor;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setColorSavedBanner(false);
                    setDraftColors({
                      idCardPreset: preset.id,
                      idCardHeaderColor: '',
                      idCardAccentColor: '',
                      idCardFooterColor: '',
                      idCardBgColor: '',
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer transition ${
                    active
                      ? 'border-neutral-900 bg-white text-neutral-900 shadow-sm'
                      : 'border-neutral-300 bg-white/70 text-neutral-700 hover:border-neutral-500'
                  }`}
                >
                  <span className="w-3 h-3 rounded-full border border-black/15" style={{ backgroundColor: swatchHex }} />
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-neutral-200">
            {(
              [
                ['idCardHeaderColor', 'Header', effectivePalette.headerStart],
                ['idCardAccentColor', 'Name / Accent', effectivePalette.nameHighlight],
                ['idCardFooterColor', 'Footer', effectivePalette.footerStrip],
                ['idCardBgColor', 'Card BG', effectivePalette.cardBg],
              ] as const
            ).map(([field, label, fallbackHex]) => {
              const rawVal = effectiveTheme[field];
              return (
                <label key={field} className="min-w-0 space-y-1">
                  <span className="block text-[10px] font-semibold text-neutral-600 truncate">{label}</span>
                  <input
                    type="color"
                    value={isValidHexColor(rawVal) ? rawVal : fallbackHex}
                    onChange={e => {
                      setColorSavedBanner(false);
                      setDraftColors(prev => ({
                        ...(prev || {
                          idCardHeaderColor: effectiveTheme.idCardHeaderColor || '',
                          idCardAccentColor: effectiveTheme.idCardAccentColor || '',
                          idCardFooterColor: effectiveTheme.idCardFooterColor || '',
                          idCardBgColor: effectiveTheme.idCardBgColor || '',
                        }),
                        idCardPreset: 'custom',
                        [field]: e.target.value,
                      }));
                    }}
                    className="h-7 w-full rounded border border-neutral-300 bg-white cursor-pointer"
                  />
                </label>
              );
            })}
          </div>
          {draftColors && (
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDraftColors(null)}
                className="rounded px-2.5 py-1 text-[11px] font-semibold text-neutral-600 hover:bg-neutral-200 cursor-pointer"
              >
                Reset
              </button>
              <button
                type="button"
                disabled={savingColors}
                onClick={handleSaveCardColors}
                className="rounded bg-neutral-900 hover:bg-neutral-800 disabled:opacity-50 px-3 py-1 text-[11px] font-bold text-white cursor-pointer"
              >
                {savingColors ? 'Saving...' : 'Save to Festival'}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="flex justify-center py-2">
        {/* Printable / downloadable ID card — shared by Admin, Team Manager and Participant portals */}
        <div
          id="printable-id-card"
          className="id-card-printable-container w-full max-w-[340px] rounded-2xl overflow-hidden shadow-xl border border-neutral-200 bg-white"
        >
          <IdCardBadge
            participant={participant}
            festivalName={effectiveTheme.festivalName}
            institutionName={effectiveTheme.institutionName}
            festivalNameFont={effectiveTheme.festivalNameFont}
            registeredCompetitionsCount={registeredCompetitionsCount}
            qrDataUrl={qrDataUrl}
            loadingQr={loading}
            fetchError={fetchError}
            theme={effectiveTheme}
            palette={effectivePalette}
          />
        </div>
      </div>
    </Modal>
  );
};
