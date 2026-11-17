/**
 * The server read behind `/saved/practise/[attemptId]` (issue 73).
 *
 * Runs with the student's own access token, so Postgres decides what is
 * readable. A page view only READS: the sitting was created by the Start tap.
 *
 * The answer key and the teacher's prose come from `listByIds(..., { keys: true })`,
 * which goes through `question_keys()` and `question_explanations()`. Those
 * refuse while the student has an open exam of a test (0030, 0037), and when
 * they do this page shows NO question at all, so nothing key-shaped can reach
 * the browser.
 */
import type { AuthSession } from '@/lib/auth/types';
import type { AttemptAnswer } from '@/lib/attempts/types';
import { questionsClient } from '@/lib/questions/teacher-page';
import type { Question, QuestionsClient } from '@/lib/questions/types';
import { createSupabaseSavedSessionClient } from './supabase-session-client';
import type { SavedSessionClient } from './types';

export type SavedSessionPage =
  | {
      state: 'ready';
      attemptId: string;
      questions: Question[];
      answers: [string, AttemptAnswer][];
    }
  /** Submitted already: the player is over, the result page was its last screen. */
  | { state: 'finished'; attemptId: string }
  /** Not the caller's, not a saved sitting, or nothing in it can be read. */
  | { state: 'missing' }
  /** An exam of one of its tests is open, so no key may be served. */
  | { state: 'locked' }
  /** A read failed. Never drawn as an empty page. */
  | { state: 'failed' };

export interface SavedSessionPageDeps {
  sessions: SavedSessionClient;
  questions: Pick<QuestionsClient, 'listByIds'>;
}

function defaultDeps(session: AuthSession): SavedSessionPageDeps {
  return {
    sessions: createSupabaseSavedSessionClient({
      accessToken: session.accessToken,
      userId: session.userId,
    }),
    questions: questionsClient(session),
  };
}

export async function readSavedSessionPage(
  session: AuthSession | null,
  attemptId: string,
  deps?: SavedSessionPageDeps,
): Promise<SavedSessionPage> {
  if (!session) return { state: 'missing' };
  const { sessions, questions } = deps ?? defaultDeps(session);

  let sitting;
  try {
    sitting = await sessions.read(attemptId);
  } catch {
    return { state: 'failed' };
  }
  if (!sitting) return { state: 'missing' };
  if (sitting.submittedAt) return { state: 'finished', attemptId };

  const ids = sitting.answers.map(([id]) => id);
  let read: Question[];
  try {
    read = (await questions.listByIds?.(ids, { keys: true })) ?? [];
  } catch (cause) {
    return (cause as Error)?.name === 'ExamKeyLocked'
      ? { state: 'locked' }
      : { state: 'failed' };
  }

  // Only questions the sitting holds, and only the ones still readable.
  const held = new Set(ids);
  const shown = read
    .filter((one) => held.has(one.id))
    .sort((a, b) => a.number - b.number || a.id.localeCompare(b.id));
  if (shown.length === 0) return { state: 'missing' };

  const readable = new Set(shown.map((one) => one.id));
  return {
    state: 'ready',
    attemptId,
    questions: shown,
    answers: sitting.answers.filter(([id]) => readable.has(id)),
  };
}
