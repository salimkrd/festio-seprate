import { randomUUID } from 'node:crypto';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getFestivalStoragePath } from '@/lib/festival/scope';
import { AuthService } from '@/services/authService';
import { ObjectStorageService } from '@/services/objectStorageService';
import {
  isGalleryAlbumId,
  isGalleryStatus,
  type GalleryAlbumId,
  type GalleryImage,
  type GalleryStatus,
} from '@/domain/gallery';
import type { Database } from '@/types/supabase';

type GalleryRow = Database['public']['Tables']['gallery_images']['Row'];

function database() {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('Gallery database is unavailable. Please try again later.');
  return admin;
}

function cleanText(value: unknown, label: string, maxLength: number, required = false): string {
  if (typeof value !== 'string') throw new Error(`Validation error: ${label} must be text.`);
  const text = value.trim();
  if (required && !text) throw new Error(`Validation error: ${label} is required.`);
  if (text.length > maxLength) throw new Error(`Validation error: ${label} must be ${maxLength} characters or fewer.`);
  return text;
}

function toGalleryImage(row: GalleryRow): GalleryImage | null {
  if (!isGalleryAlbumId(row.album_id) || !isGalleryStatus(row.status)) return null;
  return {
    id: row.id,
    albumId: row.album_id,
    title: row.title,
    caption: row.caption,
    altText: row.alt_text || row.title,
    imageUrl: row.image_url,
    storagePath: row.storage_path,
    status: row.status,
    mimeType: row.mime_type || 'image/jpeg',
    fileSize: row.file_size || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    uploadedBy: row.uploaded_by,
    ...(row.updated_by ? { updatedBy: row.updated_by } : {}),
  };
}

export class GalleryService {
  static async list(options: {
    includeUnpublished?: boolean;
    albumId?: GalleryAlbumId;
    offset?: number;
    limit?: number;
    scope?: unknown;
  } = {}): Promise<{ images: GalleryImage[]; total: number; nextOffset: number; hasMore: boolean }> {
    const db = database();
    let query = db
      .from('gallery_images')
      .select('*')
      .order('created_at', { ascending: false });

    if (!options.includeUnpublished) {
      query = query.eq('status', 'PUBLISHED');
    }
    if (options.albumId) {
      query = query.eq('album_id', options.albumId);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Gallery lookup failed: ${error.message}`);
    }

    const all = (data || [])
      .map(toGalleryImage)
      .filter((item): item is GalleryImage => Boolean(item));

    const offset = Math.max(0, options.offset || 0);
    const limit = Math.max(1, Math.min(1000, options.limit || 12));
    const images = all.slice(offset, offset + limit);
    const nextOffset = offset + images.length;

    return { images, total: all.length, nextOffset, hasMore: nextOffset < all.length };
  }

  static async createDraft(
    adminIdToken: string,
    input: {
      bytes: Buffer;
      mimeType: string;
      extension: 'jpg' | 'png' | 'webp';
      albumId: unknown;
      title: unknown;
      caption: unknown;
      altText: unknown;
      scope?: unknown;
      requestOrigin?: string | null;
    }
  ): Promise<GalleryImage> {
    const adminUser = await AuthService.assertAdmin(adminIdToken);
    if (!isGalleryAlbumId(input.albumId)) throw new Error('Validation error: Choose a valid gallery album.');

    const title = cleanText(input.title, 'Photo title', 100, true);
    const caption = cleanText(input.caption ?? '', 'Caption', 300);
    const altText = cleanText(input.altText || title, 'Alternative text', 300, true);
    if (!input.bytes.length) throw new Error('Validation error: The selected image is empty.');

    if (!ObjectStorageService.isAvailable()) {
      throw new Error('Gallery image storage is unavailable. Please try again later.');
    }

    const id = randomUUID();
    const storagePath = getFestivalStoragePath(`gallery/${input.albumId}/${id}.${input.extension}`);
    const uploaded = await ObjectStorageService.uploadObject({
      storagePath,
      bytes: input.bytes,
      contentType: input.mimeType,
      cacheControl: 'public, max-age=31536000, immutable',
      requestOrigin: input.requestOrigin,
    });
    const imageUrl = uploaded.url;
    const now = new Date().toISOString();

    const { data, error } = await database()
      .from('gallery_images')
      .insert({
        id,
        album_id: input.albumId,
        title,
        caption,
        alt_text: altText,
        image_url: imageUrl,
        storage_path: storagePath,
        status: 'DRAFT',
        mime_type: input.mimeType,
        file_size: input.bytes.length,
        created_at: now,
        updated_at: now,
        uploaded_by: adminUser.uid,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(`Unable to save gallery photo: ${error?.message || 'unknown error'}`);
    }

    return toGalleryImage(data)!;
  }

  static async updateMetadata(
    adminIdToken: string,
    id: string,
    input: { albumId?: unknown; title?: unknown; caption?: unknown; altText?: unknown; status?: unknown },
    _scope?: unknown
  ): Promise<GalleryImage> {
    const adminUser = await AuthService.assertAdmin(adminIdToken);
    if (!id || typeof id !== 'string') throw new Error('Validation error: Gallery photo ID is required.');

    const db = database();
    const { data: existing } = await db
      .from('gallery_images')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (!existing) throw new Error('Gallery photo not found.');

    const patch: Partial<Database['public']['Tables']['gallery_images']['Update']> = {
      updated_at: new Date().toISOString(),
      updated_by: adminUser.uid,
    };

    if (input.albumId !== undefined) {
      if (!isGalleryAlbumId(input.albumId)) throw new Error('Validation error: Choose a valid gallery album.');
      patch.album_id = input.albumId;
    }
    if (input.title !== undefined) patch.title = cleanText(input.title, 'Photo title', 100, true);
    if (input.caption !== undefined) patch.caption = cleanText(input.caption, 'Caption', 300);
    if (input.altText !== undefined) {
      const fallbackTitle = patch.title || existing.title;
      patch.alt_text = cleanText(input.altText || fallbackTitle, 'Alternative text', 300, true);
    }
    if (input.status !== undefined) {
      if (!isGalleryStatus(input.status)) throw new Error('Validation error: Invalid gallery status.');
      patch.status = input.status as GalleryStatus;
    }

    const { data: updated, error } = await db
      .from('gallery_images')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();

    if (error || !updated) {
      throw new Error(`Unable to update gallery photo: ${error?.message || 'unknown error'}`);
    }

    return toGalleryImage(updated)!;
  }

  static async remove(adminIdToken: string, id: string, _scope?: unknown): Promise<void> {
    await AuthService.assertAdmin(adminIdToken);
    if (!id || typeof id !== 'string') throw new Error('Validation error: Gallery photo ID is required.');

    const db = database();
    const { data: existing } = await db
      .from('gallery_images')
      .select('id, storage_path')
      .eq('id', id)
      .maybeSingle();
    if (!existing) throw new Error('Gallery photo not found.');

    if (existing.storage_path) {
      await ObjectStorageService.deleteObject(existing.storage_path).catch(() => {});
    }

    await db.from('gallery_images').delete().eq('id', id);
  }

  static async update(
    adminIdToken: string,
    id: unknown,
    input: { albumId?: unknown; title?: unknown; caption?: unknown; altText?: unknown; status?: unknown }
  ): Promise<GalleryImage> {
    return this.updateMetadata(adminIdToken, String(id || ''), input);
  }

  static async delete(adminIdToken: string, id: unknown, _scope?: unknown): Promise<void> {
    return this.remove(adminIdToken, String(id || ''));
  }

  static async publishAllDrafts(adminIdToken: string, _scope?: unknown): Promise<number> {
    const adminUser = await AuthService.assertAdmin(adminIdToken);
    const db = database();
    const { data, error } = await db
      .from('gallery_images')
      .update({
        status: 'PUBLISHED',
        updated_at: new Date().toISOString(),
        updated_by: adminUser.uid,
      })
      .eq('status', 'DRAFT')
      .select('id');

    if (error) {
      throw new Error(`Unable to publish draft photos: ${error.message}`);
    }
    return data?.length || 0;
  }
}
