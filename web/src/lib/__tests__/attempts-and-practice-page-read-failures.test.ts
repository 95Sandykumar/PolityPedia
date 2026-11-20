/**
 * Ticket 89b: the two PLAY pages stop swallowing a failed answer read.
 *
 * Ticket 86 made the REST clients THROW on a non-ok reply. Ticket 89a fixed the
 * exam player and the practice START route. Two page readers still caught the
 * throw and handed back a value the screen cannot tell from "nothing answered
 * yet":
 *
 *  * `listAnswers(...).catch(() => new Map())` in `attempts/student-page.ts`
 *    (`readPracticeData`), so a RESUMED past-paper sitting opened with every
 *    question blank. The player writes a tap straight back, so the blanks
 *    would land on top of what was stored.
 *  * the same line in `practice/student-page.ts` (`readMockPracticeData`),
 *    with the same effect on a resumed MOCK sitting.
 *
 * Both readers are PAGE readers and not routes, so the fix is not a throw: it
 * is the `readFailed` state both play pages already draw as `start.failed`,
 * which is the "Could not start" line with the button still there to tap again
 * (`app/(student)/t/[teacherId]/papers/[paperId]/play/page.tsx` line 64 and
 * `.../mocks/[testId]/play/page.tsx` line 119, both of which read
 * `attempt === null && readFailed`). So the sitting is withheld too: a player
 * drawn from an unread answer list is the bug, not the cure.
 *
 * Every test here answers with a REAL `Response` carrying status 500, never a
 * thrown Error: a thrown fetch is a network drop, and the bug lived in the
 * reply-handling path. Each failure test FAILS on the old code, because the old
 * code answered with the attempt still set and no `readFailed`.
 *
 * WHAT STAYS SOFT, and is pinned below so nobody "fixes" it:
 *
 *  * `openOrStartForPaper` / `openOrStartForTest`. Their throw is also how
 *    Postgres refuses the INSERT for a locked test
 *    (`attempts_mock_needs_access`) or an archived one
 *    (`attempts_no_new_on_archived`), so swallowing it to null is what lets
 *    the pages say "locked" and "archived" at all.
 *  * a real "nothing answered yet": PostgREST answers 200 with an empty list,
 *    so an empty list never needs a status to say it and must still read as
 *    empty, with the sitting intact.
 *
 * No real network call and no key: the env is stubbed and every reply is built
 * here (web/CLAUDE.md).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import { readPracticeData } from '@/lib/attempts/student-page';
import { readMockPracticeData } from '@/lib/practice/student-page';

const STUDENT = '11111111-1111-4111-8111-111111111111';
const PAPER = '22222222-2222-4222-8222-222222222222';
const TEST = '33333333-3333-4333-8333-333333333333';
const ATTEMPT = '55555555-5555-4555-8555-555555555555';

const SESSION: AuthSession = {
  accessToken: 'student-token',
  refreshToken: 'refresh',
  userId: STUDENT,
  role: 'student',
};

/** A REAL reply, which is the whole point: not a thrown Error. */
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** One open PRACTICE sitting on a past paper, as PostgREST hands it over. */
const PAPER_ROW = {
  id: ATTEMPT,
  user_id: STUDENT,
  paper_id: PAPER,
  test_id: null,
  mode: 'practice',
  topic_id: null,
  deadline_at: null,
  submitted_at: null,
  score: null,
};

/** The same sitting on a mock TEST, which is what the mock player resumes. */
const TEST_ROW = { ...PAPER_ROW, paper_id: null, test_id: TEST };

/**
 * A `fetch` that routes by table. `attempt_answers?` is checked FIRST: it
 * would otherwise never be reached, since only the question mark keeps
 * `attempts?` from being its prefix. Every other table answers 200 with an
 * empty list, which is what the soft reads around the sitting expect.
 */
function routed(reply: {
  attempts?: (init?: RequestInit) => Response;
  answers?: () => Response;
}): typeof fetch {
  return vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/rest/v1/attempt_answers?')) return (reply.answers ?? (() => json([])))();
    if (url.includes('/rest/v1/attempts?')) return (reply.attempts ?? (() => json([])))(init);
    return json([]);
  }) as unknown as typeof fetch;
}

/** The open-sitting GET answers with one row, so both readers RESUME. */
function resumed(row: unknown) {
  return () => json([row]);
}

/** The resume GET finds nothing and the INSERT is refused: a locked parent. */
function refusedInsert(init?: RequestInit) {
  return init?.method === 'POST' ? json({ message: 'denied' }, 403) : json([]);
}

function stubEnv() {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key');
}

function unstub() {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
}

const MOCK_OPTIONS = { mode: 'practice' as const, topicId: null, langMode: 'en' as const };

describe('readPracticeData: a failed answer read never opens a blank resumed sitting', () => {
  beforeEach(stubEnv);
  afterEach(unstub);

  it('reports readFailed and withholds the sitting on a 500 from listAnswers', async () => {
    vi.stubGlobal(
      'fetch',
      routed({ attempts: resumed(PAPER_ROW), answers: () => json({ message: 'boom' }, 500) }),
    );

    const data = await readPracticeData(SESSION, PAPER, 'practice', { start: true });

    // Exactly what the play page reads as `start.failed` with Retry.
    expect(data.attempt).toBeNull();
    expect(data.readFailed).toBe(true);
    expect(data.answers).toEqual([]);
  });

  it('keeps a sitting with nothing answered yet as an empty answer list', async () => {
    vi.stubGlobal('fetch', routed({ attempts: resumed(PAPER_ROW), answers: () => json([]) }));

    const data = await readPracticeData(SESSION, PAPER, 'practice', { start: true });

    expect(data.attempt?.id).toBe(ATTEMPT);
    expect(data.answers).toEqual([]);
    expect(data.readFailed).toBeUndefined();
  });

  it('hands over the answers that are stored, unchanged', async () => {
    vi.stubGlobal(
      'fetch',
      routed({
        attempts: resumed(PAPER_ROW),
        answers: () =>
          json([{ question_id: PAPER, chosen_idx: 2, is_correct: true, marked: false }]),
      }),
    );

    const data = await readPracticeData(SESSION, PAPER, 'practice', { start: true });

    expect(data.attempt?.id).toBe(ATTEMPT);
    expect(data.answers).toEqual([[PAPER, { chosenIdx: 2, isCorrect: true, marked: false }]]);
  });

  it('still swallows openOrStartForPaper, which is how a refused insert says so', async () => {
    vi.stubGlobal('fetch', routed({ attempts: refusedInsert }));

    const data = await readPracticeData(SESSION, PAPER, 'practice', { start: true });

    expect(data.attempt).toBeNull();
    expect(data.readFailed).toBeUndefined();
  });
});

describe('readMockPracticeData: a failed answer read never opens a blank resumed sitting', () => {
  beforeEach(stubEnv);
  afterEach(unstub);

  it('reports readFailed and withholds the sitting on a 500 from listAnswers', async () => {
    vi.stubGlobal(
      'fetch',
      routed({ attempts: resumed(TEST_ROW), answers: () => json({ message: 'boom' }, 500) }),
    );

    const data = await readMockPracticeData(SESSION, TEST, { ...MOCK_OPTIONS, start: true });

    expect(data.attempt).toBeNull();
    expect(data.readFailed).toBe(true);
    expect(data.answers).toEqual([]);
    // The page still has numbers to draw with: an error state is not an empty
    // marking scheme.
    expect(data.marking.marksCorrect).toBeGreaterThan(0);
    expect(data.examOpen).toBe(false);
  });

  it('does not say "archived", which would hide the read error', async () => {
    vi.stubGlobal(
      'fetch',
      routed({ attempts: resumed(TEST_ROW), answers: () => json({ message: 'boom' }, 500) }),
    );

    const data = await readMockPracticeData(SESSION, TEST, { ...MOCK_OPTIONS, start: true });

    // The play page checks `archived` BEFORE `readFailed`, so a truthy
    // `archived` here would draw "This test is archived" over a 500.
    expect(data.archived).toBeFalsy();
  });

  it('keeps a sitting with nothing answered yet as an empty answer list', async () => {
    vi.stubGlobal('fetch', routed({ attempts: resumed(TEST_ROW), answers: () => json([]) }));

    const data = await readMockPracticeData(SESSION, TEST, { ...MOCK_OPTIONS, start: true });

    expect(data.attempt?.id).toBe(ATTEMPT);
    expect(data.answers).toEqual([]);
    expect(data.readFailed).toBeUndefined();
  });

  it('still swallows openOrStartForTest, which is how a locked test says so', async () => {
    vi.stubGlobal('fetch', routed({ attempts: refusedInsert }));

    const data = await readMockPracticeData(SESSION, TEST, { ...MOCK_OPTIONS, start: true });

    expect(data.attempt).toBeNull();
    expect(data.readFailed).toBeUndefined();
  });
});
