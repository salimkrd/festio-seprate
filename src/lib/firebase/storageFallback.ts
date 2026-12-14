/**
 * Minimal Firebase Admin Storage Fallback Helper
 * Used exclusively by ObjectStorageService when Cloudflare R2 is not configured.
 */

import { initializeApp, getApps, cert, applicationDefault, App } from 'firebase-admin/app';
import { getStorage, Storage } from 'firebase-admin/storage';

let storageApp: App | null = null;

export function resolveStorageBucketName(projectId?: string): string | undefined {
  const configured =
    process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim();
  if (configured) return configured;
  const resolvedProject = projectId?.trim();
  return resolvedProject ? `${resolvedProject}.firebasestorage.app` : undefined;
}

function getStorageAdminApp(): App | null {
  if (storageApp) return storageApp;
  const existing = getApps().find(a => a.name === '[STORAGE_FALLBACK]') || getApps()[0] || null;
  if (existing) {
    storageApp = existing;
    return storageApp;
  }

  const projectId = (
    process.env.FIREBASE_ADMIN_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
  const isProduction = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';

  if (!isProduction && process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
    try {
      const emulatorProjectId = projectId || 'demo-festio-storage';
      storageApp = initializeApp(
        {
          projectId: emulatorProjectId,
          storageBucket: resolveStorageBucketName(emulatorProjectId),
        },
        '[STORAGE_FALLBACK]'
      );
      return storageApp;
    } catch {
      return null;
    }
  }

  if (process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON) {
    try {
      let rawSa = process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON.trim();
      if (
        (rawSa.startsWith('"') && rawSa.endsWith('"')) ||
        (rawSa.startsWith("'") && rawSa.endsWith("'"))
      ) {
        rawSa = rawSa.slice(1, -1);
      }
      if (!rawSa.startsWith('{') && /^[A-Za-z0-9+/=]+$/.test(rawSa)) {
        rawSa = Buffer.from(rawSa, 'base64').toString('utf-8');
      }
      const sa = JSON.parse(rawSa);
      const resolvedProjectId = sa.project_id || projectId;
      if (resolvedProjectId) {
        storageApp = initializeApp(
          {
            credential: cert(sa),
            projectId: resolvedProjectId,
            storageBucket: resolveStorageBucketName(resolvedProjectId),
          },
          '[STORAGE_FALLBACK]'
        );
        return storageApp;
      }
    } catch (err) {
      console.error('[Firebase Storage Fallback] Invalid FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON:', err);
    }
  }

  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL?.trim();
  let privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY;
  if (privateKey) {
    privateKey = privateKey.trim();
    if (
      (privateKey.startsWith('"') && privateKey.endsWith('"')) ||
      (privateKey.startsWith("'") && privateKey.endsWith("'"))
    ) {
      privateKey = privateKey.slice(1, -1);
    }
    privateKey = privateKey.replace(/\\n/g, '\n');
  }

  if (projectId && clientEmail && privateKey) {
    try {
      storageApp = initializeApp(
        {
          credential: cert({ projectId, clientEmail, privateKey }),
          storageBucket: resolveStorageBucketName(projectId),
        },
        '[STORAGE_FALLBACK]'
      );
      return storageApp;
    } catch (err) {
      console.error('[Firebase Storage Fallback] Failed to initialize service account:', err);
    }
  }

  if (process.env.GOOGLE_APPLICATION_CREDENTIALS && projectId) {
    try {
      storageApp = initializeApp(
        {
          credential: applicationDefault(),
          projectId,
          storageBucket: resolveStorageBucketName(projectId),
        },
        '[STORAGE_FALLBACK]'
      );
      return storageApp;
    } catch (err) {
      console.error('[Firebase Storage Fallback] Failed to initialize ADC:', err);
    }
  }

  return null;
}

export function getAdminStorage(): Storage | null {
  const app = getStorageAdminApp();
  return app ? getStorage(app) : null;
}
