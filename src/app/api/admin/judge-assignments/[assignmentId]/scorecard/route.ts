import { NextRequest, NextResponse } from 'next/server';
import { JudgeService } from '@/services/judgeService';
import { AuthService } from '@/services/authService';
import { handleApiError } from '@/lib/apiErrorHelper';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ assignmentId: string }> }
) {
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

    await AuthService.assertAdmin(adminIdToken);
    const { assignmentId } = await params;
    const scorecard = await JudgeService.getAdminScorecard(assignmentId, adminIdToken);
    return NextResponse.json(
      { success: true, scorecard },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store, private' },
      }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    if (message.includes('Unverified Mapping Error')) {
      return NextResponse.json({ error: message }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
    }
    if (message.includes('Not Found')) {
      return NextResponse.json({ error: message }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    if (message.includes('Validation Error') || message.includes('Scorecard Data Error')) {
      return NextResponse.json({ error: message }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }
    return handleApiError(error);
  }
}
