import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/types/supabase';

export async function writeAuditLog(
  admin: SupabaseClient<Database>,
  params: {
    action: string;
    actorId?: string;
    actorEmail?: string;
    actorRole?: string;
    targetCollection?: string;
    targetDocId?: string;
    details?: Record<string, unknown>;
    timestamp?: string;
  }
): Promise<void> {
  await admin.from('audit_logs').insert({
    id: `audit-${randomUUID()}`,
    action: params.action,
    actor_id: params.actorId || '',
    actor_email: params.actorEmail || '',
    actor_role: params.actorRole || '',
    target_collection: params.targetCollection || '',
    target_doc_id: params.targetDocId || '',
    details: (params.details || {}) as NonNullable<Json>,
    timestamp: params.timestamp || new Date().toISOString(),
  });
}
