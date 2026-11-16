/**
 * GET /api/tests/<id>/load?mode=exam -> the paper WITHOUT the answer key
 * (issue 18-exam-mode).
 *
 * Thin adapter. Every rule lives in `@/lib/exam/exam-route`, which the tests
 * drive directly, including the key test of this slice: the payload carries no
 * `correct_idx` and no `teacher_explanation` (F-E5).
 *
 * READ ONLY (ticket 59). This route used to create the sitting, and the exam
 * player re-reads it after submit to get the review, so every submit inserted
 * a fresh open sitting with a running clock. It now returns the open sitting,
 * else the latest SUBMITTED one (which is what carries the key for the
 * review), and writes nothing. The clock starts only at `POST /start`.
 *
 * `no-store`, because the reply is a student's own open sitting and its clock.
 * A cached copy would hand somebody else's paper, or a dead deadline, to the
 * next reader.
 *
 * Security: nothing here is logged. The cookie holds tokens.
 */
import { NextResponse } from 'next/server';
import { handleExamLoad } from '@/lib/exam/exam-route';
import { readExamLoad } from '@/lib/exam/student-page';
import { readStudentContext } from '@/lib/follows/student-page';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const [{ id }, { session, mode }] = await Promise.all([params, readStudentContext()]);
  const query = Object.fromEntries(new URL(request.url).searchParams);

  const reply = await handleExamLoad({
    testId: id,
    query,
    session,
    langMode: mode,
    load: (testId, options) => readExamLoad(session, testId, { ...options, start: false }),
  });

  return NextResponse.json(reply.body, {
    status: reply.status,
    headers: { 'cache-control': 'no-store' },
  });
}
