import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from './apiErrorHelper';

export function extractGreenRoomToken(req: NextRequest, body?: unknown): string {
  const authorization = req.headers.get('authorization') || '';
  if (authorization.startsWith('Bearer ')) {
    return authorization.slice(7).trim();
  }
  if (body && typeof body === 'object' && 'idToken' in body) {
    const idToken = (body as { idToken?: unknown }).idToken;
    if (typeof idToken === 'string') {
      return idToken.trim();
    }
  }
  return '';
}

export function handleGreenRoomApiError(error: unknown) {
  const msg = error instanceof Error ? error.message : '';
  if (msg.includes('Lock Error')) {
    return NextResponse.json({ error: msg }, { status: 423 });
  }
  if (
    msg.includes('Roster Integrity Error') ||
    msg.includes('Conflict Error') ||
    msg.includes('Workflow Error') ||
    msg.includes('Confirmation Required') ||
    msg.includes('Not Reported Error')
  ) {
    return NextResponse.json({ error: msg }, { status: 409 });
  }
  if (msg.includes('Eligibility Error') || msg.includes('Validation Error')) {
    return NextResponse.json({ error: msg }, { status: 400 });
  }
  return handleApiError(error);
}
