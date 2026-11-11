/**
 * The Saved tab's ANSWER read (issue 72-saved-cards-show-answers).
 *
 * Server only. A Saved card used to show the stem and nothing else, so a
 * student who got a question wrong had no way to learn the right answer from
 * the one screen built for exactly that (walk persona-2 step 9, gap 4). This
 * reader is what fills the gap.
 *
 * THERE IS NO BYPASS HERE, and there was never going to be one: since
 * `0030_exam_key_lock.sql` the `select` privilege on `questions.correct_idx`
 * is revoked from `anon` and `authenticated`, and `0037_exam_leaks_close.sql`
 * did the same to `questions.teacher_explanation`. Asking for either column
 * off the table answers 403 for every caller in every state of the world. The
 * only doors are the two SECURITY DEFINER functions, and they are the doors
 * this file knocks on:
 *
 *   `question_keys(uuid[])`         -- 0030
 *   `question_explanations(uuid[])` -- 0037
 *
 * Both already apply `questions_select_live` (0011) and `has_test_access()`
 * (0016), so a question from a mock set the student has not bought simply is
 * NOT in the answer, and `rightOptionOf()` then has nothing to draw. Both
 * RAISE `insufficient_privilege` while the student has an open exam sitting of
 * that test (F-E5), which arrives as a 403 and becomes `locked: true` so the
 * card can say why instead of looking broken.
 *
 * IT FAILS SOFT AND SEPARATELY FROM THE LIST. The list read owns the page's
 * error state (issue 54c); this one must never take the page down with it, or
 * one open exam sitting would hide every saved question. So it is NOT run
 * through `readWithProbe`: a refusal or a hiccup here means an empty answer
 * and a list that still draws.
 *
 * Supabase and env access is lazy: nothing is read at import time, so the
 * build works with no environment variables (web/CLAUDE.md).
 */
import type { AuthSession } from '@/lib/auth/types';
import { createSupabaseQuestionsClient } from '@/lib/questions/supabase-questions-client';
import type { SavedReadOptions } from './student-page';
import { EMPTY_SAVED_ANSWERS, type SavedAnswers, type SavedItem } from './types';

/** The name `readKeys` and `readExplanations` put on an exam refusal. */
const LOCKED = 'ExamKeyLocked';

function isLocked(error: unknown): boolean {
  return error instanceof Error && error.name === LOCKED;
}

/**
 * The key and the prose for the saved questions the student may read.
 *
 * ONE pair of requests for the whole tab, with every saved question id in one
 * array, which is the shape both functions were written for.
 */
export async function readSavedAnswers(
  session: AuthSession | null,
  items: readonly SavedItem[],
  options: SavedReadOptions = {},
): Promise<SavedAnswers> {
  // Signed out, or nothing saved: there is nothing to ask about, and asking
  // anyway would be a request per empty page view.
  if (!session || items.length === 0) return EMPTY_SAVED_ANSWERS;

  const ids = [...new Set(items.map((one) => one.questionId))];

  const client = createSupabaseQuestionsClient({
    accessToken: session.accessToken,
    userId: session.userId,
    ...(options.env ? { env: options.env } : {}),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  });

  // Both are optional on the interface, so a fake written before 0030 is
  // still a whole `QuestionsClient`. No function, no answer.
  const readKeys = client.readKeys?.bind(client);
  const readExplanations = client.readExplanations?.bind(client);

  // Side by side, and settled rather than raced: one refusal must not throw
  // the other half of the answer away.
  const [keyRead, proseRead] = await Promise.allSettled([
    readKeys ? readKeys(ids) : Promise.resolve(new Map<string, number>()),
    readExplanations ? readExplanations(ids) : Promise.resolve(new Map<string, string>()),
  ]);

  const locked =
    (keyRead.status === 'rejected' && isLocked(keyRead.reason)) ||
    (proseRead.status === 'rejected' && isLocked(proseRead.reason));

  const keys: Record<string, number> = {};
  if (keyRead.status === 'fulfilled') {
    for (const [questionId, index] of keyRead.value) keys[questionId] = index;
  }

  const explanations: Record<string, string> = {};
  if (proseRead.status === 'fulfilled') {
    for (const [questionId, prose] of proseRead.value) explanations[questionId] = prose;
  }

  // A LOCK REVEALS NOTHING. The two requests are independent, so the key call
  // could in principle be refused while the prose call answered; the prose
  // names the right option in words, which is why 0037 exists, so one refusal
  // shuts both halves.
  if (locked) return { keys: {}, explanations: {}, locked: true };

  return { keys, explanations, locked: false };
}
