'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { Download, PlusSquare, RefreshCw, Share, X } from 'lucide-react';
import { FestioLogo } from '@/components/brand/FestioLogo';
import {
  PWA_DISMISS_COOLDOWN_MS,
  SW_UPDATE_CHECK_INTERVAL_MS,
  getPwaDismissStorageKey,
  isIosSafariBrowser,
  isStandaloneDisplayMode,
  resolvePwaAppTarget,
  shouldRegisterServiceWorker,
  type PwaAppTarget,
} from '@/lib/pwa';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function wasRecentlyDismissed(target: PwaAppTarget | null): boolean {
  if (!target) return false;
  try {
    const raw = window.localStorage.getItem(getPwaDismissStorageKey(target));
    if (!raw) return false;
    const timestamp = Number(raw);
    if (!Number.isFinite(timestamp)) return false;
    return Date.now() - timestamp < PWA_DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

function recordDismissal(target: PwaAppTarget | null): void {
  if (!target) return;
  try {
    window.localStorage.setItem(getPwaDismissStorageKey(target), String(Date.now()));
  } catch {
    // Ignore storage failures in restricted/private browsing modes.
  }
}

const subscribeEmpty = () => () => {};

export function FestioPwaManager() {
  const pathname = usePathname() || '';
  const pwaTarget = resolvePwaAppTarget(pathname);
  const isClient = useSyncExternalStore(subscribeEmpty, () => true, () => false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installedInSession, setInstalledInSession] = useState(false);
  const [dismissedTargetInSession, setDismissedTargetInSession] = useState<PwaAppTarget | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const isRefreshingRef = useRef(false);
  const lastUpdateCheckRef = useRef(0);

  const isStandalone =
    installedInSession || !isClient || isStandaloneDisplayMode(window);
  const isIosSafari =
    isClient &&
    isIosSafariBrowser(
      navigator.userAgent,
      navigator.maxTouchPoints || 0,
      navigator.platform || ''
    );
  const installDismissed =
    (pwaTarget !== null && dismissedTargetInSession === pwaTarget) ||
    (isClient && wasRecentlyDismissed(pwaTarget));

  // 1. Register service worker safely and monitor deployments for updates.
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    if (
      !shouldRegisterServiceWorker(
        process.env.NODE_ENV,
        process.env.NEXT_PUBLIC_PWA_DEV
      )
    ) {
      return;
    }

    let cancelled = false;
    let activeRegistration: ServiceWorkerRegistration | undefined;

    const handleControllerChange = () => {
      if (!isRefreshingRef.current) return;
      window.location.reload();
    };

    const monitorInstallingWorker = (worker: ServiceWorker) => {
      worker.addEventListener('statechange', () => {
        if (
          worker.state === 'installed' &&
          navigator.serviceWorker.controller &&
          !cancelled
        ) {
          setWaitingWorker(worker);
          setUpdateDismissed(false);
        }
      });
    };

    const handleUpdateFound = () => {
      if (!activeRegistration?.installing) return;
      monitorInstallingWorker(activeRegistration.installing);
    };

    const checkForUpdates = () => {
      if (!activeRegistration) return;
      const now = Date.now();
      if (now - lastUpdateCheckRef.current < SW_UPDATE_CHECK_INTERVAL_MS) return;
      lastUpdateCheckRef.current = now;
      activeRegistration.update().catch(() => {
        // Ignore transient offline update check failures.
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdates();
      }
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => {
        if (cancelled) return;
        activeRegistration = registration;
        lastUpdateCheckRef.current = Date.now();

        if (registration.waiting && navigator.serviceWorker.controller) {
          setWaitingWorker(registration.waiting);
        }

        if (registration.installing) {
          monitorInstallingWorker(registration.installing);
        }

        registration.addEventListener('updatefound', handleUpdateFound);
      })
      .catch(() => {
        // Service worker registration should never disrupt normal app usage.
      });

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener(
        'controllerchange',
        handleControllerChange
      );
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (activeRegistration) {
        activeRegistration.removeEventListener('updatefound', handleUpdateFound);
      }
    };
  }, []);

  // 2. Listen for browser-native installability and completion events.
  useEffect(() => {
    if (typeof window === 'undefined' || isStandaloneDisplayMode(window)) return;

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setShowIosGuide(false);
      setInstalledInSession(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleNativeInstall = async () => {
    if (!deferredPrompt || installing) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
    } catch {
      // Ignore user cancellation or browser prompt errors.
    } finally {
      setInstalling(false);
    }
  };

  const handleDismissInstall = () => {
    recordDismissal(pwaTarget);
    setDismissedTargetInSession(pwaTarget);
    setShowIosGuide(false);
  };

  const handleApplyUpdate = () => {
    if (!waitingWorker) return;
    isRefreshingRef.current = true;
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  };

  const showUpdateToast = Boolean(waitingWorker) && !updateDismissed;
  const canPromptNative = Boolean(deferredPrompt);
  const canPromptIos = isIosSafari && !canPromptNative;
  const showInstallPill =
    !showUpdateToast &&
    !isStandalone &&
    !installDismissed &&
    pwaTarget !== null &&
    (canPromptNative || canPromptIos);
  const installLabel =
    pwaTarget === 'PARTICIPANT' ? 'Install Participant App' : 'Install Portal App';
  const iosGuideTitle =
    pwaTarget === 'PARTICIPANT'
      ? 'Install Participant App on iPhone & iPad'
      : 'Install Portal App on iPhone & iPad';

  return (
    <>
      {showUpdateToast ? (
        <aside
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-5 z-40 max-w-[calc(100vw-10rem)] sm:max-w-sm rounded-2xl border border-[#C7D2FE] bg-[#F8FAFF]/95 backdrop-blur-md px-3.5 py-2.5 shadow-[0_18px_40px_-14px_rgba(30,27,75,0.28)] flex items-center gap-2.5"
        >
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#E0E7FF] text-[#4F46E5]">
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-[#0F172A] leading-tight">
              Update available
            </p>
            <p className="text-[11px] text-[#475569] leading-tight mt-0.5 truncate">
              Refresh for the latest FESTIO build.
            </p>
          </div>
          <button
            type="button"
            onClick={handleApplyUpdate}
            className="inline-flex items-center justify-center h-8 px-3 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] text-xs font-semibold text-white transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setUpdateDismissed(true)}
            aria-label="Dismiss update notice"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#EEF2FF] hover:text-[#0F172A] transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </aside>
      ) : null}

      {showInstallPill ? (
        <aside
          aria-label={installLabel}
          className="fixed bottom-5 left-5 z-40 max-w-[calc(100vw-10rem)] sm:max-w-xs rounded-2xl border border-[#C7D2FE] bg-[#F8FAFF]/95 backdrop-blur-md px-3 py-2 shadow-[0_18px_40px_-14px_rgba(79,70,229,0.28)] flex items-center gap-2.5"
        >
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] border border-[#DCE4F7]">
            <FestioLogo variant="icon" size="sm" className="scale-[0.65]" />
          </span>
          <button
            type="button"
            disabled={installing}
            onClick={canPromptNative ? handleNativeInstall : () => setShowIosGuide(true)}
            className="inline-flex items-center gap-1.5 text-left text-xs font-semibold text-[#1E1B4B] hover:text-[#4F46E5] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] rounded-md px-0.5 py-1"
          >
            <Download className="h-3.5 w-3.5 text-[#4F46E5] shrink-0" aria-hidden="true" />
            <span>{installLabel}</span>
          </button>
          <button
            type="button"
            onClick={handleDismissInstall}
            aria-label="Dismiss install prompt"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#EEF2FF] hover:text-[#0F172A] transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </aside>
      ) : null}

      {showIosGuide ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="festio-ios-install-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0F172A]/45 backdrop-blur-xs p-4"
          onClick={() => setShowIosGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border border-[#C7D2FE] bg-[#F8FAFF] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF2FF] border border-[#DCE4F7]">
                  <FestioLogo variant="icon" size="sm" className="scale-[0.75]" />
                </span>
                <div>
                  <h2
                    id="festio-ios-install-title"
                    className="text-base font-bold text-[#0F172A]"
                  >
                    {iosGuideTitle}
                  </h2>
                  <p className="text-xs text-[#475569]">
                    Add to your Home Screen via Safari
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                aria-label="Close installation guide"
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[#64748B] hover:bg-[#EEF2FF] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <ol className="mt-5 space-y-3 text-sm text-[#334155]">
              <li className="flex items-start gap-3 rounded-2xl border border-[#DCE4F7] bg-white p-3">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EEF2FF] text-xs font-bold text-[#4F46E5]">
                  1
                </span>
                <span className="leading-snug">
                  Tap the{' '}
                  <strong className="inline-flex items-center gap-1 font-semibold text-[#0F172A]">
                    Share <Share className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                  </strong>{' '}
                  button in Safari&apos;s toolbar.
                </span>
              </li>
              <li className="flex items-start gap-3 rounded-2xl border border-[#DCE4F7] bg-white p-3">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EEF2FF] text-xs font-bold text-[#4F46E5]">
                  2
                </span>
                <span className="leading-snug">
                  Scroll down and choose{' '}
                  <strong className="inline-flex items-center gap-1 font-semibold text-[#0F172A]">
                    Add to Home Screen{' '}
                    <PlusSquare className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
                  </strong>
                  .
                </span>
              </li>
              <li className="flex items-start gap-3 rounded-2xl border border-[#DCE4F7] bg-white p-3">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EEF2FF] text-xs font-bold text-[#4F46E5]">
                  3
                </span>
                <span className="leading-snug">
                  Tap <strong className="font-semibold text-[#0F172A]">Add</strong> to launch
                  FESTIO as a standalone app.
                </span>
              </li>
            </ol>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={handleDismissInstall}
                className="h-9 px-3.5 rounded-xl border border-[#DCE4F7] bg-white text-xs font-semibold text-[#475569] hover:bg-[#EEF2FF] cursor-pointer"
              >
                Don&apos;t show again
              </button>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                className="h-9 px-4 rounded-xl bg-[#4F46E5] text-xs font-semibold text-white hover:bg-[#4338CA] cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
