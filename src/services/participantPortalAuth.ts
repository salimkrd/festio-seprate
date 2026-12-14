import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { PRIMARY_FESTIVAL_ID } from '@/lib/festival/scope';
import { rowToParticipantRecord } from '@/lib/supabase/mappers';

const COOKIE_NAME = 'inspirath_participant_session';
const SESSION_SECONDS = 60 * 60;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS_BIB = 5;
const MAX_ATTEMPTS_IP = 100;

function getSecret(): string {
  const secret = process.env.PARTICIPANT_SESSION_SECRET || '';
  if (secret.length < 32) {
    throw new Error('Participant portal session secret is not configured.');
  }
  return secret;
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function sign(input: string): string {
  return createHmac('sha256', getSecret()).update(input).digest('base64url');
}

export function normalizeBib(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 1) return null;
    return `#${value}`;
  }
  if (typeof value !== 'string') return null;
  const clean = value.trim();
  if (!/^#?[0-9]{1,9}$/.test(clean)) return null;
  const numeric = Number(clean.replace(/^#/, ''));
  if (!Number.isSafeInteger(numeric) || numeric < 1) return null;
  return `#${numeric}`;
}

function normalizeDob(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(value + 'T00:00:00.000Z');
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value ? null : value;
}

export const PARTICIPANT_COOKIE_NAME = COOKIE_NAME;
export const PARTICIPANT_COOKIE_OPTIONS = {
  path: '/api/participant',
  httpOnly: true as const,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
  maxAge: SESSION_SECONDS,
};

function createSession(participantId: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      participantId,
      festivalId: PRIMARY_FESTIVAL_ID,
      expiry: Date.now() + SESSION_SECONDS * 1000,
      nonce: randomBytes(16).toString('hex'),
    }),
    'utf8'
  ).toString('base64url');
  return payload + '.' + sign(payload);
}

function verifySession(token: string | undefined): { participantId: string } | null {
  if (!token || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (
      typeof parsed.participantId !== 'string' ||
      !/^part-[a-zA-Z0-9_-]{1,100}$/.test(parsed.participantId) ||
      typeof parsed.expiry !== 'number' ||
      parsed.expiry <= Date.now() ||
      parsed.expiry > Date.now() + (SESSION_SECONDS + 60) * 1000 ||
      typeof parsed.nonce !== 'string'
    ) {
      return null;
    }
    return { participantId: parsed.participantId };
  } catch {
    return null;
  }
}

export async function getParticipantSession(request: NextRequest) {
  const parsed = verifySession(request.cookies.get(COOKIE_NAME)?.value);
  if (!parsed) return null;

  const admin = getSupabaseAdmin();
  if (!admin) return null;

  const { data: row } = await admin
    .from('participants')
    .select('*')
    .eq('id', parsed.participantId)
    .maybeSingle();

  if (!row) return null;
  return {
    id: parsed.participantId,
    data: rowToParticipantRecord(row),
    admin,
  };
}

async function reserveLoginAttempt(bib: string, request: NextRequest): Promise<boolean> {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('Participant service unavailable.');

  const ip = (
    request.headers.get('x-real-ip') ||
    request.headers.get('x-forwarded-for')?.split(',').at(-1) ||
    'unknown'
  )
    .trim()
    .slice(0, 120);

  const bibKey = 'bib-' + digest(bib);
  const ipKey = 'ip-' + digest(ip);

  const { data, error } = await admin.rpc('reserve_participant_login_attempt', {
    p_bib_key: bibKey,
    p_ip_key: ipKey,
    p_now_ms: Date.now(),
    p_window_ms: WINDOW_MS,
    p_bib_limit: MAX_ATTEMPTS_BIB,
    p_ip_limit: MAX_ATTEMPTS_IP,
  });

  if (error) {
    console.error('[ParticipantPortal] Rate limiter RPC failure (fail-closed):', error.message);
    throw new Error('Participant security rate limiting is unavailable.');
  }

  return data === true;
}

async function onLoginSuccess(bib: string, request: NextRequest): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  const ip = (
    request.headers.get('x-real-ip') ||
    request.headers.get('x-forwarded-for')?.split(',').at(-1) ||
    'unknown'
  )
    .trim()
    .slice(0, 120);

  await admin
    .rpc('release_participant_login_attempt', {
      p_bib_key: 'bib-' + digest(bib),
      p_ip_key: 'ip-' + digest(ip),
      p_now_ms: Date.now(),
      p_window_ms: WINDOW_MS,
    })
    .then(() => undefined, () => undefined);
}

export async function loginParticipant(request: NextRequest, bibInput: unknown, dob: unknown) {
  getSecret();
  const bib = normalizeBib(bibInput);
  const birthDate = typeof dob === 'string' ? normalizeDob(dob) : null;
  if (!bib || !birthDate) {
    return { ok: false as const, limited: false };
  }

  const allowed = await reserveLoginAttempt(bib, request);
  if (!allowed) {
    return { ok: false as const, limited: true };
  }

  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('Participant service unavailable.');

  const { data: matches } = await admin
    .from('participants')
    .select('id, dob')
    .eq('bib', bib)
    .limit(2);

  if (!matches || matches.length !== 1) {
    return { ok: false as const, limited: false };
  }

  const participant = matches[0];
  if (
    !/^part-[a-zA-Z0-9_-]{1,100}$/.test(participant.id) ||
    !normalizeDob(String(participant.dob || '')) ||
    participant.dob !== birthDate
  ) {
    return { ok: false as const, limited: false };
  }

  await onLoginSuccess(bib, request);
  return { ok: true as const, token: createSession(participant.id) };
}
