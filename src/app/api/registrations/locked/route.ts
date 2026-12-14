import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { RegistrationService } from '@/services/registrationService';
import { handleApiError } from '@/lib/apiErrorHelper';

export async function GET(req: NextRequest) {
  try {
    const authorization = req.headers.get('authorization') || '';
    const idToken = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing authentication token.' }, { status: 401 });
    }

    await AuthService.verifySession(idToken);
    const lockedRegistrationIds = await RegistrationService.getLockedRegistrationIds(idToken);

    return NextResponse.json(
      { success: true, lockedRegistrationIds },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
