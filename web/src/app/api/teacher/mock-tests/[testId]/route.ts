/**
 * DELETE /api/teacher/mock-tests/<testId> -> { result: 'deleted' | 'archived' }
 * (issue 45-keep-money-and-scores).
 *
 * Thin adapter. A test that was sat, or sits in a set somebody bought, is
 * archived: it takes no new attempt, and old results stay.
 *
 * PATCH /api/teacher/mock-tests/<testId> -> { ok: true, test }
 * (issue 49-subjects-and-topics). Sets the kind, subject or topic and the
 * marking override of one test. Every rule lives in `@/lib/mocks/mocks-route`.
 */
import { NextResponse } from 'next/server';
import { removeRoute } from '@/lib/archive/route-adapter';
import { handleSaveMockTestTags } from '@/lib/mocks/mocks-route';
import { createSupabaseMocksClient } from '@/lib/mocks/supabase-mocks-client';
import { readSessionCookie } from '@/lib/teachers/read-session';

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ testId: string }> },
) {
  const { testId } = await params;
  return removeRoute('mock-test', testId, request);
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ testId: string }> },
) {
  const session = readSessionCookie(request);
  const { testId } = await params;

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // Left as null: the handler answers 400 for a body it cannot read.
  }

  const reply = await handleSaveMockTestTags({
    testId,
    body,
    session,
    client: createSupabaseMocksClient({
      accessToken: session?.accessToken ?? '',
      userId: session?.userId ?? '',
    }),
  });

  return NextResponse.json(reply.body, { status: reply.status });
}
