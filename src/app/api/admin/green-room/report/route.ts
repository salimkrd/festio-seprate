import { NextRequest, NextResponse } from 'next/server';
import { GreenRoomService } from '@/services/greenRoomService';
import { AuthService } from '@/services/authService';
import { extractGreenRoomToken, handleGreenRoomApiError } from '@/lib/greenRoomApiHelpers';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const idToken = extractGreenRoomToken(req, body);

    if (!idToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing authentication token.' },
        { status: 401 }
      );
    }

    await AuthService.assertAdminOrGreenRoom(idToken);

    const { competitionId, participantIdentifier, checkInMethod, notes } = body;
    if (!competitionId || !participantIdentifier) {
      return NextResponse.json(
        { error: 'Validation Error: competitionId and participantIdentifier are required.' },
        { status: 400 }
      );
    }

    const result = await GreenRoomService.reportContestant({
      competitionId,
      participantIdentifier,
      checkInMethod,
      notes,
      operatorIdToken: idToken,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    return handleGreenRoomApiError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const idToken = extractGreenRoomToken(req, body);

    if (!idToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing authentication token.' },
        { status: 401 }
      );
    }

    await AuthService.assertAdminOrGreenRoom(idToken);

    const { competitionId, registrationId, reportStatus } = body;
    if (!competitionId || !registrationId || !['REPORTED', 'ABSENT', 'PENDING'].includes(reportStatus)) {
      return NextResponse.json(
        { error: 'Validation Error: competitionId, registrationId, and valid reportStatus (REPORTED | ABSENT | PENDING) are required.' },
        { status: 400 }
      );
    }

    const result = await GreenRoomService.updateReportStatus({
      competitionId,
      registrationId,
      reportStatus,
      operatorIdToken: idToken,
    });

    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error: unknown) {
    return handleGreenRoomApiError(error);
  }
}
