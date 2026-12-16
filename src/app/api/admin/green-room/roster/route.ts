import { NextRequest, NextResponse } from 'next/server';
import { GreenRoomService } from '@/services/greenRoomService';
import { AuthService } from '@/services/authService';
import { extractGreenRoomToken, handleGreenRoomApiError } from '@/lib/greenRoomApiHelpers';

export async function GET(req: NextRequest) {
  try {
    const idToken = extractGreenRoomToken(req);
    if (!idToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing authentication token.' },
        { status: 401 }
      );
    }

    await AuthService.assertAdminOrGreenRoom(idToken);

    const { searchParams } = new URL(req.url);
    const competitionId = searchParams.get('competitionId');

    if (!competitionId) {
      return NextResponse.json(
        { error: 'Validation Error: competitionId parameter is required.' },
        { status: 400 }
      );
    }

    const state = await GreenRoomService.getCompetitionGreenRoomState(competitionId, idToken);
    return NextResponse.json(
      {
        success: true,
        roster: state.roster,
        reports: state.reports,
        phase: state.phase,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    return handleGreenRoomApiError(error);
  }
}
