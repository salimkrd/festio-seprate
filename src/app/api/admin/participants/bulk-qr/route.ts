import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { QrSignerService } from '@/services/qrSignerService';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { rowToRegistrationRecord } from '@/lib/supabase/mappers';
import { handleApiError } from '@/lib/apiErrorHelper';
import { countParticipantRegisteredCompetitions } from '@/domain/registrationCounts';

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (!idToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Administrator sign-in is required for bulk QR generation.' },
        { status: 401 }
      );
    }

    await AuthService.assertAdmin(idToken);

    let body: { participantIds?: unknown } = {};
    try {
      body = (await req.json()) as { participantIds?: unknown };
    } catch {
      return NextResponse.json({ error: 'Validation Error: Invalid JSON body.' }, { status: 400 });
    }

    const requestedIds = Array.isArray(body.participantIds)
      ? Array.from(
          new Set(
            body.participantIds
              .filter((id): id is string => typeof id === 'string')
              .map((id) => id.trim())
              .filter(Boolean)
          )
        )
      : [];

    if (requestedIds.length === 0) {
      return NextResponse.json(
        { error: 'Validation Error: Select at least one participant before generating ID cards.' },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const [{ data: partRows, error: partErr }, { data: regRows, error: regErr }] = await Promise.all([
      admin.from('participants').select('id, name, bib').in('id', requestedIds),
      admin.from('registrations').select('*'),
    ]);

    if (partErr) throw new Error(partErr.message);
    if (regErr) throw new Error(regErr.message);

    const mappedRegs = (regRows || []).map((row) => rowToRegistrationRecord(row));
    const credentials: Record<
      string,
      {
        token: string;
        payload: string;
        compactPayload: string;
        registeredCompetitionsCount: number;
      }
    > = {};
    const skippedMissingBib: Array<{ id: string; name: string }> = [];

    for (const row of partRows || []) {
      const bib = String(row.bib || '').trim();
      if (!bib) {
        skippedMissingBib.push({ id: row.id, name: String(row.name || row.id) });
        continue;
      }

      const signed = QrSignerService.signParticipantQr(row.id, bib);
      credentials[row.id] = {
        ...signed,
        registeredCompetitionsCount: countParticipantRegisteredCompetitions(mappedRegs, row.id),
      };
    }

    return NextResponse.json(
      {
        success: true,
        credentials,
        skippedMissingBib,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
