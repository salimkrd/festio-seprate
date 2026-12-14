import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { ScoringProfileService } from '@/services/scoringProfileService';
import { SAHITHYOLSAV_LEGACY_SCORING_PROFILE } from '@/domain/scoring';
import type { ScoringProfileSettings } from '@/domain/platformConfig';

export async function GET(req: NextRequest) {
  try {
    const authorization = req.headers.get('authorization') || '';
    const adminIdToken = authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : '';
    if (!adminIdToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing administrator token.' }, { status: 401 });
    }

    await AuthService.assertAdmin(adminIdToken);
    const data = await ScoringProfileService.listProfiles();
    return NextResponse.json(data, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load scoring profiles.';
    const status = message.toLowerCase().includes('unauthorized') ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(req: NextRequest) {
  try {
    const authorization = req.headers.get('authorization') || '';
    const adminIdToken = authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : '';
    if (!adminIdToken) {
      return NextResponse.json({ error: 'Unauthorized: Missing administrator token.' }, { status: 401 });
    }

    await AuthService.assertAdmin(adminIdToken);

    const body = (await req.json().catch(() => null)) as
      | {
          action?: 'ACTIVATE_SAHITHYOLSAV' | 'ACTIVATE' | 'SAVE';
          profileId?: string;
          profile?: ScoringProfileSettings;
          activate?: boolean;
        }
      | null;

    if (!body || !body.action) {
      return NextResponse.json({ error: 'Validation Error: action is required.' }, { status: 400 });
    }

    if (body.action === 'ACTIVATE_SAHITHYOLSAV') {
      const activeProfile = await ScoringProfileService.activateProfileById({
        adminIdToken,
        profileId: SAHITHYOLSAV_LEGACY_SCORING_PROFILE.id,
      });
      return NextResponse.json({ success: true, activeProfile }, { status: 200 });
    }

    if (body.action === 'ACTIVATE') {
      if (!body.profileId || typeof body.profileId !== 'string') {
        return NextResponse.json({ error: 'Validation Error: profileId is required.' }, { status: 400 });
      }
      const activeProfile = await ScoringProfileService.activateProfileById({
        adminIdToken,
        profileId: body.profileId,
      });
      return NextResponse.json({ success: true, activeProfile }, { status: 200 });
    }

    if (body.action === 'SAVE') {
      if (!body.profile || typeof body.profile !== 'object') {
        return NextResponse.json({ error: 'Validation Error: profile payload is required.' }, { status: 400 });
      }
      const result = await ScoringProfileService.saveAndActivateProfile({
        adminIdToken,
        profile: body.profile,
        activate: body.activate !== false,
      });
      const savedProfile =
        result.profiles.find((p) => p.id === body.profile?.id) || result.activeProfile;
      return NextResponse.json({ success: true, profile: savedProfile, ...result }, { status: 200 });
    }

    return NextResponse.json({ error: 'Validation Error: Unsupported action.' }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update scoring profile.';
    const status = message.toLowerCase().includes('unauthorized') ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
