import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import {
  rowToCategoryRecord,
  rowToCompetitionRecord,
  rowToParticipantRecord,
  rowToRegistrationRecord,
} from '@/lib/supabase/mappers';
import { AuthService } from '@/services/authService';
import { handleApiError } from '@/lib/apiErrorHelper';
import {
  isOpenCategoryPolicy,
  isParticipantEligibleForCategory,
  normalizeEligibleCategoryIds,
  resolveCategoryEligibilityPolicy,
} from '@/domain/eligibility';
import { rebalanceCategoriesInSupabase } from '@/lib/categoryChestSync';
import { Category, CategoryParticipantEligibility, Competition, Participant, Registration } from '@/types/fest';
import type { Database } from '@/types/supabase';

class CategoryConflictError extends Error {
  conflicts: string[];
  constructor(message: string, conflicts: string[]) {
    super(message);
    this.name = 'CategoryConflictError';
    this.conflicts = conflicts;
  }
}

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

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const adminIdToken = extractToken(req);
    if (!adminIdToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing administrator authentication token.' },
        { status: 401 }
      );
    }

    await AuthService.assertAdmin(adminIdToken);
    const { id } = await params;
    if (!id || typeof id !== 'string') {
      return NextResponse.json({ error: 'Validation Error: Invalid category ID.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const { data: catRow } = await admin.from('categories').select('*').eq('id', id).maybeSingle();
    if (!catRow) {
      return NextResponse.json({ error: `Category with ID "${id}" was not found.` }, { status: 404 });
    }

    return NextResponse.json({ success: true, category: rowToCategoryRecord(catRow) }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    let body: Record<string, unknown> = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Validation Error: Invalid JSON request body.' }, { status: 400 });
    }

    const adminIdToken = extractToken(req, body);
    if (!adminIdToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing administrator authentication token.' },
        { status: 401 }
      );
    }

    await AuthService.assertAdmin(adminIdToken);
    const { id } = await params;
    if (!id || typeof id !== 'string') {
      return NextResponse.json({ error: 'Validation Error: Invalid category ID.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const { data: existingRow } = await admin.from('categories').select('*').eq('id', id).maybeSingle();
    if (!existingRow) {
      return NextResponse.json({ error: `Category with ID "${id}" was not found.` }, { status: 404 });
    }

    const existingCategory = rowToCategoryRecord(existingRow) as unknown as Category;
    const now = new Date().toISOString();
    const updatePatch: Database['public']['Tables']['categories']['Update'] = { updated_at: now };

    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || !body.name.trim()) {
        throw new Error('Validation Error: Category title cannot be empty.');
      }
      updatePatch.name = body.name.trim();
    }

    if (body.code !== undefined) {
      if (typeof body.code !== 'string' || !body.code.trim()) {
        throw new Error('Validation Error: Category code cannot be empty.');
      }
      const newCode = body.code.trim().toUpperCase();
      if (newCode !== existingRow.code) {
        const { data: conflict } = await admin
          .from('categories')
          .select('id')
          .eq('code', newCode)
          .neq('id', id)
          .limit(1);
        if ((conflict || []).length > 0) {
          throw new Error(`Validation Error: Category code "${newCode}" is already taken.`);
        }
      }
      updatePatch.code = newCode;
    }

    if (body.ageRange !== undefined) updatePatch.age_range = String(body.ageRange).trim();
    if (body.classRange !== undefined) updatePatch.class_range = String(body.classRange).trim();
    if (body.eligibility !== undefined) updatePatch.eligibility = String(body.eligibility).trim();
    if (body.status !== undefined) {
      if (body.status !== 'ACTIVE' && body.status !== 'INACTIVE') {
        throw new Error('Validation Error: Status must be ACTIVE or INACTIVE.');
      }
      updatePatch.status = body.status;
    }

    const currentPolicy = resolveCategoryEligibilityPolicy(existingCategory);
    let nextPolicy: CategoryParticipantEligibility = currentPolicy;
    if (body.participantEligibility !== undefined) {
      if (
        body.participantEligibility !== 'CATEGORY_ONLY' &&
        body.participantEligibility !== 'OPEN_TO_ALL' &&
        body.participantEligibility !== 'OPEN_TO_SELECTED'
      ) {
        throw new Error(
          'Validation Error: Participant eligibility must be CATEGORY_ONLY, OPEN_TO_ALL, or OPEN_TO_SELECTED.'
        );
      }
      nextPolicy = body.participantEligibility;
    }

    const nextIsOpen = isOpenCategoryPolicy(nextPolicy);
    let allCategoriesCache: Category[] | null = null;
    const loadAllCategories = async (): Promise<Category[]> => {
      if (allCategoriesCache) return allCategoriesCache;
      const { data: allCatRows } = await admin.from('categories').select('*');
      allCategoriesCache = (allCatRows || []).map((row) => rowToCategoryRecord(row) as unknown as Category);
      return allCategoriesCache;
    };

    if (body.chestNumberMode === 'AUTO' || body.chestNumberMode === 'MANUAL') {
      updatePatch.chest_number_mode = body.chestNumberMode;
    }

    if (nextIsOpen) {
      updatePatch.chest_number_mode = 'AUTO';
      updatePatch.chest_number_start = null;
    } else if (body.chestNumberStart !== undefined) {
      if (body.chestNumberStart === null || body.chestNumberStart === '') {
        updatePatch.chest_number_mode = 'AUTO';
        updatePatch.chest_number_start = null;
      } else {
        const parsedStart = Number(body.chestNumberStart);
        if (!Number.isInteger(parsedStart) || parsedStart < 1) {
          throw new Error(
            'Validation Error: Chest number start must be a positive whole number (e.g. 1001, 2001).'
          );
        }
        const existingStart = Number(existingRow.chest_number_start);
        if (parsedStart !== existingStart || body.chestNumberMode === 'MANUAL') {
          const allCats = await loadAllCategories();
          const conflict = allCats.find(
            (c) => c.id !== id && Number(c.chestNumberStart) === parsedStart
          );
          if (conflict) {
            throw new Error(
              `Validation Error: Chest number start ${parsedStart} is already used by "${conflict.name || conflict.id}".`
            );
          }
          updatePatch.chest_number_start = parsedStart;
          if (body.chestNumberMode !== 'AUTO') {
            updatePatch.chest_number_mode = 'MANUAL';
          }
        }
      }
    }

    let nextEligibleCategoryIds = normalizeEligibleCategoryIds(existingCategory.eligibleCategoryIds);
    const eligibilityTouched =
      body.participantEligibility !== undefined || body.eligibleCategoryIds !== undefined;

    if (eligibilityTouched) {
      if (nextPolicy === 'OPEN_TO_SELECTED') {
        nextEligibleCategoryIds =
          body.eligibleCategoryIds !== undefined
            ? normalizeEligibleCategoryIds(body.eligibleCategoryIds)
            : normalizeEligibleCategoryIds(existingCategory.eligibleCategoryIds);

        if (nextEligibleCategoryIds.length === 0) {
          throw new Error(
            'Validation Error: Select at least one target category for Open to Selected Categories.'
          );
        }

        const allCats = await loadAllCategories();
        const catById = new Map(allCats.map((c) => [c.id, c]));
        for (const targetId of nextEligibleCategoryIds) {
          if (targetId === id) {
            throw new Error('Validation Error: A category cannot include itself in Open to Selected Categories.');
          }
          const target = catById.get(targetId);
          if (!target) {
            throw new Error(`Validation Error: Selected category "${targetId}" does not exist.`);
          }
          if (isOpenCategoryPolicy(resolveCategoryEligibilityPolicy(target))) {
            throw new Error(
              `Validation Error: "${target.name || targetId}" is an open category and cannot be nested inside Open to Selected Categories.`
            );
          }
        }
      } else {
        nextEligibleCategoryIds = [];
      }

      if (nextPolicy !== 'OPEN_TO_ALL') {
        const allCats = await loadAllCategories();
        const { data: compRows } = await admin.from('competitions').select('*').eq('category_id', id);
        if ((compRows || []).length > 0) {
          const comps = (compRows || []).map((row) => rowToCompetitionRecord(row) as unknown as Competition);
          const compMap = new Map(comps.map((c) => [c.id, c]));
          const compIds = comps.map((c) => c.id);

          const { data: regRows } = await admin
            .from('registrations')
            .select('*')
            .in('competition_id', compIds);

          const activeRegs = (regRows || [])
            .map((row) => rowToRegistrationRecord(row) as unknown as Registration)
            .filter((r) => r.status !== 'REJECTED' && r.status !== 'CANCELLED');

          if (activeRegs.length > 0) {
            const partIds = Array.from(
              new Set(
                activeRegs
                  .flatMap((r) => [
                    r.participantId,
                    r.groupLeaderId,
                    ...(Array.isArray(r.groupMembers) ? r.groupMembers : []),
                  ])
                  .filter((p): p is string => Boolean(p))
              )
            );
            const { data: partRows } = await admin
              .from('participants')
              .select('*')
              .in('id', partIds);
            const partMap = new Map(
              (partRows || []).map((row) => [row.id, rowToParticipantRecord(row) as unknown as Participant])
            );

            const simulatedCategory: Category = {
              ...existingCategory,
              participantEligibility: nextPolicy,
              eligibleCategoryIds: nextEligibleCategoryIds,
            };

            const conflicts: string[] = [];
            for (const reg of activeRegs) {
              const comp = compMap.get(reg.competitionId);
              if (!comp) continue;

              const regPartIds =
                reg.type === 'GROUP'
                  ? Array.from(
                      new Set(
                        [reg.groupLeaderId, ...(Array.isArray(reg.groupMembers) ? reg.groupMembers : [])].filter(
                          (p): p is string => Boolean(p)
                        )
                      )
                    )
                  : [reg.participantId].filter((p): p is string => Boolean(p));

              for (const pId of regPartIds) {
                const part = partMap.get(pId);
                if (!part) continue;
                if (!isParticipantEligibleForCategory(part, simulatedCategory, allCats)) {
                  conflicts.push(
                    `${comp.code || 'CMP'} (${comp.name}) - ${part.name} [Participant Category: ${part.categoryName || 'Different'}]`
                  );
                }
              }
            }

            if (conflicts.length > 0) {
              const targetLabel =
                nextPolicy === 'OPEN_TO_SELECTED' ? 'Open to Selected Categories' : 'Restricted';
              throw new CategoryConflictError(
                `Validation Error: Cannot update eligibility policy to ${targetLabel}. Incompatible active registrations exist in: ${conflicts.join('; ')}. Please resolve conflicting registrations first.`,
                conflicts
              );
            }
          }
        }
      }

      updatePatch.participant_eligibility = nextPolicy;
      updatePatch.eligible_category_ids = nextEligibleCategoryIds;
    }

    const { data: updatedRow, error: updErr } = await admin
      .from('categories')
      .update(updatePatch)
      .eq('id', id)
      .select('*')
      .single();
    if (updErr || !updatedRow) {
      throw new Error(`Database Error updating category: ${updErr?.message || 'unknown error'}`);
    }

    const categories = await rebalanceCategoriesInSupabase(admin);
    const syncedCategory = categories.find((c) => c.id === id) || rowToCategoryRecord(updatedRow);

    return NextResponse.json(
      {
        success: true,
        category: syncedCategory,
        categories,
      },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof CategoryConflictError) {
      return NextResponse.json(
        { error: error.message, conflicts: error.conflicts },
        { status: 400 }
      );
    }
    return handleApiError(error);
  }
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return PATCH(req, context);
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const adminIdToken = extractToken(req);
    if (!adminIdToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing administrator authentication token.' },
        { status: 401 }
      );
    }

    await AuthService.assertAdmin(adminIdToken);
    const { id } = await params;
    if (!id || typeof id !== 'string') {
      return NextResponse.json({ error: 'Validation Error: Invalid category ID.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const { data: catRow } = await admin.from('categories').select('id').eq('id', id).maybeSingle();
    if (!catRow) {
      return NextResponse.json({ error: `Category with ID "${id}" was not found.` }, { status: 404 });
    }

    const { data: linkedComps } = await admin
      .from('competitions')
      .select('id, code, name')
      .eq('category_id', id);

    if ((linkedComps || []).length > 0) {
      return NextResponse.json(
        {
          error: `Cannot delete category: ${(linkedComps || []).length} active competition(s) are assigned to this division tier. Please reassign or delete the competitions first.`,
          dependentCompetitionsCount: (linkedComps || []).length,
          dependentCompetitions: linkedComps,
        },
        { status: 400 }
      );
    }

    const { count: partCount } = await admin
      .from('participants')
      .select('*', { count: 'exact', head: true })
      .eq('category_id', id);

    if ((partCount || 0) > 0) {
      return NextResponse.json(
        {
          error: `Cannot delete category: ${partCount} participant(s) are enrolled in this division tier. Please reassign or remove the participants first.`,
          dependentParticipantsCount: partCount,
        },
        { status: 400 }
      );
    }

    const { data: openSelectedRows } = await admin
      .from('categories')
      .select('id, name, participant_eligibility, eligible_category_ids')
      .eq('participant_eligibility', 'OPEN_TO_SELECTED');

    const referencingCats = (openSelectedRows || []).filter(
      (c) => c.id !== id && Array.isArray(c.eligible_category_ids) && c.eligible_category_ids.includes(id)
    );
    if (referencingCats.length > 0) {
      const names = referencingCats.map((c) => `"${c.name || c.id}"`).join(', ');
      return NextResponse.json(
        {
          error: `Cannot delete category: It is currently included in Open to Selected Categories (${names}). Remove it from those categories first.`,
        },
        { status: 400 }
      );
    }

    const { error: delErr } = await admin.from('categories').delete().eq('id', id);
    if (delErr) throw new Error(delErr.message);

    return NextResponse.json({ success: true, deletedCategoryId: id });
  } catch (error) {
    return handleApiError(error);
  }
}
