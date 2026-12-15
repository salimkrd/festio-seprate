import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Storage } from 'firebase-admin/storage';
import { getAdminStorage, resolveStorageBucketName } from '@/lib/firebase/storageFallback';
import {
  encodeS3KeyPath,
  getR2Config,
  isR2Configured,
  r2DeleteObject,
  r2GetObject,
  r2PutObject,
} from '@/lib/storage/r2Client';

export interface UploadedObjectResult {
  url: string;
  storagePath: string;
  provider: 'r2' | 'firebase' | 'local';
}

const LOCAL_DEV_STORAGE_DIR = path.resolve(process.cwd(), '.local-storage');

function isLocalDevStorageFallbackEnabled(): boolean {
  return process.env.NODE_ENV === 'development' && process.env.VERCEL !== '1';
}

function resolveLocalDevObjectPaths(cleanPath: string): { filePath: string; metaPath: string } {
  const filePath = path.resolve(LOCAL_DEV_STORAGE_DIR, cleanPath);
  const relative = path.relative(LOCAL_DEV_STORAGE_DIR, filePath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Invalid local storage path "${cleanPath}".`);
  }
  return {
    filePath,
    metaPath: `${filePath}.meta.json`,
  };
}

export function isValidStorageObjectPath(pathValue: string): boolean {
  if (!pathValue || pathValue.length > 512) return false;
  const clean = pathValue.replace(/^\/+/, '');
  if (!clean || clean.includes('..') || clean.includes('\\')) return false;
  return /^(?:branding|gallery|participants|festivals)\/[a-zA-Z0-9._/-]+$/.test(clean);
}

export class ObjectStorageService {
  private static resolveBucket(storage: Storage) {
    const explicitBucket =
      (typeof storage.app.options.storageBucket === 'string' && storage.app.options.storageBucket.trim()) ||
      resolveStorageBucketName(storage.app.options.projectId);
    return explicitBucket ? storage.bucket(explicitBucket) : storage.bucket();
  }

  static isAvailable(): boolean {
    if (isR2Configured()) return true;
    const storage = getAdminStorage();
    if (storage) {
      try {
        if (this.resolveBucket(storage).name) return true;
      } catch {
        // fall through to local dev check
      }
    }
    return isLocalDevStorageFallbackEnabled();
  }

  static async uploadObject(params: {
    storagePath: string;
    bytes: Buffer;
    contentType: string;
    cacheControl?: string;
    requestOrigin?: string | null;
  }): Promise<UploadedObjectResult> {
    const cleanPath = params.storagePath.replace(/^\/+/, '');
    if (!isValidStorageObjectPath(cleanPath)) {
      throw new Error(`Invalid storage path "${params.storagePath}".`);
    }

    const r2Config = getR2Config();
    if (r2Config) {
      await r2PutObject({
        key: cleanPath,
        body: params.bytes,
        contentType: params.contentType,
        cacheControl: params.cacheControl || 'public, max-age=31536000, immutable',
      });

      let url: string;
      if (r2Config.publicBaseUrl) {
        url = `${r2Config.publicBaseUrl}/${encodeS3KeyPath(cleanPath)}`;
      } else if (params.requestOrigin && params.requestOrigin.startsWith('https://')) {
        url = `${params.requestOrigin.replace(/\/+$/, '')}/api/storage/object?key=${encodeURIComponent(cleanPath)}`;
      } else {
        url = `/api/storage/object?key=${encodeURIComponent(cleanPath)}`;
      }

      return {
        url,
        storagePath: cleanPath,
        provider: 'r2',
      };
    }

    const storage = getAdminStorage();
    if (!storage) {
      if (isLocalDevStorageFallbackEnabled()) {
        const { filePath, metaPath } = resolveLocalDevObjectPaths(cleanPath);
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        await fs.writeFile(filePath, params.bytes);
        await fs.writeFile(
          metaPath,
          JSON.stringify({ contentType: params.contentType }),
          'utf8'
        );
        const encodedKey = encodeURIComponent(cleanPath);
        const url = params.requestOrigin
          ? `${params.requestOrigin.replace(/\/+$/, '')}/api/storage/object?key=${encodedKey}`
          : `/api/storage/object?key=${encodedKey}`;
        return {
          url,
          storagePath: cleanPath,
          provider: 'local',
        };
      }
      throw new Error('Object storage is currently unavailable.');
    }
    const bucket = this.resolveBucket(storage);
    if (!bucket.name) {
      throw new Error('Object storage bucket is not configured.');
    }

    const downloadToken = randomUUID();
    const object = bucket.file(cleanPath);
    await object.save(params.bytes, {
      resumable: false,
      metadata: {
        contentType: params.contentType,
        cacheControl: params.cacheControl || 'public, max-age=31536000, immutable',
        metadata: { firebaseStorageDownloadTokens: downloadToken },
      },
    });

    const isStorageEmulator = Boolean(process.env.FIREBASE_STORAGE_EMULATOR_HOST?.trim());
    const url = isStorageEmulator
      ? `/api/storage/object?key=${encodeURIComponent(cleanPath)}`
      : `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(cleanPath)}?alt=media&token=${downloadToken}`;
    return {
      url,
      storagePath: cleanPath,
      provider: 'firebase',
    };
  }

  static async readObject(
    storagePath: string
  ): Promise<{ bytes: Buffer; contentType: string } | null> {
    const cleanPath = storagePath.replace(/^\/+/, '');
    if (!isValidStorageObjectPath(cleanPath)) {
      throw new Error('Invalid storage path.');
    }

    if (isR2Configured()) {
      return r2GetObject(cleanPath);
    }

    const storage = getAdminStorage();
    if (!storage) {
      if (isLocalDevStorageFallbackEnabled()) {
        try {
          const { filePath, metaPath } = resolveLocalDevObjectPaths(cleanPath);
          const bytes = await fs.readFile(filePath);
          let contentType = 'application/octet-stream';
          try {
            const rawMeta = await fs.readFile(metaPath, 'utf8');
            const parsed = JSON.parse(rawMeta) as { contentType?: string };
            if (parsed.contentType) contentType = String(parsed.contentType);
          } catch {
            // fallback content-type
          }
          return { bytes, contentType };
        } catch {
          return null;
        }
      }
      return null;
    }
    let bucket;
    try {
      bucket = this.resolveBucket(storage);
    } catch {
      return null;
    }
    if (!bucket.name) return null;
    const file = bucket.file(cleanPath);
    const [exists] = await file.exists().catch(() => [false]);
    if (!exists) return null;
    const [bytes] = await file.download();
    const [meta] = await file.getMetadata().catch(() => [{ contentType: 'application/octet-stream' }]);
    return {
      bytes,
      contentType: String(meta?.contentType || 'application/octet-stream'),
    };
  }

  static async deleteObject(storagePath: string): Promise<void> {
    const cleanPath = storagePath.replace(/^\/+/, '');
    if (!isValidStorageObjectPath(cleanPath)) return;

    if (isR2Configured()) {
      await r2DeleteObject(cleanPath);
      return;
    }

    const storage = getAdminStorage();
    if (!storage) {
      if (isLocalDevStorageFallbackEnabled()) {
        try {
          const { filePath, metaPath } = resolveLocalDevObjectPaths(cleanPath);
          await fs.rm(filePath, { force: true });
          await fs.rm(metaPath, { force: true });
        } catch {
          // ignore local cleanup failures
        }
      }
      return;
    }
    try {
      await this.resolveBucket(storage).file(cleanPath).delete({ ignoreNotFound: true });
    } catch {
      // ignore cleanup failures
    }
  }
}
