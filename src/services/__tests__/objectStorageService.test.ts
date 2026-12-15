import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveStorageBucketName, getAdminStorage } from '@/lib/firebase/storageFallback';
import { ObjectStorageService } from '@/services/objectStorageService';
import * as r2Client from '@/lib/storage/r2Client';

vi.mock('@/lib/firebase/storageFallback', async () => {
  const actual = await vi.importActual<typeof import('@/lib/firebase/storageFallback')>(
    '@/lib/firebase/storageFallback'
  );
  return {
    ...actual,
    getAdminStorage: vi.fn(),
  };
});

const TINY_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89,
]);

describe('ObjectStorageService & Firebase Admin Storage fallback', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(r2Client, 'isR2Configured').mockReturnValue(false);
  });

  it('resolves default and explicit storageBucket names cleanly', () => {
    const prev = process.env.FIREBASE_STORAGE_BUCKET;
    const prevPublic = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
    delete process.env.FIREBASE_STORAGE_BUCKET;
    delete process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;

    expect(resolveStorageBucketName('demo-festio')).toBe('demo-festio.firebasestorage.app');

    process.env.FIREBASE_STORAGE_BUCKET = 'custom-bucket.firebasestorage.app';
    expect(resolveStorageBucketName('demo-festio')).toBe('custom-bucket.firebasestorage.app');

    if (prev !== undefined) process.env.FIREBASE_STORAGE_BUCKET = prev;
    else delete process.env.FIREBASE_STORAGE_BUCKET;
    if (prevPublic !== undefined) process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = prevPublic;
    else delete process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  });

  it('falls back to Firebase Admin Storage when R2 is not configured and round-trips objects', async () => {
    const saveMock = vi.fn().mockResolvedValue(undefined);
    const downloadMock = vi.fn().mockResolvedValue([TINY_PNG]);
    const getMetadataMock = vi.fn().mockResolvedValue([{ contentType: 'image/png' }]);
    const deleteMock = vi.fn().mockResolvedValue(undefined);

    const mockBucket = {
      name: 'fallback-bucket.firebasestorage.app',
      file: vi.fn().mockReturnValue({
        save: saveMock,
        download: downloadMock,
        getMetadata: getMetadataMock,
        delete: deleteMock,
        exists: vi.fn().mockResolvedValue([true]),
      }),
    };

    vi.mocked(getAdminStorage).mockReturnValue({
      app: { options: { storageBucket: 'fallback-bucket.firebasestorage.app' } },
      bucket: vi.fn().mockReturnValue(mockBucket),
    } as unknown as ReturnType<typeof getAdminStorage>);

    expect(ObjectStorageService.isAvailable()).toBe(true);

    const storagePath = `branding/test-upload-${Date.now()}.png`;
    const uploaded = await ObjectStorageService.uploadObject({
      storagePath,
      bytes: TINY_PNG,
      contentType: 'image/png',
      requestOrigin: 'http://localhost:3000',
    });

    expect(uploaded.provider).toBe('firebase');
    expect(uploaded.storagePath).toBe(storagePath);
    expect(uploaded.url).toBe(`/api/storage/object?key=${encodeURIComponent(storagePath)}`);

    const loaded = await ObjectStorageService.readObject(storagePath);
    expect(loaded).not.toBeNull();
    expect(loaded?.bytes.equals(TINY_PNG)).toBe(true);

    await ObjectStorageService.deleteObject(storagePath);
    expect(deleteMock).toHaveBeenCalled();
  });

  it('uses local dev disk fallback in development when neither R2 nor Firebase is configured, and disables it in production', async () => {
    vi.mocked(getAdminStorage).mockReturnValue(null);
    const prevNodeEnv = process.env.NODE_ENV;
    const prevVercel = process.env.VERCEL;

    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      expect(ObjectStorageService.isAvailable()).toBe(false);

      (process.env as Record<string, string | undefined>).NODE_ENV = 'development';
      delete process.env.VERCEL;
      expect(ObjectStorageService.isAvailable()).toBe(true);

      const storagePath = `branding/local-dev-test-${Date.now()}.png`;
      const uploaded = await ObjectStorageService.uploadObject({
        storagePath,
        bytes: TINY_PNG,
        contentType: 'image/png',
        requestOrigin: 'http://localhost:3000',
      });
      expect(uploaded.provider).toBe('local');
      expect(uploaded.url).toBe(`http://localhost:3000/api/storage/object?key=${encodeURIComponent(storagePath)}`);

      const loaded = await ObjectStorageService.readObject(storagePath);
      expect(loaded).not.toBeNull();
      expect(loaded?.contentType).toBe('image/png');
      expect(loaded?.bytes.equals(TINY_PNG)).toBe(true);

      await ObjectStorageService.deleteObject(storagePath);
      const afterDelete = await ObjectStorageService.readObject(storagePath);
      expect(afterDelete).toBeNull();
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
      else delete process.env.VERCEL;
    }
  });
});
