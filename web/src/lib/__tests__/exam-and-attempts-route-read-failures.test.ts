/**
 * Ticket 89a: the exam PLAYER load and the practice START route stop swallowing
 * a failed read.
 *
 * Ticket 86 made the REST clients THROW on a non-ok reply, but three callers
 * still caught the throw and handed back a value the screen cannot tell from
 * "nothing here yet":
 *
 *  * `findLatestExam(...).catch(() => null)` in `readExamLoad`, so a 401 or a
 *    500 on the sitting look-up reached the exam player as "no sitting", which
 *    the start screen draws as LOCKED ("your teacher has not set this up") with
 *    no Retry, to a student whose token had simply expired.
 *  * `listAnswers(...).catch(() => new Map())` in `readExamLoad`, so a RESUMED
 *    sitting opened with every answer blank. Worse than a page that says
 *    "could not load": the player then writes those blanks back.
 *  * the same line in `handleStartAttempt` (`attempts-route.ts`), so the
 *    practice Start reply carried an empty answer list for a sitting that
 *    already had answers stored.
 *
 * Every test here answers with a REAL `Response` carrying status 500, never a
 * thrown Error: a thrown fetch is a network drop, and the bug lived in the
 * reply-handling path. Each one FAILS on the old code.
 *
 * WHAT STAYS SOFT, and is pinned below so nobody "fixes" it:
 *
 *  * `openOrStartExam` (the POST /start path). Its throw is how a LOCKED or
 *    ARCHIVED test refuses the insert (`attempts_mock_needs_access`,
 *    `attempts_no_new_on_archived`), so swallowing it to null is what lets
 *    `readExamLoad` say "archived" and "not ready" at all.
 *  * a real "nothing found": PostgREST answers 200 with an empty list, so an
 *    empty list never needs a status to say it and must still read as empty.
 *
 * No real network call and no key: the env is stubbed and every reply is built
 * here (web/CLAUDE.md).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import { handleStartAttempt } from '@/lib/attempts/attempts-route';
import { createSupabaseAttemptsClient } from '@/lib/attempts/supabase-attempts-client';
import { handleExamLoad } from '@/lib/exam/exam-route';
import { readExamLoad } from '@/lib/exam/student-page';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
};

const STUDENT = '11111111-1111-4111-8111-111111111111';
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

/** One open EXAM sitting, as PostgREST hands it over. */
const OPEN_ROW = {
  id: ATTEMPT,
  user_id: STUDENT,
  paper_id: null,
  test_id: TEST,
  mode: 'exam',
  topic_id: null,
  deadline_at: '2026-12-01T12:00:00Z',
  submitted_at: null,
  score: null,
};

/** The same sitting in practice mode, which is what POST /start opens. */
const PRACTICE_ROW = { ...OPEN_ROW, mode: 'practice', deadline_at: null };

/**
 * A `fetch` that routes by table. `attempt_answers?` is checked FIRST: it
 * would otherwise never be reached, since only the question mark keeps
 * `attempts?` from being its prefix.
 */
function routed(reply: { attempts?: () => Response; answers?: () => Response }): typeof fetch {
  return vi.fn(async (input: unknown) => {
    const url = String(input);
    if (url.includes('/rest/v1/attempt_answers?')) return (reply.answers ?? (() => json([])))();
    if (url.includes('/rest/v1/attempts?')) return (reply.attempts ?? (() => json([])))();
    return json([]);
  }) as unknown as typeof fetch;
}

/** `readExamLoad` behind the real route rules, which is what the player calls. */
function loadThroughRoute(start: boolean) {
  return handleExamLoad({
    testId: TEST,
    query: { mode: 'exam' },
    session: SESSION,
    langMode: 'en',
    load: (testId, options) => readExamLoad(SESSION, testId, { ...options, start }),
  });
}

function stubEnv() {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', ENV.NEXT_PUBLIC_SUPABASE_URL);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', ENV.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

function unstub() {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
}

describe('readExamLoad: a failed sitting look-up is an error, not an empty paper', () => {
  beforeEach(stubEnv);
  afterEach(unstub);

  it('throws on a 500 from findLatestExam instead of answering attempt: null', async () => {
    vi.stubGlobal('fetch', routed({ attempts: () => json({ message: 'boom' }, 500) }));

    await expect(
      readExamLoad(SESSION, TEST, { topicId: null, langMode: 'en', start: false }),
    ).rejects.toThrow('status 500');
  });

  it('reaches the player as the existing 502 error state, which offers Retry', async () => {
    vi.stubGlobal('fetch', routed({ attempts: () => json({ message: 'boom' }, 500) }));

    const reply = await loadThroughRoute(false);

    expect(reply.status).toBe(502);
    expect(reply.body).toEqual({ error: 'load failed' });
  });

  it('keeps a real "no sitting yet" as an empty payload, never an error', async () => {
    vi.stubGlobal('fetch', routed({ attempts: () => json([]) }));

    const load = await readExamLoad(SESSION, TEST, {
      topicId: null,
      langMode: 'en',
      start: false,
    });

    expect(load.attempt).toBeNull();
    expect(load.questions).toEqual([]);
  });

  it('still swallows openOrStartExam, which is how a locked test says so', async () => {
    // POST /start. The insert is refused (`attempts_mock_needs_access`), and
    // that refusal must stay the "not ready" payload the start screen reads as
    // locked, not a 502.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/rest/v1/attempts?')) {
          return init?.method === 'POST' ? json({ message: 'denied' }, 403) : json([]);
        }
        return json([]);
      }),
    );

    const load = await readExamLoad(SESSION, TEST, {
      topicId: null,
      langMode: 'en',
      start: true,
    });

    expect(load.attempt).toBeNull();
  });
});

describe('readExamLoad: a failed answer read never opens a blank resumed sitting', () => {
  beforeEach(stubEnv);
  afterEach(unstub);

  it('throws on a 500 from listAnswers instead of answering answers: []', async () => {
    vi.stubGlobal(
      'fetch',
      routed({ attempts: () => json([OPEN_ROW]), answers: () => json({ message: 'boom' }, 500) }),
    );

    await expect(
      readExamLoad(SESSION, TEST, { topicId: null, langMode: 'en', start: false }),
    ).rejects.toThrow('status 500');
  });

  it('reaches the player as the existing 502 error state', async () => {
    vi.stubGlobal(
      'fetch',
      routed({ attempts: () => json([OPEN_ROW]), answers: () => json({ message: 'boom' }, 500) }),
    );

    const reply = await loadThroughRoute(false);

    expect(reply.status).toBe(502);
    expect(reply.body).toEqual({ error: 'load failed' });
  });

  it('keeps a sitting with no answers stored as an empty answer list', async () => {
    vi.stubGlobal('fetch', routed({ attempts: () => json([OPEN_ROW]), answers: () => json([]) }));

    const load = await readExamLoad(SESSION, TEST, {
      topicId: null,
      langMode: 'en',
      start: false,
    });

    expect(load.attempt?.id).toBe(ATTEMPT);
    expect(load.answers).toEqual([]);
  });
});

describe('handleStartAttempt: a failed answer read is "start failed", not no answers', () => {
  /** The real REST client, so the 500 travels reply -> client -> route. */
  function client(fetchImpl: typeof fetch) {
    return createSupabaseAttemptsClient({
      accessToken: 'student-token',
      userId: STUDENT,
      env: ENV,
      fetchImpl,
    });
  }

  /** No open sitting, so the POST inserts one; then the answers are read. */
  function startFetch(answers: () => Response): typeof fetch {
    return vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/rest/v1/attempt_answers?')) return answers();
      if (url.includes('/rest/v1/attempts?')) {
        return init?.method === 'POST' ? json([PRACTICE_ROW]) : json([]);
      }
      return json([]);
    }) as unknown as typeof fetch;
  }

  it('answers 502 on a 500 from listAnswers', async () => {
    const reply = await handleStartAttempt({
      body: { testId: TEST },
      session: SESSION,
      client: client(startFetch(() => json({ message: 'boom' }, 500))),
    });

    expect(reply.status).toBe(502);
    expect(reply.body).toEqual({ error: 'start failed' });
  });

  it('keeps a brand new sitting with no answers as an empty list', async () => {
    const reply = await handleStartAttempt({
      body: { testId: TEST },
      session: SESSION,
      client: client(startFetch(() => json([]))),
    });

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      attempt: expect.objectContaining({ id: ATTEMPT }),
      answers: [],
    });
  });
});
