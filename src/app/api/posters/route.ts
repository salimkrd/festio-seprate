import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/services/authService';
import { PosterService } from '@/services/posterService';
import { adminToken, posterError, privateHeaders, publicPosterHeaders } from './_helpers';

export async function GET(request: NextRequest) {
  try {
    if (request.nextUrl.searchParams.get('view') === 'admin') {
      const token = adminToken(request);
      await AuthService.assertAdmin(token);
      const posters = await PosterService.listAdmin(token);
      return NextResponse.json({ posters }, { headers: privateHeaders });
    }
    const posters = await PosterService.listReleased();
    return NextResponse.json({ posters }, { headers: publicPosterHeaders });
  } catch (error) {
    return posterError(error);
  }
}
