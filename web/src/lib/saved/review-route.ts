/**
 * The decision logic behind POST /api/saved/review (issue 74-spaced-repetition).
 *
 * The saved practise player calls this after a RIGHT answer, so the question
 * moves up the 1 -> 3 -> 7 day ladder. A wrong answer needs no call: it already
 * saves itself through POST /api/saved, which resets the schedule.
 *
 * Same shape and same order of checks as `handleSaved`: session, config, then
 * the body. Who owns the row is never in the body, it comes from the session
 * token and RLS (`saved_questions_update_own`, 0069). Replies carry a fixed
 * short word, so a policy name never reaches the browser.
 */
import type { AuthSession } from '@/lib/auth/types';
import { readReviewWrite, type SavedClient } from './types';

export interface ReviewRouteInput {
  body: unknown;
  session: AuthSession | null;
  client: SavedClient;
}

export interface ReviewRouteReply {
  status: number;
  body: { ok: true } | { error: string };
}

function fail(status: number, error: string): ReviewRouteReply {
  return { status, body: { error } };
}

export async function handleReview({
  body,
  session,
  client,
}: ReviewRouteInput): Promise<ReviewRouteReply> {
  if (!session) return fail(401, 'sign in');
  if (!client.isConfigured()) return fail(503, 'not configured');

  const answer = readReviewWrite(body);
  if (!answer) return fail(400, 'bad request');

  try {
    await client.review(answer.questionId, answer.correct);
  } catch {
    return fail(502, 'review failed');
  }
  return { status: 200, body: { ok: true } };
}
