/**
 * POST /api/tests/<id>/start -> create or resume the timed sitting
 * (ticket 59-start-screen-and-submit-confirm).
 *
 * Thin adapter. Every rule lives in `@/lib/exam/exam-route`.
 *
 * THIS IS NOW THE START OF THE CLOCK. Opening the play page only reads; the
 * student's tap on Start posts here, and the read behind it creates the
 * `attempts` row with `deadline_at = now + duration`, or resumes the open one.
 * The server stays the deadline gate: the deadline is Postgres's, never the
 * body's.
 *
 * `no-store`, because the reply is a student's own open sitting and its clock.
 *
 * Security: nothing here is logged. The cookie holds tokens.
 */
import { NextResponse } from 'next/server';
import { handleExamStart } from '@/lib/exam/exam-route';
import { readExamLoad } from '@/lib/exam/student-page';
import { readStudentContext } from '@/lib/follows/student-page';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const [{ id }, { session, mode }] = await Promise.all([params, readStudentContext()]);

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // Left as null: Start needs no body for the full paper.
  }

  const reply = await handleExamStart({
    testId: id,
    body,
    session,
    langMode: mode,
    load: (testId, options) => readExamLoad(session, testId, { ...options, start: true }),
  });

  return NextResponse.json(reply.body, {
    status: reply.status,
    headers: { 'cache-control': 'no-store' },
  });
}
