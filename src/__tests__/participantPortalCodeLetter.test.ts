import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockGetParticipantSession = vi.fn();

vi.mock('@/services/participantPortalAuth', () => ({
  getParticipantSession: (...args: unknown[]) => mockGetParticipantSession(...args),
}));

import { GET as participantMeRoute } from '@/app/api/participant/me/route';

function createFakeAdmin(tables: Record<string, Array<Record<string, unknown>>>) {
  return {
    from: (table: string) => {
      let rows = [...(tables[table] || [])];
      const builder = {
        select: () => builder,
        eq: (col: string, val: unknown) => {
          rows = rows.filter((r) => r[col] === val);
          return builder;
        },
        in: (col: string, vals: unknown[]) => {
          rows = rows.filter((r) => vals.includes(r[col]));
          return builder;
        },
        then: (resolve: (val: { data: Array<Record<string, unknown>>; error: null }) => void) =>
          Promise.resolve({ data: rows, error: null }).then(resolve),
      };
      return builder;
    },
  };
}

describe('Participant Portal Completed Competition Code Letter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns codeLetter for COMPLETED and PUBLISHED events while hiding codeLetter for SCHEDULED/LIVE events', async () => {
    const tables: Record<string, Array<Record<string, unknown>>> = {
      registrations: [
        {
          id: 'reg-completed',
          participant_id: 'part-1',
          competition_id: 'comp-completed',
          type: 'SOLO',
          status: 'APPROVED',
        },
        {
          id: 'reg-published',
          participant_id: 'part-1',
          competition_id: 'comp-published',
          type: 'SOLO',
          status: 'APPROVED',
        },
        {
          id: 'reg-live',
          participant_id: 'part-1',
          competition_id: 'comp-live',
          type: 'SOLO',
          status: 'APPROVED',
        },
      ],
      competitions: [
        {
          id: 'comp-completed',
          name: 'Essay Writing',
          code: 'C-101',
          schedule_status: 'COMPLETED',
        },
        {
          id: 'comp-published',
          name: 'Elocution',
          code: 'C-102',
          schedule_status: 'SCHEDULED',
        },
        {
          id: 'comp-live',
          name: 'Quiz',
          code: 'C-103',
          schedule_status: 'LIVE',
        },
      ],
      results: [
        {
          id: 'res-published',
          competition_id: 'comp-published',
          result_status: 'PUBLISHED',
          ranks: [
            {
              registrationId: 'reg-published',
              score: 94,
              grade: 'A+',
              rank: 1,
              officialPoints: 11,
            },
          ],
        },
      ],
      schedules: [],
      green_room_assignments: [
        {
          id: 'comp-completed_reg-completed',
          competition_id: 'comp-completed',
          registration_id: 'reg-completed',
          code_letter: 'c',
        },
        {
          id: 'comp-published_reg-published',
          competition_id: 'comp-published',
          registration_id: 'reg-published',
          code_letter: 'A',
        },
        {
          id: 'comp-live_reg-live',
          competition_id: 'comp-live',
          registration_id: 'reg-live',
          code_letter: 'D',
        },
      ],
    };

    mockGetParticipantSession.mockResolvedValue({
      id: 'part-1',
      data: { bib: '#101', name: 'Test Student' },
      admin: createFakeAdmin(tables),
    });

    const req = new NextRequest('http://localhost:3000/api/participant/me', { method: 'GET' });
    const res = await participantMeRoute(req);
    expect(res.status).toBe(200);
    const json = await res.json();

    const completedEv = json.events.find((e: { registrationId: string }) => e.registrationId === 'reg-completed');
    const publishedEv = json.events.find((e: { registrationId: string }) => e.registrationId === 'reg-published');
    const liveEv = json.events.find((e: { registrationId: string }) => e.registrationId === 'reg-live');

    expect(completedEv.codeLetter).toBe('C');
    expect(publishedEv.codeLetter).toBe('A');
    expect(liveEv.codeLetter).toBeNull();
  });
});
