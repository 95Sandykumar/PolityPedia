/**
 * The server read behind the pre-pay facts card
 * (issue 62-prepay-card-and-my-purchases).
 *
 * `fetch` is injected, so nothing here touches the network and no real key
 * exists in the suite (web/CLAUDE.md).
 */
import { describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import { readSetFacts } from '../reader';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
};

const STUDENT = '11111111-1111-4111-8111-111111111111';
const TEACHER = '22222222-2222-4222-8222-222222222222';
const SET = '33333333-3333-4333-8333-333333333333';
const SET_B = '44444444-4444-4444-8444-444444444444';
const EXAM = 'a4000001-0000-4000-8000-000000000001';

const SESSION = { userId: STUDENT, accessToken: 'student.token' } as AuthSession;
const NOW = new Date('2026-11-16T10:00:00.000Z');

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

interface Answers {
  sets?: unknown;
  tests?: unknown;
  counts?: unknown;
  exams?: unknown;
  teacherExams?: unknown;
  status?: Partial<Record<'sets' | 'tests' | 'counts' | 'exams' | 'teacherExams', number>>;
}

/** A fetch that answers by table, and remembers every call. */
function fakeFetch(answers: Answers = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const pick = (name: keyof NonNullable<Answers['status']>, body: unknown) =>
      json(body, answers.status?.[name] ?? 200);
    if (url.includes('/rpc/mock_set_question_counts')) return pick('counts', answers.counts ?? []);
    if (url.includes('/rest/v1/mock_sets')) return pick('sets', answers.sets ?? []);
    if (url.includes('/rest/v1/mock_tests')) return pick('tests', answers.tests ?? []);
    if (url.includes('/rest/v1/exams')) return pick('exams', answers.exams ?? []);
    if (url.includes('/rest/v1/teacher_exams')) return pick('teacherExams', answers.teacherExams ?? []);
    return json({}, 404);
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const FULL: Answers = {
  sets: [{ id: SET, teacher_id: TEACHER, exam_id: EXAM, price_inr: 349 }],
  tests: [
    { set_id: SET, duration_min: 60 },
    { set_id: SET, duration_min: 120 },
  ],
  counts: [{ set_id: SET, question_count: 200 }],
  exams: [{ id: EXAM, marks_correct: 2, marks_wrong: 0, marking_unverified: true }],
  teacherExams: [{ teacher_id: TEACHER, exam_id: EXAM, next_exam_date: '2027-03-01' }],
};

function read(fetchImpl: typeof fetch, ids: string[] = [SET]) {
  return readSetFacts(SESSION, ids, { env: ENV, fetchImpl, now: NOW });
}

describe('readSetFacts', () => {
  it('builds the facts of a set from five small reads', async () => {
    const { impl } = fakeFetch(FULL);
    const result = await read(impl);

    expect(result).toEqual({
      ok: true,
      data: {
        [SET]: {
          setId: SET,
          testCount: 2,
          questionCount: 200,
          questionCountFailed: false,
          minutes: { min: 60, max: 120 },
          marking: { marksCorrect: 2, marksWrong: 0, unverified: true },
          accessUntil: '2027-03-31T00:00:00.000Z',
          priceInr: 349,
        },
      },
    });
  });

  it('carries the student token on every request and never a service key', async () => {
    const { impl, calls } = fakeFetch(FULL);
    await read(impl);

    expect(calls.length).toBeGreaterThanOrEqual(5);
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers.authorization).toBe('Bearer student.token');
      expect(headers.apikey).toBe('anon-key');
    }
  });

  it('asks for the price from the set row, the number the server will quote', async () => {
    const { impl, calls } = fakeFetch(FULL);
    await read(impl);
    const setCall = calls.find((call) => call.url.includes('/rest/v1/mock_sets'));
    expect(setCall?.url).toContain('price_inr');
    // And never a price in a request body.
    for (const call of calls) expect(String(call.init?.body ?? '')).not.toMatch(/price/i);
  });

  it('is an OK empty answer for no sets, without a single request', async () => {
    const { impl } = fakeFetch(FULL);
    const result = await read(impl, []);
    expect(result).toEqual({ ok: true, data: {} });
    expect(impl).not.toHaveBeenCalled();
  });

  it('drops an id that is not a uuid instead of putting it in a URL', async () => {
    const { impl, calls } = fakeFetch(FULL);
    await read(impl, [SET, 'x) or (1=1']);
    for (const call of calls) expect(call.url).not.toContain('1=1');
  });

  it('uses the 12 month fallback when the teacher has no exam date', async () => {
    const { impl } = fakeFetch({ ...FULL, teacherExams: [] });
    const result = await read(impl);
    expect(result.ok && result.data[SET].accessUntil).toBe('2027-11-16T10:00:00.000Z');
  });

  it('is a FAILED read when the set read answers an error, never an empty one', async () => {
    const { impl } = fakeFetch({ ...FULL, status: { sets: 500 } });
    expect(await read(impl)).toEqual({ ok: false });
  });

  it('is a FAILED read when the test read answers an error', async () => {
    const { impl } = fakeFetch({ ...FULL, status: { tests: 401 } });
    expect(await read(impl)).toEqual({ ok: false });
  });

  it('is a FAILED read when the network throws', async () => {
    const boom = vi.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await read(boom)).toEqual({ ok: false });
  });

  it('flags only the question count as failed when the count function fails', async () => {
    // The count comes from a function in migration 0062. Until it exists on a
    // database, the card still shows every other fact, and SAYS the count is
    // unavailable, rather than failing the whole card, guessing a number or
    // quietly dropping the row.
    const { impl } = fakeFetch({ ...FULL, status: { counts: 404 } });
    const result = await read(impl);
    expect(result.ok && result.data[SET].questionCount).toBeNull();
    expect(result.ok && result.data[SET].questionCountFailed).toBe(true);
    expect(result.ok && result.data[SET].testCount).toBe(2);
  });

  it('flags the count as failed when the count request throws', async () => {
    const base = fakeFetch(FULL).impl;
    const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/rpc/')) throw new Error('offline');
      return base(input, init);
    }) as unknown as typeof fetch;
    const result = await read(impl);
    expect(result.ok && result.data[SET].questionCountFailed).toBe(true);
    expect(result.ok && result.data[SET].testCount).toBe(2);
  });

  it('skips a set the student cannot read instead of inventing a card for it', async () => {
    const { impl } = fakeFetch(FULL);
    const result = await read(impl, [SET, SET_B]);
    expect(result.ok && Object.keys(result.data)).toEqual([SET]);
  });

  it('reads the marking as unknown when the exam has none', async () => {
    const { impl } = fakeFetch({
      ...FULL,
      exams: [{ id: EXAM, marks_correct: null, marks_wrong: null, marking_unverified: false }],
    });
    const result = await read(impl);
    expect(result.ok && result.data[SET].marking).toBeNull();
  });

  it('returns an OK empty answer when Supabase is not configured', async () => {
    const { impl } = fakeFetch(FULL);
    const result = await readSetFacts(SESSION, [SET], { env: {}, fetchImpl: impl, now: NOW });
    expect(result).toEqual({ ok: true, data: {} });
  });
});
