/**
 * The Start action of practice and past-paper play
 * (ticket 59-start-screen-and-submit-confirm).
 *
 *  * A page view (the `create: false` reads) creates NO attempts row.
 *  * `POST /api/attempts/start` creates exactly one; a second Start resumes
 *    the SAME row and hands back what is already answered.
 *  * Only practice starts here. An exam sitting has a clock and its own route.
 *
 * Fake clients only: no network call and no key (web/CLAUDE.md).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import { handleStartAttempt } from '../attempts-route';
import { readAttemptStart, type Attempt, type AttemptAnswer, type AttemptsClient } from '../types';
import { createSupabaseAttemptsClient } from '../supabase-attempts-client';

const STUDENT = '33333333-3333-4333-8333-333333333333';
const TEST = '44444444-4444-4444-8444-444444444444';
const PAPER = '55555555-5555-4555-8555-555555555555';
const TOPIC = '66666666-6666-4666-8666-666666666666';

const SESSION: AuthSession = {
  userId: STUDENT,
  accessToken: 'student-token',
  refreshToken: 'student-refresh',
  role: 'student',
};

const rows: Attempt[] = [];
let opened = 0;

function fakeClient(over: Partial<AttemptsClient> = {}): AttemptsClient {
  const open = async () => {
    opened += 1;
    if (rows.length === 0) {
      rows.push({
        id: 'att-1',
        userId: STUDENT,
        paperId: null,
        testId: TEST,
        mode: 'practice',
        topicId: null,
        deadlineAt: null,
        submittedAt: null,
        score: null,
      });
    }
    return rows[0];
  };
  return {
    isConfigured: () => true,
    openOrStartForPaper: open,
    openOrStartForTest: open,
    listAnswers: async () =>
      new Map<string, AttemptAnswer>([['q1', { chosenIdx: 2, isCorrect: true, marked: false }]]),
    saveAnswer: async () => {},
    submit: async () => {},
    ...over,
  };
}

beforeEach(() => {
  rows.length = 0;
  opened = 0;
});

describe('readAttemptStart', () => {
  it('reads a test start, a paper start and a topic', () => {
    expect(readAttemptStart({ testId: TEST })).toEqual({
      testId: TEST,
      paperId: null,
      topicId: null,
    });
    expect(readAttemptStart({ paperId: PAPER })).toEqual({
      testId: null,
      paperId: PAPER,
      topicId: null,
    });
    expect(readAttemptStart({ testId: TEST, topicId: TOPIC })?.topicId).toBe(TOPIC);
  });

  it('refuses both parents, neither parent, a bad id and an exam mode', () => {
    expect(readAttemptStart({ testId: TEST, paperId: PAPER })).toBeNull();
    expect(readAttemptStart({})).toBeNull();
    expect(readAttemptStart({ testId: 'nope' })).toBeNull();
    expect(readAttemptStart({ testId: TEST, mode: 'exam' })).toBeNull();
    expect(readAttemptStart(null)).toBeNull();
  });
});

describe('handleStartAttempt', () => {
  it('creates exactly one sitting and hands back the answers so far', async () => {
    const reply = await handleStartAttempt({
      body: { testId: TEST },
      session: SESSION,
      client: fakeClient(),
    });

    expect(reply.status).toBe(200);
    expect(rows).toHaveLength(1);
    expect(reply.body).toMatchObject({
      attempt: { id: 'att-1' },
      answers: [['q1', { chosenIdx: 2 }]],
    });
  });

  it('a second Start resumes the same row', async () => {
    const client = fakeClient();
    const first = await handleStartAttempt({ body: { testId: TEST }, session: SESSION, client });
    const second = await handleStartAttempt({ body: { testId: TEST }, session: SESSION, client });

    expect(rows).toHaveLength(1);
    expect(opened).toBe(2);
    expect((second.body as { attempt: Attempt }).attempt.id).toBe(
      (first.body as { attempt: Attempt }).attempt.id,
    );
  });

  it('starts a paper through the paper call', async () => {
    const forPaper = vi.fn(async () => ({ id: 'att-p' }) as Attempt);
    const reply = await handleStartAttempt({
      body: { paperId: PAPER },
      session: SESSION,
      client: fakeClient({ openOrStartForPaper: forPaper }),
    });

    expect(reply.status).toBe(200);
    expect(forPaper).toHaveBeenCalledWith({ paperId: PAPER, mode: 'practice', topicId: null });
  });

  it('answers 401 without a session, 503 unconfigured, 400 for a bad body', async () => {
    const client = fakeClient();
    expect((await handleStartAttempt({ body: { testId: TEST }, session: null, client })).status).toBe(
      401,
    );
    expect(
      (
        await handleStartAttempt({
          body: { testId: TEST },
          session: SESSION,
          client: fakeClient({ isConfigured: () => false }),
        })
      ).status,
    ).toBe(503);
    expect((await handleStartAttempt({ body: {}, session: SESSION, client })).status).toBe(400);
    expect(rows).toHaveLength(0);
  });

  it('a refused insert (locked or archived) is a fixed 502 word, no policy name', async () => {
    const reply = await handleStartAttempt({
      body: { testId: TEST },
      session: SESSION,
      client: fakeClient({
        openOrStartForTest: async () => {
          throw new Error('new row violates row-level security policy "attempts_mock_needs_access"');
        },
      }),
    });

    expect(reply.status).toBe(502);
    expect(JSON.stringify(reply.body)).not.toContain('attempts_mock_needs_access');
  });
});

describe('findOpenForTest / findOpenForPaper (read only)', () => {
  const ENV = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
  };

  function row() {
    return {
      id: 'att-9',
      user_id: STUDENT,
      paper_id: null,
      test_id: TEST,
      mode: 'practice',
      topic_id: null,
      deadline_at: null,
      submitted_at: null,
      score: null,
    };
  }

  it('reads the open sitting with one GET and never inserts', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify([row()]), { status: 200 }),
    );
    const client = createSupabaseAttemptsClient({
      accessToken: 't',
      userId: STUDENT,
      env: ENV,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const open = await client.findOpenForTest?.({ testId: TEST, mode: 'practice', topicId: null });

    expect(open?.id).toBe('att-9');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].method).toBe('GET');
  });

  it('returns null with no insert when nothing is open, for a paper too', async () => {
    const fetchImpl = vi.fn(async () => new Response('[]', { status: 200 }));
    const client = createSupabaseAttemptsClient({
      accessToken: 't',
      userId: STUDENT,
      env: ENV,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(await client.findOpenForPaper?.({ paperId: PAPER, mode: 'practice' })).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].method).toBe('GET');
  });
});
