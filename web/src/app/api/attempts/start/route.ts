/**
 * POST /api/attempts/start -> create or resume the caller's own practice or
 * past-paper sitting (ticket 59-start-screen-and-submit-confirm).
 *
 * Thin adapter. Every rule lives in `@/lib/attempts/attempts-route`.
 *
 * Opening a play page only reads. The student's tap on Start posts here, so
 * the `attempts` row exists only for a student who really started, and a
 * second tap resumes it. Practice only: an exam starts at
 * `/api/tests/<id>/start`.
 *
 * Security: nothing here is logged. The cookie holds tokens.
 */
import { NextResponse } from 'next/server';
import { handleStartAttempt } from '@/lib/attempts/attempts-route';
import { createSupabaseAttemptsClient } from '@/lib/attempts/supabase-attempts-client';
import { readSessionCookie } from '@/lib/teachers/read-session';

export async function POST(request: Request) {
  const session = readSessionCookie(request);

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // Left as null: the handler answers 400 for a body it cannot read.
  }

  const reply = await handleStartAttempt({
    body,
    session,
    client: createSupabaseAttemptsClient({
      accessToken: session?.accessToken ?? '',
      userId: session?.userId ?? '',
    }),
  });

  return NextResponse.json(reply.body, {
    status: reply.status,
    headers: { 'cache-control': 'no-store' },
  });
}
