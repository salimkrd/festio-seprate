import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { PointsLedgerService } from '@/services/pointsLedgerService';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import type { CompetitionRankInput } from '@/domain/ledger';
import type { CompetitionType } from '@/domain/scoring';

export async function POST(req: NextRequest) {
  try {
    const authorization = req.headers.get('authorization') || '';
    const adminIdToken = authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : '';
    if (!adminIdToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing administrator authentication token.' }, { status: 401 });
    }

    const body: unknown = await req.json();
    const resultIds =
      body && typeof body === 'object' && 'resultIds' in body ? body.resultIds : undefined;
    const markAnnounced = Boolean(
      body && typeof body === 'object' && 'markAnnounced' in body && body.markAnnounced === true
    );
    if (
      !Array.isArray(resultIds) ||
      resultIds.length === 0 ||
      resultIds.length > 100 ||
      resultIds.some((id: unknown) => typeof id !== 'string' || !id.trim()) ||
      new Set(resultIds).size !== resultIds.length
    ) {
      return NextResponse.json({ error: 'Validation Error: Provide 1–100 unique result IDs.' }, { status: 400 });
    }

    await AuthService.assertAdmin(adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const ids = resultIds as string[];
    const { data: resultRows } = await admin.from('results').select('*').in('id', ids);
    const byId = new Map((resultRows || []).map((row) => [row.id, row]));

    const results = ids.map((id) => {
      const row = byId.get(id);
      if (!row) throw new Error(`Validation Error: Result "${id}" was not found.`);
      if (!['READY_TO_PUBLISH', 'READY_FOR_REVIEW'].includes(row.result_status)) {
        throw new Error(`Validation Error: Result "${row.id}" is not ready for publication.`);
      }
      if (!Array.isArray(row.ranks) || !row.competition_id || !['SOLO', 'GROUP'].includes(row.type)) {
        throw new Error(`Validation Error: Result "${row.id}" is incomplete.`);
      }
      return {
        resultId: row.id,
        competition: {
          id: row.competition_id,
          code: row.competition_code || '',
          name: row.competition_name || '',
          type: row.type as CompetitionType,
        },
        ranks: row.ranks as unknown as CompetitionRankInput[],
        scoringProfileId: row.scoring_profile_id || undefined,
        scoringProfileVersion:
          typeof row.scoring_profile_version === 'number' ? row.scoring_profile_version : undefined,
      };
    });

    const outcome = await PointsLedgerService.publishResultsPoints({
      results,
      adminIdToken,
      markAnnounced,
    });
    return NextResponse.json(outcome, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    const status = message.toLowerCase().includes('unauthorized')
      ? 401
      : message.toLowerCase().includes('validation error')
        ? 400
        : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
