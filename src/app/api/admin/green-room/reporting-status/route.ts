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

    const { competitionId, action, resetExistingCodes } = body;
    if (!competitionId || !['COMPLETE_REPORTING', 'REOPEN_REPORTING'].includes(action)) {
      return NextResponse.json(
        { error: 'Validation Error: competitionId and action (COMPLETE_REPORTING | REOPEN_REPORTING) are required.' },
        { status: 400 }
      );
    }

    const result = await GreenRoomService.setReportingStage({
      competitionId,
      action,
      resetExistingCodes: resetExistingCodes === true,
      operatorIdToken: idToken,
    });

    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error: unknown) {
    return handleGreenRoomApiError(error);
  }
}
