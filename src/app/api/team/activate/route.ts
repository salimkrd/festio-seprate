import { NextRequest, NextResponse } from 'next/server';
import { TeamService } from '@/services/teamService';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));

    if (body.action === 'VERIFY') {
      const { code, email, teamId } = body;
      if (!code) {
        return NextResponse.json(
          { error: 'Validation Error: Invitation code is required.' },
          { status: 400 }
        );
      }
      const verified = await TeamService.verifyInvitationCode(code, email, teamId);
      return NextResponse.json({ success: true, ...verified }, { status: 200 });
    }

    const { code, email, newPassword, teamId } = body;

    if (!code || !newPassword) {
      return NextResponse.json(
        { error: 'Validation Error: Both invitation code and new password are required.' },
        { status: 400 }
      );
    }

    if (newPassword.length < 6) {
      return NextResponse.json(
        { error: 'Validation Error: Password must be at least 6 characters in length.' },
        { status: 400 }
      );
    }

    const result = await TeamService.activateManager({
      code,
      email,
      newPassword,
      teamId,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal Server Error';
    const isVal = message.toLowerCase().includes('validation error');
    const isSecurity = message.toLowerCase().includes('security violation');
    const status = isSecurity ? 403 : isVal ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
