/**
 * The decision logic behind POST /api/saved/session (issue 73).
 *
 * Order of checks: session, config, then the body. Who owns the sitting is
 * never in the body: it comes from the session token, and the questions are
 * picked inside Postgres by `start_saved_session()`. Replies carry a fixed
 * short word, so a policy name or a Postgres message never reaches the browser.
 */
import type { AuthSession } from '@/lib/auth/types';
import {
  readStartBody,
  savedSessionPlayPath,
  type SavedSessionClient,
} from './types';

export interface StartSavedSessionInput {
  body: unknown;
  session: AuthSession | null;
  client: SavedSessionClient;
}

export interface StartSavedSessionReply {
  status: number;
  body: { attemptId: string; href: string } | { error: string };
}

export async function handleStartSavedSession({
  body,
  session,
  client,
}: StartSavedSessionInput): Promise<StartSavedSessionReply> {
  if (!session) return { status: 401, body: { error: 'sign in' } };
  if (!client.isConfigured()) return { status: 503, body: { error: 'not configured' } };

  const start = readStartBody(body);
  if (!start) return { status: 400, body: { error: 'bad request' } };

  try {
    const attemptId = await client.start(start.tag);
    if (!attemptId) return { status: 409, body: { error: 'nothing to practise' } };
    return {
      status: 200,
      body: { attemptId, href: savedSessionPlayPath(attemptId) },
    };
  } catch {
    // Fixed message: the thrown error may quote a policy.
    return { status: 502, body: { error: 'start failed' } };
  }
}
