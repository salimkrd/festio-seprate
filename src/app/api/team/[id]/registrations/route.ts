import { NextRequest, NextResponse } from 'next/server';
import { RegistrationService } from '@/services/registrationService';
import { AuthService } from '@/services/authService';
import { handleApiError } from '@/lib/apiErrorHelper';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authorization = req.headers.get('authorization') || '';
    const idToken = authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : '';
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized: Sign in before registering for a competition.' }, { status: 401 });
    }

    const { id: teamId } = await params;
    await AuthService.assertTeamManager(idToken, teamId);
    const body = await req.json();
    const registrations = await RegistrationService.createManyForTeam(idToken, teamId, body);
    return NextResponse.json(
      {
        success: true,
        registrations,
        registration: registrations[0],
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
