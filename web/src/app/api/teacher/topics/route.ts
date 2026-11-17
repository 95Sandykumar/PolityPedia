/**
 * POST /api/teacher/topics -> { ok: true, topic } (issue 49-subjects-and-topics).
 *
 * Adds one of the caller's OWN topics under a subject. Thin adapter: every
 * rule lives in `@/lib/taxonomy/topics-route`. The owner comes from the session
 * cookie, never from the body, and `topics_insert_own` checks it again.
 */
import { NextResponse } from 'next/server';
import { createSupabaseTaxonomyClient } from '@/lib/taxonomy/supabase-taxonomy-client';
import { handleAddTopic } from '@/lib/taxonomy/topics-route';
import { readSessionCookie } from '@/lib/teachers/read-session';

export async function POST(request: Request) {
  const session = readSessionCookie(request);

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // Left as null: the handler answers 400 for a body it cannot read.
  }

  const reply = await handleAddTopic({
    body,
    session,
    client: createSupabaseTaxonomyClient({
      accessToken: session?.accessToken ?? '',
      userId: session?.userId ?? '',
    }),
  });

  return NextResponse.json(reply.body, { status: reply.status });
}
