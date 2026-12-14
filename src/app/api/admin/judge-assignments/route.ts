import { NextRequest, NextResponse } from 'next/server';
import { JudgeService } from '@/services/judgeService';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { AuthService } from '@/services/authService';
import { getTrustedAppUrl } from '@/lib/trustedUrl';
import { handleApiError } from '@/lib/apiErrorHelper';
import type { CompetitionType } from '@/types/fest';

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

    const body = await req.json();
    const { competitionId, judgeName, judgePhone, autoRevokeExpired } = body;
    if (
      typeof competitionId !== 'string' ||
      typeof judgeName !== 'string' ||
      typeof judgePhone !== 'string' ||
      !competitionId.trim() ||
      !judgeName.trim() ||
      !judgePhone.trim()
    ) {
      return NextResponse.json(
        { error: 'Validation Error: Competition, judge name, and phone are required.' },
        { status: 400 }
      );
    }

    await AuthService.assertAdmin(adminIdToken);

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json(
        { error: 'Database service unavailable. Please check system configuration.' },
        { status: 503 }
      );
    }

    const { data: compRow } = await admin
      .from('competitions')
      .select('*')
      .eq('id', competitionId)
      .maybeSingle();
    if (!compRow) {
      return NextResponse.json(
        { error: 'Validation Error: The selected competition does not exist.' },
        { status: 400 }
      );
    }

    const baseUrl = getTrustedAppUrl(req);
    const credentials = await JudgeService.issueAssignment({
      judgeName: judgeName.trim(),
      judgePhone: judgePhone.trim(),
      competitionId,
      competitionCode: compRow.code || '',
      competitionName: compRow.name || '',
      categoryName: compRow.category_name || 'General',
      type: (compRow.type as CompetitionType) || 'SOLO',
      stageName: compRow.stage_name || 'Main Stage',
      baseUrl,
      autoRevokeExpired: autoRevokeExpired !== false,
      adminIdToken,
    });

    return NextResponse.json(
      {
        success: true,
        assignment: {
          id: credentials.assignment.id,
          judgeName: credentials.assignment.judgeName,
          judgePhone: credentials.assignment.judgePhone,
          competitionId: credentials.assignment.competitionId,
          competitionCode: credentials.assignment.competitionCode,
          competitionName: credentials.assignment.competitionName,
          stageName: credentials.assignment.stageName,
          accessCode: credentials.assignment.accessCode,
          issuedAt: credentials.assignment.issuedAt,
          expiresAt: credentials.assignment.expiresAt,
          revoked: false,
          status: 'ACTIVE',
          categoryName: credentials.assignment.categoryName,
          type: credentials.assignment.type,
        },
        oneTimeSecret: credentials.oneTimeSecret,
        directUrl: credentials.directLoginUrl,
        autoRevokedExpiredCount: credentials.autoRevokedExpiredCount,
        autoRevokedExpiredIds: credentials.autoRevokedExpiredIds,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
