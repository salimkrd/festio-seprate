import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { PosterService } from '@/services/posterService';
import { adminToken, posterBody, posterError, privateHeaders } from '../_helpers';

export async function GET(request: NextRequest) {
  try {
    const token = adminToken(request);
    await AuthService.assertAdmin(token);
    const templates = await PosterService.listTemplates(token);
    return NextResponse.json({ templates }, { headers: privateHeaders });
  } catch (error) {
    return posterError(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const token = adminToken(request);
    await AuthService.assertAdmin(token);
    const body = await posterBody(request);
    const templates = await PosterService.saveTemplate(token, body.template);
    return NextResponse.json({ templates }, { headers: privateHeaders });
  } catch (error) {
    return posterError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const token = adminToken(request);
    await AuthService.assertAdmin(token);
    const templates = await PosterService.deleteTemplate(
      token,
      request.nextUrl.searchParams.get('id') || ''
    );
    return NextResponse.json({ templates }, { headers: privateHeaders });
  } catch (error) {
    return posterError(error);
  }
}
