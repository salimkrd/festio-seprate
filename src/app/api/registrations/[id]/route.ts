import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { RegistrationService } from '@/services/registrationService';
import { handleApiError } from '@/lib/apiErrorHelper';

function extractBearerToken(req: NextRequest): string {
  const authorization = req.headers.get('authorization') || '';
  return authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const idToken = extractBearerToken(req);
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing authentication token.' }, { status: 401 });
    }

    await AuthService.verifySession(idToken);
    const { id } = await params;

    const result = await RegistrationService.deleteRegistration(idToken, id);
    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const idToken = extractBearerToken(req);
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing authentication token.' }, { status: 401 });
    }

    await AuthService.assertAdmin(idToken);
    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as { status?: unknown };
    const status = typeof body.status === 'string' ? body.status.trim().toUpperCase() : '';
    if (!['APPROVED', 'PENDING', 'REJECTED', 'CANCELLED'].includes(status)) {
      return NextResponse.json({ error: 'Validation Error: Provide a valid registration status.' }, { status: 400 });
    }

    const result = await RegistrationService.updateRegistrationStatus(
      idToken,
      id,
      status as 'APPROVED' | 'PENDING' | 'REJECTED' | 'CANCELLED'
    );
    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
