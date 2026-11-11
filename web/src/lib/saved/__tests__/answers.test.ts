/**
 * The Saved tab's ANSWER read (issue 72-saved-cards-show-answers).
 *
 * Definition of done 1: "Each Saved card expands to show the right answer and
 * the teacher explanation." The card can only show what the student is allowed
 * to read, so this reader is the gate, and the gate is Postgres:
 *
 *   `question_keys(uuid[])`         -- 0030_exam_key_lock.sql
 *   `question_explanations(uuid[])` -- 0037_exam_leaks_close.sql
 *
 * NO BYPASS (the issue's design constraint). Both are SECURITY DEFINER
 * functions that already apply `questions_select_live` and `has_test_access()`,
 * and both RAISE while the caller has an open exam sitting. So a question from
 * a set the student has not bought is simply MISSING from the answer, and the
 * reader never fills a gap in with a guess.
 *
 * `fetch` is injected, so nothing here touches the network and no real key
 * exists in the suite (web/CLAUDE.md).
 */
import { describe, expect, it, vi } from 'vitest';
import { readSavedAnswers } from '../answers';
import type { SavedItem } from '../types';
import type { AuthSession } from '@/lib/auth/types';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
};

const STUDENT = '11111111-1111-4111-8111-111111111111';
const TEACHER = '22222222-2222-4222-8222-222222222222';
/** Mine: a past paper I may read. */
const OPEN_Q = '33333333-3333-4333-8333-333333333333';
/** From a mock set I have NOT bought. `question_keys()` leaves it out. */
const PAID_Q = '44444444-4444-4444-8444-444444444444';

const SESSION = { userId: STUDENT, accessToken: 'student.token' } as AuthSession;

function item(questionId: string, values: Partial<SavedItem> = {}): SavedItem {
  return {
    questionId,
    tag: 'wrong',
    createdAt: '2026-11-05T10:00:00.000Z',
    teacherId: TEACHER,
    paperId: '55555555-5555-4555-8555-555555555555',
    testId: null,
    number: 7,
    stem: 'Which house is the Council of States?',
    options: ['Lok Sabha', 'Rajya Sabha', 'Both', 'Neither'],
    ...values,
  };
}

/** Routes by URL, so the two RPCs can answer differently. */
function router(
  handle: (url: string) => { body: unknown; status?: number },
): typeof fetch {
  return vi.fn(async (input: unknown) => {
    const url = String(input);
    const { body, status = 200 } = handle(url);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
}

const BOTH_FOR_OPEN = router((url) =>
  url.includes('rpc/question_keys')
    ? { body: [{ question_id: OPEN_Q, correct_idx: 1 }] }
    : { body: [{ question_id: OPEN_Q, teacher_explanation: 'The Rajya Sabha is it.' }] },
);

describe('readSavedAnswers', () => {
  it('hands back the key and the prose for a question the student may read', async () => {
    const answers = await readSavedAnswers(SESSION, [item(OPEN_Q)], {
      env: ENV,
      fetchImpl: BOTH_FOR_OPEN,
    });

    expect(answers.keys[OPEN_Q]).toBe(1);
    expect(answers.explanations[OPEN_Q]).toBe('The Rajya Sabha is it.');
    expect(answers.locked).toBe(false);
  });

  it('does NOT reveal a question from a set the student has no access to', async () => {
    const answers = await readSavedAnswers(
      SESSION,
      [item(OPEN_Q), item(PAID_Q, { paperId: null, testId: '66666666-6666-4666-8666-666666666666' })],
      { env: ENV, fetchImpl: BOTH_FOR_OPEN },
    );

    // Postgres left the paid question out, so the map has no entry for it and
    // the card has nothing to draw. No fallback, no guess, no "probably B".
    expect(Object.hasOwn(answers.keys, PAID_Q)).toBe(false);
    expect(Object.hasOwn(answers.explanations, PAID_Q)).toBe(false);
    // The one it may read is unaffected.
    expect(answers.keys[OPEN_Q]).toBe(1);
  });

  it('says LOCKED, and reveals nothing, while an exam sitting is open', async () => {
    const answers = await readSavedAnswers(SESSION, [item(OPEN_Q)], {
      env: ENV,
      fetchImpl: router(() => ({ body: { message: 'insufficient_privilege' }, status: 403 })),
    });

    expect(answers.locked).toBe(true);
    expect(answers.keys).toEqual({});
    expect(answers.explanations).toEqual({});
  });

  it('a broken read reveals nothing and is not a lock', async () => {
    const answers = await readSavedAnswers(SESSION, [item(OPEN_Q)], {
      env: ENV,
      fetchImpl: router(() => ({ body: { message: 'boom' }, status: 500 })),
    });

    expect(answers).toEqual({ keys: {}, explanations: {}, locked: false });
  });

  it('asks for nothing when nobody is signed in', async () => {
    const fetchImpl = BOTH_FOR_OPEN;
    const answers = await readSavedAnswers(null, [item(OPEN_Q)], { env: ENV, fetchImpl });

    expect(answers).toEqual({ keys: {}, explanations: {}, locked: false });
  });

  it('asks for nothing when the list is empty', async () => {
    const fetchImpl = router(() => ({ body: [] }));
    const answers = await readSavedAnswers(SESSION, [], { env: ENV, fetchImpl });

    expect(answers).toEqual({ keys: {}, explanations: {}, locked: false });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('names no table, column, status or policy in what it hands back', async () => {
    const answers = await readSavedAnswers(SESSION, [item(OPEN_Q)], {
      env: ENV,
      fetchImpl: router(() => ({
        body: { message: 'permission denied for column correct_idx' },
        status: 403,
      })),
    });

    expect(JSON.stringify(answers)).toBe(
      JSON.stringify({ keys: {}, explanations: {}, locked: true }),
    );
  });
});
