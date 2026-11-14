/**
 * A review read that FAILED is not "nothing to review"
 * (ticket 57d-review-page-read-error-and-topic).
 *
 * 57b wired both review pages as `readAttemptReview(...).catch(() => null)`,
 * and the Supabase driver under it ends every call in `if (!res.ok) return
 * null`. So an expired token (401), a dropped connection and a student who has
 * genuinely never sat the paper all arrived at the screen as the same null, and
 * the screen said the friendly thing: "Nothing to review yet." That is issue
 * 54's bug again, on the one screen 54 did not cover.
 *
 * `readAttemptReviewResult()` is the fix, and it is 54a's shape, not a new one:
 * the read runs behind `readWithProbe`, which hands the Supabase driver a
 * `fetch` stand-in that remembers any non-ok status. The driver keeps failing
 * soft, and the reader still answers `{ ok: false }`.
 *
 * THE ONE THING THAT MUST NOT BECOME AN ERROR is the 0030 / 0037 key lock.
 * `question_keys()` and `question_explanations()` both answer 403 while the
 * student has an open exam sitting of the same test (F-E5). That is a STATE the
 * screen already draws ("the key is locked"), so those two reads are made with
 * the plain fetch and are invisible to the probe. The last test here is that
 * rule, and it is the reason the probe is not simply wrapped around everything.
 *
 * Nothing here touches the network: `fetchImpl` is a fake, so no real key
 * exists in the suite (web/CLAUDE.md). The reader over real Postgres is proved
 * in `web/test/attempt-review.test.ts`.
 */
import { describe, expect, it, vi } from 'vitest';
import { readAttemptReviewResult } from '@/lib/attempts/review';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://polity.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon.key',
};

const TEST = '66666666-6666-4666-8666-666666666666';
const TOPIC = '77777777-7777-4777-8777-777777777777';
const ATTEMPT = '11111111-1111-4111-8111-111111111111';
const STUDENT = '22222222-2222-4222-8222-222222222222';
const QUESTION = 'aaaaaaaa-0000-4000-8000-000000000001';

/** One submitted practice sitting of ONE TOPIC of a mock test. */
const ATTEMPT_ROW = {
  id: ATTEMPT,
  user_id: STUDENT,
  paper_id: null,
  test_id: TEST,
  mode: 'practice',
  topic_id: TOPIC,
  started_at: '2026-06-01T10:00:00Z',
  deadline_at: null,
  submitted_at: '2026-06-01T10:12:34Z',
  score: 1,
};

const QUESTION_ROW = {
  id: QUESTION,
  number: 1,
  stem: 'Who elects the President of India?',
  options: [
    'Lok Sabha only',
    'Rajya Sabha only',
    'Both Houses and the Assemblies',
    'The Supreme Court',
  ],
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/**
 * A fake Supabase REST, one reply per path. `over` replaces the reply for any
 * path whose name it contains, which is how each test breaks exactly one read.
 */
function fakeFetch(over: Record<string, () => Response | Promise<Response>> = {}) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    for (const [part, reply] of Object.entries(over)) {
      if (url.includes(part)) return reply();
    }
    if (url.includes('/rpc/question_keys')) {
      return json([{ question_id: QUESTION, correct_idx: 2 }]);
    }
    if (url.includes('/rpc/question_explanations')) {
      return json([{ question_id: QUESTION, teacher_explanation: 'Both Houses vote.' }]);
    }
    if (url.includes('/rest/v1/attempt_answers')) return json([]);
    if (url.includes('/rest/v1/questions')) return json([QUESTION_ROW]);
    if (url.includes('/rest/v1/attempts')) return json([ATTEMPT_ROW]);
    throw new Error(`unexpected url: ${url}`);
  }) as unknown as typeof fetch;
}

function read(fetchImpl: typeof fetch) {
  return readAttemptReviewResult(
    { accessToken: 'student.access.token', env: ENV, fetchImpl },
    { testId: TEST },
  );
}

describe('readAttemptReviewResult', () => {
  it('reads the sitting and reports the read as OK', async () => {
    const got = await read(fakeFetch());

    expect(got.ok).toBe(true);
    if (!got.ok) return;
    expect(got.data?.attemptId).toBe(ATTEMPT);
    expect(got.data?.total).toBe(1);
  });

  it('carries the TOPIC of the sitting, so Retake can keep it', async () => {
    const got = await read(fakeFetch());

    expect(got.ok).toBe(true);
    if (!got.ok) return;
    expect(got.data?.topicId).toBe(TOPIC);
  });

  it('reports a FAILED read, not an empty one, when the token is expired', async () => {
    // The exact defect: a 401 used to come back as null, and the page said
    // "nothing to review" to a student with a finished sitting.
    const got = await read(fakeFetch({ '/rest/v1/attempts': () => json({}, 401) }));

    expect(got.ok).toBe(false);
  });

  it('reports a FAILED read when the request throws', async () => {
    const got = await read(
      fakeFetch({
        '/rest/v1/attempts': () => {
          throw new Error('fetch failed');
        },
      }),
    );

    expect(got.ok).toBe(false);
  });

  it('reports a FAILED read when a read AFTER the sitting breaks', async () => {
    const got = await read(fakeFetch({ '/rest/v1/questions': () => json({}, 500) }));

    expect(got.ok).toBe(false);
  });

  it('is an OK EMPTY read when there is no submitted sitting', async () => {
    const got = await read(fakeFetch({ '/rest/v1/attempts': () => json([]) }));

    expect(got).toEqual({ ok: true, data: null });
  });

  it('is an OK read when Supabase is not set up at all', async () => {
    const got = await readAttemptReviewResult(
      { accessToken: 'student.access.token', env: {}, fetchImpl: fakeFetch() },
      { testId: TEST },
    );

    // No URL is no request, so nothing failed: the screen keeps its empty
    // state, as every other student reader does with no environment.
    expect(got).toEqual({ ok: true, data: null });
  });

  it('keeps the KEY LOCK a state and not an error (0030, 0037, F-E5)', async () => {
    // Both definer functions answer 403 while an exam of the same test is
    // open. The screen says the key is locked; it must not say the read broke.
    const got = await read(
      fakeFetch({
        '/rpc/question_keys': () => json({ message: 'insufficient_privilege' }, 403),
        '/rpc/question_explanations': () => json({ message: 'insufficient_privilege' }, 403),
      }),
    );

    expect(got.ok).toBe(true);
    if (!got.ok) return;
    expect(got.data?.questions[0]?.right).toBeNull();
    expect(got.data?.questions[0]?.explanation).toBeNull();
  });
});
