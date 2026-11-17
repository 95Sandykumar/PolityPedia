/**
 * POST /api/teacher/setup -> save channels, save the bio, or "Done for now"
 * (issue 46-teacher-setup-checklist).
 *
 * Thin adapter. Every rule lives in `@/lib/teacher-setup/setup-route`. The write
 * carries the TEACHER'S OWN access token out of the httpOnly session cookie and
 * the row owner comes from the session, never the body. Nothing is logged.
 */
import { NextResponse } from 'next/server';
import { readSessionCookie } from '@/lib/teachers/read-session';
import { handleTeacherSetup } from '@/lib/teacher-setup/setup-route';
import { createSupabaseSetupClient } from '@/lib/teacher-setup/supabase-setup';

export async function POST(request: Request) {
  const session = readSessionCookie(request);

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // Left as null: the handler answers 400 for it.
  }

  const reply = await handleTeacherSetup({
    body,
    session,
    client: createSupabaseSetupClient({
      accessToken: session?.accessToken ?? '',
      userId: session?.userId ?? '',
    }),
  });
  return NextResponse.json(reply.body, { status: reply.status });
}
