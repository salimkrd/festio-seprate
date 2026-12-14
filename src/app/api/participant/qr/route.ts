import { NextRequest, NextResponse } from 'next/server';
import { getParticipantSession } from '@/services/participantPortalAuth';
import { rowToRegistrationRecord } from '@/lib/supabase/mappers';
import { QrSignerService } from '@/services/qrSignerService';
import { countParticipantRegisteredCompetitions } from '@/domain/registrationCounts';

export async function GET(req: NextRequest) {
  try {
    const session = await getParticipantSession(req);
    if (!session) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    const bib = session.data.bib;
    if (typeof bib !== 'string' || !bib) {
      return NextResponse.json({ error: 'Participant has no assigned chest number.' }, { status: 400 });
    }

    const { data: regRows } = await session.admin.from('registrations').select('*');
    const mappedRegs = (regRows || []).map((row) => rowToRegistrationRecord(row));
    const registeredCompetitionsCount = countParticipantRegisteredCompetitions(mappedRegs, session.id);

    const { token, payload, compactPayload } = QrSignerService.signParticipantQr(session.id, bib);
    return NextResponse.json(
      { success: true, token, payload, compactPayload, qrPayload: payload, registeredCompetitionsCount },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.warn(
      '[ParticipantPortal] QR issue:',
      err instanceof Error ? err.message : 'unknown'
    );
    return NextResponse.json({ error: 'Could not create a verified QR badge.' }, { status: 503 });
  }
}
