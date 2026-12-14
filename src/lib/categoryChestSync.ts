import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/supabase';
import { rowToCategoryRecord } from '@/lib/supabase/mappers';
import {
  rebalanceAutoCategoryChestStarts,
  type CategoryChestConfigLike,
} from '@/domain/chestNumbering';

export async function rebalanceCategoriesInSupabase(
  admin: SupabaseClient<Database>
): Promise<Array<Record<string, unknown>>> {
  const [{ data: catRows }, { data: partRows }] = await Promise.all([
    admin.from('categories').select('*'),
    admin.from('participants').select('category_id'),
  ]);

  const countByCat = new Map<string, number>();
  for (const row of partRows || []) {
    const catId = String(row.category_id || '').trim();
    if (catId) {
      countByCat.set(catId, (countByCat.get(catId) || 0) + 1);
    }
  }

  const rawCategories = (catRows || []).map(
    (row) =>
      rowToCategoryRecord(row) as unknown as Omit<CategoryChestConfigLike, 'id'> &
        Record<string, unknown> & { id: string }
  );

  const targetStarts = rebalanceAutoCategoryChestStarts(rawCategories, countByCat);
  const now = new Date().toISOString();

  const updatedCategories: Array<Record<string, unknown>> = [];
  for (const cat of rawCategories) {
    const nextStart = targetStarts.get(cat.id);
    const currentStart =
      Number.isInteger(Number(cat.chestNumberStart)) && Number(cat.chestNumberStart) >= 1
        ? Number(cat.chestNumberStart)
        : undefined;

    if (nextStart === undefined && currentStart !== undefined) {
      await admin
        .from('categories')
        .update({ chest_number_start: null, updated_at: now })
        .eq('id', cat.id);
      const copy = { ...cat };
      delete copy.chestNumberStart;
      updatedCategories.push({ ...copy, updatedAt: now });
      continue;
    }

    if (nextStart !== undefined && nextStart !== currentStart) {
      await admin
        .from('categories')
        .update({ chest_number_start: nextStart, updated_at: now })
        .eq('id', cat.id);
      updatedCategories.push({ ...cat, chestNumberStart: nextStart, updatedAt: now });
      continue;
    }

    updatedCategories.push(cat);
  }

  return updatedCategories;
}
