import { NextRequest, NextResponse } from 'next/server';
import { JudgeService } from '@/services/judgeService';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, assignmentId, competitionId, secret, rosterVersion, scores, remarks } = body;

    if (!assignmentId || !competitionId || !secret || !rosterVersion || !scores) {
      return NextResponse.json(
        { error: 'Bad Request: assignmentId, competitionId, secret, rosterVersion, and scores are required.' },
        { status: 400 }
      );
    }

    if (action === 'DRAFT') {
      const result = await JudgeService.saveDraftMarks({
        assignmentId,
        competitionId,
        secret,
        rosterVersion,
        scores,
        remarks,
      });
      return NextResponse.json(result, { status: 200 });
    }

    if (action === 'SUBMIT') {
      const result = await JudgeService.submitMarks({
        assignmentId,
        competitionId,
        secret,
        rosterVersion,
        scores,
      });
      return NextResponse.json(result, { status: 200 });
    }

    return NextResponse.json(
      { error: 'Bad Request: action must be DRAFT or SUBMIT.' },
      { status: 400 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    const isAuthError = message.toLowerCase().includes('unauthorized');
    const isConflictError =
      message.toLowerCase().includes('lock conflict') ||
      message.toLowerCase().includes('stale mapping') ||
      message.toLowerCase().includes('roster integrity');
    const isValidationError = message.toLowerCase().includes('validation error');
    const status = isAuthError ? 401 : isConflictError ? 409 : isValidationError ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
