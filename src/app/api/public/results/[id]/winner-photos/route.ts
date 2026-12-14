import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function safePublicPhotoUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const trimmed = value.trim();
  if (trimmed.startsWith('/api/storage/object?key=')) return trimmed;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Return only photo URLs for ranked entries of a published result.
 * Public visitors never receive participant records, names, contact details, or DOB.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id || id.length > 180) {
      return NextResponse.json({ error: 'Invalid result ID.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const { data: resultRow } = await admin.from('results').select('*').eq('id', id).maybeSingle();
    if (!resultRow || resultRow.result_status !== 'PUBLISHED') {
      return NextResponse.json({ error: 'Published result not found.' }, { status: 404 });
    }

    const ranks = Array.isArray(resultRow.ranks)
      ? (resultRow.ranks as Array<Record<string, unknown>>)
      : [];
    const eligibleRanks = ranks.filter(
      (rank) =>
        [1, 2, 3].includes(Number(rank.rank)) &&
        typeof rank.registrationId === 'string' &&
        rank.registrationId.length > 0
    );

    const regIds = eligibleRanks.map((r) => r.registrationId as string);
    const { data: regRows } =
      regIds.length > 0
        ? await admin.from('registrations').select('*').in('id', regIds)
        : { data: [] };
    const regById = new Map((regRows || []).map((r) => [r.id, r]));

    const participantIdsToFetch = Array.from(
      new Set(
        eligibleRanks
          .map((rank) => {
            const reg = regById.get(rank.registrationId as string);
            return reg?.participant_id || reg?.group_leader_id || '';
          })
          .filter(Boolean)
      )
    );
    const { data: directParts } =
      participantIdsToFetch.length > 0
        ? await admin
            .from('participants')
            .select('id, bib, team_id, name, photo_url')
            .in('id', participantIdsToFetch)
        : { data: [] };
    const partById = new Map((directParts || []).map((p) => [p.id, p]));

    const photoEntries = await Promise.all(
      eligibleRanks.map(async (rank) => {
        const registrationId = rank.registrationId as string;
        const reg = regById.get(registrationId);
        if (!reg) return null;

        const linkedId = reg.participant_id || reg.group_leader_id || '';
        let partRow = linkedId ? partById.get(linkedId) : undefined;

        if (!partRow) {
          const rawBib = String(reg.chest_number || rank.bib || '').trim();
          const bareBib = rawBib.replace(/^#/, '');
          const bibCandidates = [...new Set([rawBib, bareBib, bareBib ? `#${bareBib}` : ''].filter(Boolean))];
          if (bibCandidates.length > 0) {
            const { data: bibMatches } = await admin
              .from('participants')
              .select('id, bib, team_id, name, photo_url')
              .in('bib', bibCandidates);
            const filtered = (bibMatches || []).filter(
              (p) =>
                (!rank.teamId || p.team_id === rank.teamId) &&
                (!rank.candidateName ||
                  String(p.name || '').trim().toLowerCase() ===
                    String(rank.candidateName).trim().toLowerCase())
            );
            if (filtered.length === 1) partRow = filtered[0];
          }
        }

        if (!partRow) return null;
        const photoUrl = safePublicPhotoUrl(partRow.photo_url);
        return photoUrl ? ([registrationId, photoUrl] as const) : null;
      })
    );

    const photos = Object.fromEntries(
      photoEntries.filter((entry): entry is readonly [string, string] => entry !== null)
    );
    return NextResponse.json(
      { photos },
      {
        headers: {
          'Cache-Control': 'public, max-age=30, s-maxage=30, stale-while-revalidate=60',
          Vary: 'Accept-Encoding',
        },
      }
    );
  } catch {
    return NextResponse.json({ error: 'Unable to load published winner photos.' }, { status: 500 });
  }
}
