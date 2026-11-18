/**
 * The due list behind the Home "Today" card (issue 75-today-card).
 *
 * Definition of done: Home shows "N questions due" (AT MOST 10), and "You are
 * all caught up" when nothing is due. So this reader has to get three things
 * right: own rows only (RLS does that, the token is the student's own), DUE
 * only, and a cap of 10.
 *
 * `fetch` is injected, so nothing here touches the network and no real key
 * exists in the suite (web/CLAUDE.md).
 */
import { describe, expect, it, vi } from 'vitest';
import { DUE_CAP, caughtUpHref, dueToday, readDueTodayResult } from '../due-today';
import type { AuthSession } from '@/lib/auth/types';
import type { SavedItem } from '../types';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
};

const STUDENT = '11111111-1111-4111-8111-111111111111';
const TEACHER = '22222222-2222-4222-8222-222222222222';

const SESSION = { userId: STUDENT, accessToken: 'student.token' } as AuthSession;

/** "Now" for every case below. All judging is against this instant. */
const NOW = new Date('2026-11-18T09:00:00.000Z');
const YESTERDAY = '2026-11-17T18:30:00.000Z';
const TOMORROW = '2026-11-19T18:30:00.000Z';

function question(n: number): string {
  return `33333333-3333-4333-8333-${String(100000000000 + n)}`;
}

/** One `saved_questions` row as PostgREST hands it over, question embedded. */
function row(n: number, extra: Record<string, unknown> = {}) {
  return {
    question_id: question(n),
    tag: 'wrong',
    created_at: '2026-11-01T00:00:00Z',
    due_at: YESTERDAY,
    interval_days: 1,
    repetitions: 0,
    questions: {
      teacher_id: TEACHER,
      paper_id: '55555555-5555-4555-8555-555555555555',
      test_id: null,
      number: n,
      stem: `Question ${n}`,
      options: ['a', 'b', 'c', 'd'],
    },
    ...extra,
  };
}

function always(body: unknown, status = 200) {
  return vi.fn(
    async () => new Response(JSON.stringify(body), { status }),
  ) as unknown as typeof fetch;
}

function read(body: unknown, status = 200) {
  return readDueTodayResult(SESSION, { env: ENV, fetchImpl: always(body, status), now: NOW });
}

function item(values: Partial<SavedItem> & { questionId: string }): SavedItem {
  return {
    tag: 'wrong',
    createdAt: '2026-11-01T00:00:00Z',
    dueAt: YESTERDAY,
    intervalDays: 1,
    repetitions: 0,
    teacherId: TEACHER,
    paperId: '55555555-5555-4555-8555-555555555555',
    testId: null,
    number: 1,
    stem: 'Which house is the Council of States?',
    options: ['Lok Sabha', 'Rajya Sabha', 'Both houses', 'Neither house'],
    ...values,
  };
}

describe('readDueTodayResult', () => {
  it('NONE DUE: an empty saved list is an OK read with a count of 0', async () => {
    const result = await read([]);

    expect(result).toEqual({ ok: true, data: { count: 0, items: [] } });
  });

  it('NONE DUE: a wrong question due tomorrow does not count', async () => {
    const result = await read([row(1, { due_at: TOMORROW, interval_days: 3 })]);

    expect(result.ok && result.data.count).toBe(0);
  });

  it('NONE DUE: a Marked row has no schedule, so it is never due', async () => {
    const result = await read([row(1, { tag: 'marked', due_at: null, interval_days: null })]);

    expect(result.ok && result.data.count).toBe(0);
  });

  it('3 DUE: counts them and carries the 3 questions', async () => {
    const result = await read([row(1), row(2), row(3)]);

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected an ok read');
    expect(result.data.count).toBe(3);
    expect(result.data.items.map((one) => one.number)).toEqual([1, 2, 3]);
  });

  it('25 DUE: the number AND the list stop at 10', async () => {
    const rows = Array.from({ length: 25 }, (_, i) => row(i + 1));

    const result = await read(rows);

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected an ok read');
    expect(result.data.count).toBe(10);
    expect(result.data.count).toBe(DUE_CAP);
    expect(result.data.items).toHaveLength(10);
  });

  it('a 400 is a FAILED read, never a caught-up card', async () => {
    expect(await read({ message: 'bad request' }, 400)).toEqual({ ok: false });
  });

  it('a thrown request is a FAILED read', async () => {
    const thrower = vi.fn(async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;

    expect(
      await readDueTodayResult(SESSION, { env: ENV, fetchImpl: thrower, now: NOW }),
    ).toEqual({ ok: false });
  });

  it('signed out reads NOTHING and is an OK empty count', async () => {
    const fetchImpl = always([]);

    expect(await readDueTodayResult(null, { env: ENV, fetchImpl, now: NOW })).toEqual({
      ok: true,
      data: { count: 0, items: [] },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('reads with the student OWN token, so Postgres returns their rows only', async () => {
    const fetchImpl = always([]);
    await readDueTodayResult(SESSION, { env: ENV, fetchImpl, now: NOW });

    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toContain('/rest/v1/saved_questions');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer student.token');
    expect(init.method).toBe('GET');
  });
});

describe('dueToday, the pure part', () => {
  it('puts the longest overdue first', () => {
    const older = item({ questionId: question(1), number: 1, dueAt: '2026-11-10T18:30:00.000Z' });
    const newer = item({ questionId: question(2), number: 2, dueAt: YESTERDAY });

    expect(dueToday([newer, older], NOW).items.map((one) => one.number)).toEqual([1, 2]);
  });

  it('drops a row with no due date at all', () => {
    expect(dueToday([item({ questionId: question(1), dueAt: null })], NOW).count).toBe(0);
  });
});

describe('caughtUpHref', () => {
  it('goes to the ONE followed teacher mock tests', () => {
    expect(caughtUpHref([{ userId: TEACHER }])).toBe(`/t/${TEACHER}/mocks`);
  });

  it('goes to the Practice hub when several teachers are followed', () => {
    expect(caughtUpHref([{ userId: TEACHER }, { userId: STUDENT }])).toBe('/practice');
  });

  it('goes to Teachers when the student follows nobody: there is no teacher yet', () => {
    expect(caughtUpHref([])).toBe('/teachers');
  });
});
