import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { rowToCategoryRecord } from '@/lib/supabase/mappers';
import { AuthService } from '@/services/authService';
import { handleApiError } from '@/lib/apiErrorHelper';
import { type CategoryChestConfigLike } from '@/domain/chestNumbering';
import {
  isOpenCategoryPolicy,
  normalizeEligibleCategoryIds,
  resolveCategoryEligibilityPolicy,
} from '@/domain/eligibility';
import { rebalanceCategoriesInSupabase } from '@/lib/categoryChestSync';
import type { Category, CategoryParticipantEligibility } from '@/types/fest';

function extractToken(req: NextRequest, body?: unknown): string {
  const authorization = req.headers.get('authorization') || '';
  if (authorization.startsWith('Bearer ')) {
    return authorization.slice(7).trim();
  }
  if (body && typeof body === 'object' && 'adminIdToken' in body) {
    const adminIdToken = (body as { adminIdToken?: unknown }).adminIdToken;
    if (typeof adminIdToken === 'string') {
      return adminIdToken.trim();
    }
  }
  return '';
}

export async function GET(req: NextRequest) {
  try {
    const adminIdToken = extractToken(req);
    if (!adminIdToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing administrator authentication token.' },
        { status: 401 }
      );
    }

    await AuthService.assertAdmin(adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const { data, error } = await admin.from('categories').select('*');
    if (error) throw new Error(error.message);
    const categories = (data || []).map((row) => rowToCategoryRecord(row));
    return NextResponse.json({ success: true, categories }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    let body: Record<string, unknown> = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'Validation Error: Invalid JSON request body.' },
        { status: 400 }
      );
    }

    const adminIdToken = extractToken(req, body);
    if (!adminIdToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing administrator authentication token.' },
        { status: 401 }
      );
    }

    await AuthService.assertAdmin(adminIdToken);

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';

    if (!name) {
      return NextResponse.json(
        { error: 'Validation Error: Category title is required.' },
        { status: 400 }
      );
    }
    if (!code) {
      return NextResponse.json(
        { error: 'Validation Error: Category code is required.' },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const { data: catRows } = await admin.from('categories').select('*');
    const existingCats = (catRows || []).map(
      (row) => rowToCategoryRecord(row) as unknown as Omit<CategoryChestConfigLike, 'id'> & { id: string; code: string }
    );

    if (existingCats.some((c) => String(c.code || '').trim().toUpperCase() === code)) {
      return NextResponse.json(
        { error: `Validation Error: A category with code "${code}" already exists.` },
        { status: 400 }
      );
    }

    const rawEligibility = body.participantEligibility;
    let participantEligibility: CategoryParticipantEligibility = 'CATEGORY_ONLY';
    if (rawEligibility !== undefined) {
      if (
        rawEligibility !== 'CATEGORY_ONLY' &&
        rawEligibility !== 'OPEN_TO_ALL' &&
        rawEligibility !== 'OPEN_TO_SELECTED'
      ) {
        return NextResponse.json(
          { error: 'Validation Error: Participant eligibility must be CATEGORY_ONLY, OPEN_TO_ALL, or OPEN_TO_SELECTED.' },
          { status: 400 }
        );
      }
      participantEligibility = rawEligibility;
    }

    let eligibleCategoryIds: string[] = [];
    if (participantEligibility === 'OPEN_TO_SELECTED') {
      eligibleCategoryIds = normalizeEligibleCategoryIds(body.eligibleCategoryIds);
      if (eligibleCategoryIds.length === 0) {
        return NextResponse.json(
          { error: 'Validation Error: Select at least one target category for Open to Selected Categories.' },
          { status: 400 }
        );
      }
      const existingById = new Map(existingCats.map((c) => [c.id, c]));
      for (const targetId of eligibleCategoryIds) {
        const target = existingById.get(targetId);
        if (!target) {
          return NextResponse.json(
            { error: `Validation Error: Selected category "${targetId}" does not exist.` },
            { status: 400 }
          );
        }
        if (isOpenCategoryPolicy(resolveCategoryEligibilityPolicy(target as unknown as Category))) {
          return NextResponse.json(
            { error: `Validation Error: "${(target as { name?: string }).name || targetId}" is an open category and cannot be nested inside Open to Selected Categories.` },
            { status: 400 }
          );
        }
      }
    }

    const requestedMode = body.chestNumberMode === 'MANUAL' ? 'MANUAL' : 'AUTO';

    let chestNumberStart: number | undefined;
    let chestNumberMode: 'AUTO' | 'MANUAL' = requestedMode;

    if (isOpenCategoryPolicy(participantEligibility)) {
      chestNumberStart = undefined;
      chestNumberMode = 'AUTO';
    } else if (
      requestedMode === 'MANUAL' &&
      body.chestNumberStart !== undefined &&
      body.chestNumberStart !== null &&
      body.chestNumberStart !== ''
    ) {
      const parsedStart = Number(body.chestNumberStart);
      if (!Number.isInteger(parsedStart) || parsedStart < 1) {
        return NextResponse.json(
          { error: 'Validation Error: Chest number start must be a positive whole number (e.g. 1001, 2001).' },
          { status: 400 }
        );
      }
      if (existingCats.some((c) => Number(c.chestNumberStart) === parsedStart)) {
        return NextResponse.json(
          { error: `Validation Error: Chest number start ${parsedStart} is already used by another category.` },
          { status: 400 }
        );
      }
      chestNumberStart = parsedStart;
    }

    const id =
      typeof body.id === 'string' && body.id.trim()
        ? body.id.trim()
        : 'cat-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);

    const now = new Date().toISOString();
    const { error: insertErr } = await admin.from('categories').insert({
      id,
      name,
      code,
      age_range: typeof body.ageRange === 'string' ? body.ageRange.trim() : '',
      class_range: typeof body.classRange === 'string' ? body.classRange.trim() : '',
      eligibility: typeof body.eligibility === 'string' ? body.eligibility.trim() : '',
      status: body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      participant_eligibility: participantEligibility,
      eligible_category_ids: eligibleCategoryIds,
      chest_number_mode: chestNumberMode,
      chest_number_start: chestNumberStart ?? null,
      created_at: now,
      updated_at: now,
    });
    if (insertErr) throw new Error(insertErr.message);

    const categories = await rebalanceCategoriesInSupabase(admin);
    const createdCategory = categories.find((c) => c.id === id) || {
      id,
      name,
      code,
      ageRange: typeof body.ageRange === 'string' ? body.ageRange.trim() : '',
      classRange: typeof body.classRange === 'string' ? body.classRange.trim() : '',
      eligibility: typeof body.eligibility === 'string' ? body.eligibility.trim() : '',
      status: body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      participantEligibility,
      eligibleCategoryIds,
      chestNumberMode,
      ...(chestNumberStart !== undefined ? { chestNumberStart } : {}),
      createdAt: now,
      updatedAt: now,
    };

    return NextResponse.json(
      {
        success: true,
        category: createdCategory,
        categories,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
