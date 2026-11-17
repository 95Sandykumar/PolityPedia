import { NextResponse } from 'next/server';
import { handleReview } from '@/lib/saved/review-route';
import { createSupabaseSavedClient } from '@/lib/saved/supabase-saved-client';
import { readSessionCookie } from '@/lib/teachers/read-session';

/** Issue 74: a right answer in a saved practise sitting moves the schedule up. */
export async function POST(request: Request) {
  const session = readSessionCookie(request);

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // Left as null: the handler answers 400 for a body it cannot read.
  }

  const reply = await handleReview({
    body,
    session,
    client: createSupabaseSavedClient({
      accessToken: session?.accessToken ?? '',
      userId: session?.userId ?? '',
    }),
  });

  return NextResponse.json(reply.body, { status: reply.status });
}
