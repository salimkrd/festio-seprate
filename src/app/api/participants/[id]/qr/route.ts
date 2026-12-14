import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { QrSignerService } from '@/services/qrSignerService';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { rowToRegistrationRecord } from '@/lib/supabase/mappers';
import { handleApiError } from '@/lib/apiErrorHelper';
import { countParticipantRegisteredCompetitions } from '@/domain/registrationCounts';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (!idToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Authentication token is required to obtain participant accreditation QR.' },
        { status: 401 }
      );
    }

    const { id: participantId } = await params;
    if (!participantId) {
      return NextResponse.json(
        { error: 'Validation Error: Participant ID parameter is required.' },
        { status: 400 }
      );
    }

    await AuthService.verifySession(idToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json(
        { error: 'Database Unavailable: Could not connect to database.' },
        { status: 503 }
      );
    }

    const { data: partRow } = await admin
      .from('participants')
      .select('id, team_id, bib')
      .eq('id', participantId)
      .maybeSingle();

    if (!partRow) {
      return NextResponse.json({ error: `Participant "${participantId}" not found.` }, { status: 404 });
    }

    const teamId = partRow.team_id || '';
    const bib = partRow.bib || '';

    if (!bib) {
      return NextResponse.json(
        { error: `Validation Error: Participant "${participantId}" lacks an assigned chest number.` },
        { status: 400 }
      );
    }

    await AuthService.assertTeamManager(idToken, teamId);

    const { data: regRows } = await admin.from('registrations').select('*');
    const mappedRegs = (regRows || []).map((row) => rowToRegistrationRecord(row));
    const registeredCompetitionsCount = countParticipantRegisteredCompetitions(mappedRegs, participantId);

    const { token, payload, compactPayload } = QrSignerService.signParticipantQr(participantId, bib);

    return NextResponse.json(
      {
        success: true,
        participantId,
        bib,
        token,
        payload,
        compactPayload,
        qrPayload: payload,
        registeredCompetitionsCount,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
