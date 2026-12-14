import { NextRequest, NextResponse } from 'next/server';
import { JudgeService } from '@/services/judgeService';
import { AuthService } from '@/services/authService';
import { handleApiError } from '@/lib/apiErrorHelper';

export async function POST(req: NextRequest) {
  try {
    const authorization = req.headers.get('authorization') || '';
    const adminIdToken = authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : '';

    if (!adminIdToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing administrator authentication token.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const competitionId = typeof body.competitionId === 'string' ? body.competitionId.trim() : '';

    await AuthService.assertAdmin(adminIdToken);
    const result = await JudgeService.revokeAllExpiredAssignments(
      adminIdToken,
      undefined,
      competitionId ? { competitionId } : undefined
    );

    return NextResponse.json(
      {
        success: true,
        ...result,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    if (message.includes('Validation Error')) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return handleApiError(error);
  }
}
