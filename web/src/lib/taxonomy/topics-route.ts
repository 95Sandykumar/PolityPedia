/**
 * The rules behind POST /api/teacher/topics: add one of the caller's own
 * topics (issue 49). Kept out of the route file so the tests drive it with a
 * fake client and no network.
 */
import type { AuthSession } from '@/lib/auth/types';
import { readTopicDraft, type TaxonomyClient, type Topic } from './types';

export interface AddTopicInput {
  body: unknown;
  session: AuthSession | null;
  client: TaxonomyClient;
}

export interface AddTopicReply {
  status: number;
  body: { ok: true; topic: Topic } | { error: string };
}

export async function handleAddTopic({
  body,
  session,
  client,
}: AddTopicInput): Promise<AddTopicReply> {
  if (!session) return { status: 401, body: { error: 'sign in' } };
  if (session.role === 'student') return { status: 403, body: { error: 'teachers only' } };
  if (!client.isConfigured()) return { status: 503, body: { error: 'not configured' } };

  const draft = readTopicDraft(body);
  if (!draft) return { status: 400, body: { error: 'bad request' } };

  try {
    const topic = await client.addTopic(draft);
    return { status: 200, body: { ok: true, topic } };
  } catch (cause) {
    if ((cause as Error)?.name === 'TopicConflict') {
      return { status: 409, body: { error: 'duplicate topic' } };
    }
    // Fixed message: the thrown error may quote a policy.
    return { status: 502, body: { error: 'save failed' } };
  }
}
