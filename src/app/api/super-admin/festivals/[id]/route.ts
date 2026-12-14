import { NextRequest, NextResponse } from 'next/server';
import { FestivalService } from '@/services/festivalService';

function extractBearerToken(req: NextRequest): string {
  const authHeader = req.headers.get('authorization') || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

function mapErrorStatus(message: string): number {
  const lower = message.toLowerCase();
  if (lower.includes('unauthorized') || lower.includes('security violation')) return 403;
  if (lower.includes('not found')) return 404;
  if (lower.includes('conflict')) return 409;
  if (lower.includes('unavailable')) return 503;
  return 400;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const idToken = extractBearerToken(req);
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing authentication token.' }, { status: 401 });
    }
    const { id } = await params;
    const detail = await FestivalService.getFestivalDetailForConsole(idToken, id);
    return NextResponse.json(detail);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Could not load festival details.';
    return NextResponse.json({ error: message }, { status: mapErrorStatus(message) });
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
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    if (body?.status !== undefined && !['DRAFT', 'ACTIVE', 'ARCHIVED'].includes(body.status)) {
      return NextResponse.json({ error: 'Invalid festival status.' }, { status: 400 });
    }
    if (body?.themeBuilderEnabled !== undefined && typeof body.themeBuilderEnabled !== 'boolean') {
      return NextResponse.json({ error: 'themeBuilderEnabled must be a boolean.' }, { status: 400 });
    }
    const festival = await FestivalService.updateFestivalProfile(idToken, id, {
      ...(body?.status !== undefined ? { status: body.status } : {}),
      ...(body?.name !== undefined ? { name: String(body.name) } : {}),
      ...(body?.year !== undefined ? { year: String(body.year) } : {}),
      ...(body?.institutionName !== undefined ? { institutionName: String(body.institutionName) } : {}),
      ...(body?.timezone !== undefined ? { timezone: String(body.timezone) } : {}),
      ...(body?.defaultLocale !== undefined ? { defaultLocale: body.defaultLocale } : {}),
      ...(Array.isArray(body?.enabledLocales) ? { enabledLocales: body.enabledLocales } : {}),
      ...(body?.themeBuilderEnabled !== undefined ? { themeBuilderEnabled: body.themeBuilderEnabled } : {}),
    });
    return NextResponse.json({ success: true, festival });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Could not update festival.';
    return NextResponse.json({ error: message }, { status: mapErrorStatus(message) });
  }
}

export async function DELETE() {
  return NextResponse.json(
    { error: 'Single-festival deployments do not allow deleting the primary festival.' },
    { status: 400 }
  );
}
