/**
 * Issue 74-spaced-repetition: the server client moves a saved question's
 * schedule, and the list reads it back.
 *
 * No real network call and no real key: `fetch` is injected, the env is dummy.
 */
import { describe, expect, it, vi } from 'vitest';
import { createSupabaseSavedClient } from '../supabase-saved-client';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://proj.supabase.test/',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
};
const ACCESS_TOKEN = 'caller.access.token';
const STUDENT = '11111111-1111-4111-8111-111111111111';
const QUESTION = '22222222-2222-4222-8222-222222222221';
const TEACHER = '44444444-4444-4444-8444-444444444444';
const PAPER = '55555555-5555-4555-8555-555555555555';

/** Monday 16 Nov 2026, 10:00 India time. */
const NOW = new Date('2026-11-16T10:00:00+05:30');
const TOMORROW = new Date('2026-11-17T00:00:00+05:30').toISOString();

interface Call {
  url: string;
  init: RequestInit;
}

function fakeFetch(replies: { status?: number; body?: unknown }[] = []) {
  const calls: Call[] = [];
  const queue = [...replies];
  const fn = vi.fn(async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    const next = queue.shift() ?? { status: 200, body: null };
    return new Response(next.body === undefined ? null : JSON.stringify(next.body), {
      status: next.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

function client(fetchImpl: typeof fetch) {
  return createSupabaseSavedClient({
    accessToken: ACCESS_TOKEN,
    userId: STUDENT,
    env: ENV,
    fetchImpl,
    now: () => NOW,
  });
}

function headers(call: Call): Record<string, string> {
  return (call.init.headers ?? {}) as Record<string, string>;
}

describe('review', () => {
  it('a right answer reads the row, then moves it 1 day to 3 days', async () => {
    const { fn, calls } = fakeFetch([
      { status: 200, body: [{ interval_days: 1, repetitions: 0 }] },
      { status: 204 },
    ]);
    await client(fn).review(QUESTION, true);

    expect(calls).toHaveLength(2);
    expect(calls[0].init.method).toBe('GET');
    expect(calls[0].url).toContain('select=interval_days,repetitions');
    expect(calls[0].url).toContain('user_id=eq.' + STUDENT);
    expect(calls[0].url).toContain('question_id=eq.' + QUESTION);
    expect(calls[0].url).toContain('tag=eq.wrong');
    expect(calls[1].init.method).toBe('PATCH');
    expect(JSON.parse(String(calls[1].init.body))).toEqual({
      due_at: new Date('2026-11-19T00:00:00+05:30').toISOString(),
      interval_days: 3,
      repetitions: 1,
    });
  });

  it('the next right answer moves 3 days to 7 days', async () => {
    const { fn, calls } = fakeFetch([
      { status: 200, body: [{ interval_days: 3, repetitions: 1 }] },
      { status: 204 },
    ]);
    await client(fn).review(QUESTION, true);
    expect(JSON.parse(String(calls[1].init.body))).toMatchObject({
      interval_days: 7,
      repetitions: 2,
    });
  });

  it('a wrong answer resets to 1 day and needs no read', async () => {
    const { fn, calls } = fakeFetch([{ status: 204 }]);
    await client(fn).review(QUESTION, false);

    expect(calls).toHaveLength(1);
    expect(calls[0].init.method).toBe('PATCH');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      due_at: TOMORROW,
      interval_days: 1,
      repetitions: 0,
    });
  });

  it('a right answer on a question that is not in Saved writes nothing', async () => {
    const { fn, calls } = fakeFetch([{ status: 200, body: [] }]);
    await client(fn).review(QUESTION, true);
    expect(calls).toHaveLength(1);
  });

  it('a row with no schedule yet is treated as the first step', async () => {
    const { fn, calls } = fakeFetch([
      { status: 200, body: [{ interval_days: null, repetitions: 0 }] },
      { status: 204 },
    ]);
    await client(fn).review(QUESTION, true);
    expect(JSON.parse(String(calls[1].init.body))).toMatchObject({ interval_days: 3 });
  });

  it('carries the caller token, never a service role', async () => {
    const { fn, calls } = fakeFetch([{ status: 204 }]);
    await client(fn).review(QUESTION, false);
    expect(headers(calls[0]).authorization).toBe('Bearer ' + ACCESS_TOKEN);
    expect(headers(calls[0]).apikey).toBe('test-anon-key');
  });

  it('refuses a question id that is not a uuid before any request', async () => {
    const { fn, calls } = fakeFetch();
    await expect(client(fn).review('q1', true)).rejects.toThrow(/uuid/i);
    expect(calls).toHaveLength(0);
  });

  it('throws the status only when the update fails', async () => {
    const { fn } = fakeFetch([{ status: 403, body: { message: 'row-level security' } }]);
    const thrown = await client(fn)
      .review(QUESTION, false)
      .then(() => null)
      .catch((error: Error) => error.message);
    expect(thrown).toMatch(/403/);
    expect(thrown).not.toMatch(/row-level/i);
  });

  it('throws the status when the read fails, and writes nothing', async () => {
    const { fn, calls } = fakeFetch([{ status: 500 }]);
    await expect(client(fn).review(QUESTION, true)).rejects.toThrow(/500/);
    expect(calls).toHaveLength(1);
  });
});

describe('list reads the schedule', () => {
  const row = (extra: Record<string, unknown>) => ({
    question_id: QUESTION,
    tag: 'wrong',
    created_at: '2026-11-01T00:00:00Z',
    questions: {
      teacher_id: TEACHER,
      paper_id: PAPER,
      test_id: null,
      number: 4,
      stem: 'Which house?',
      options: ['a', 'b', 'c', 'd'],
    },
    ...extra,
  });

  it('asks for the three schedule columns', async () => {
    const { fn, calls } = fakeFetch([{ status: 200, body: [] }]);
    await client(fn).list();
    expect(calls[0].url).toContain('due_at,interval_days,repetitions');
  });

  it('maps them onto the item', async () => {
    const { fn } = fakeFetch([
      {
        status: 200,
        body: [row({ due_at: '2026-11-17T00:00:00+05:30', interval_days: 3, repetitions: 1 })],
      },
    ]);
    const [item] = await client(fn).list();
    expect(item.dueAt).toBe('2026-11-17T00:00:00+05:30');
    expect(item.intervalDays).toBe(3);
    expect(item.repetitions).toBe(1);
  });

  it('a row with no schedule has a null due date and 0 repetitions', async () => {
    const { fn } = fakeFetch([{ status: 200, body: [row({})] }]);
    const [item] = await client(fn).list();
    expect(item.dueAt).toBeNull();
    expect(item.intervalDays).toBeNull();
    expect(item.repetitions).toBe(0);
  });
});
