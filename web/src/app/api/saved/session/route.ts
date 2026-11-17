/**
 * POST /api/saved/session: the Start tap of "Practise these" (issue 73).
 *
 * Thin on purpose: the decision logic is in `session-route.ts`, which the
 * tests drive. A page view never reaches this route, so only a tap writes.
 */
import { NextResponse } from 'next/server';
import { handleStartSavedSession } from '@/lib/saved-session/session-route';
import { createSupabaseSavedSessionClient } from '@/lib/saved-session/supabase-session-client';
import { readSessionCookie } from '@/lib/teachers/read-session';

export async function POST(request: Request) {
  const session = readSessionCookie(request);

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // Left as null: the handler answers 400 for a body it cannot read.
  }

  const reply = await handleStartSavedSession({
    body,
    session,
    client: createSupabaseSavedSessionClient({
      accessToken: session?.accessToken ?? '',
      userId: session?.userId ?? '',
    }),
  });

  return NextResponse.json(reply.body, { status: reply.status });
}
