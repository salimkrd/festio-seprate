import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/apiErrorHelper';
import { PublicSnapshotService } from '@/services/publicSnapshotService';

export const dynamic = 'force-dynamic';

const PUBLIC_SNAPSHOT_HEADERS = {
  'Cache-Control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=90',
};

/**
 * Edge-cacheable public festival snapshot (safe public data only: theme, teams,
 * categories, competitions, stages, schedules, published results & released posters).
 */
export async function GET() {
  try {
    const snapshot = await PublicSnapshotService.getSnapshot();
    return NextResponse.json(snapshot, {
      status: 200,
      headers: PUBLIC_SNAPSHOT_HEADERS,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
