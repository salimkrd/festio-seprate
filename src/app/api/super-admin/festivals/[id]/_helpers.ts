import { NextRequest, NextResponse } from 'next/server';
import { AuthService, type VerifiedUserContext } from '@/services/authService';
import { FestivalService } from '@/services/festivalService';
import type { FestivalRecord } from '@/types/fest';

export class RouteHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function extractBearerToken(req: NextRequest): string {
  const authHeader = req.headers.get('authorization') || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

export async function requireSuperAdminFestivalContext(
  req: NextRequest,
  rawFestivalId: string
): Promise<{
  superAdmin: VerifiedUserContext;
  festival: FestivalRecord;
}> {
  const idToken = extractBearerToken(req);
  if (!idToken) {
    throw new RouteHttpError(401, 'Unauthorized: Missing Super Admin authentication token.');
  }

  const superAdmin = await AuthService.assertSuperAdmin(idToken);
  const festivalId = typeof rawFestivalId === 'string' ? rawFestivalId.trim() : '';
  if (!festivalId) {
    throw new RouteHttpError(400, 'Validation Error: Target festival ID is required.');
  }

  const festival = await FestivalService.getFestivalById(festivalId);
  if (!festival) {
    throw new RouteHttpError(404, `Festival "${festivalId}" not found.`);
  }

  return {
    superAdmin,
    festival,
  };
}

export function mapSuperAdminRouteError(err: unknown, fallbackMessage: string): NextResponse {
  if (err instanceof RouteHttpError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  const message = err instanceof Error ? err.message : fallbackMessage;
  const lower = message.toLowerCase();
  let status = 400;
  if (lower.startsWith('unauthorized:') || lower.includes('security violation') || lower.includes('security error')) status = 403;
  else if (lower.includes('erp endpoint returned') || lower.includes('erp response error')) status = 502;
  else if (lower.includes('not found')) status = 404;
  else if (lower.includes('conflict')) status = 409;
  else if (lower.includes('unavailable')) status = 503;

  return NextResponse.json({ error: message }, { status });
}
