/**
 * The "Your progress" reader (issue 70b-progress-in-me).
 *
 * `fetch` is injected, so nothing here touches the network and no real key
 * exists in the suite (web/CLAUDE.md). The rows this file feeds in have the
 * exact shape `public.student_progress()` returns over PostgREST: a ONE-ROW
 * array, every number an integer, `activity` a 14 element jsonb array with the
 * oldest India day first (0073_student_progress.sql, issue 70a).
 */
import { describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import {
  ACTIVITY_DAYS,
  mapProgressRow,
  readStudentProgress,
  readStudentProgressResult,
} from '../student-page';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
};

const SESSION = { userId: 'u', accessToken: 'student.token' } as AuthSession;

/** 14 India days, oldest first, exactly as the jsonb arrives. */
function strip(counts: readonly number[]): { day: string; answered: number }[] {
  return counts.map((answered, index) => ({
    day: `2026-11-${String(5 + index).padStart(2, '0')}`,
    answered,
  }));
}

const ZEROS = strip(Array.from({ length: ACTIVITY_DAYS }, () => 0));

function row(over: Record<string, unknown> = {}) {
  return {
    tests_taken: 4,
    answers_given: 120,
    answers_right: 90,
    accuracy_percent: 75,
    current_streak: 3,
    activity: strip([0, 0, 2, 5, 0, 0, 9, 12, 0, 0, 0, 4, 7, 1]),
    ...over,
  };
}

function answers(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

describe('mapProgressRow', () => {
  it('maps the one row the function returns, strip and all', () => {
    expect(mapProgressRow(row())).toEqual({
      testsTaken: 4,
      answersGiven: 120,
      answersRight: 90,
      accuracyPercent: 75,
      currentStreak: 3,
      activity: strip([0, 0, 2, 5, 0, 0, 9, 12, 0, 0, 0, 4, 7, 1]),
    });
  });

  it('maps a brand new student as real zeros and 14 zero days', () => {
    const empty = mapProgressRow(
      row({
        tests_taken: 0,
        answers_given: 0,
        answers_right: 0,
        accuracy_percent: 0,
        current_streak: 0,
        activity: ZEROS,
      }),
    );
    expect(empty?.answersGiven).toBe(0);
    expect(empty?.accuracyPercent).toBe(0);
    expect(empty?.activity).toHaveLength(ACTIVITY_DAYS);
    expect(empty?.activity.every((one) => one.answered === 0)).toBe(true);
  });

  it('accepts a count that arrives as a numeric string, the way a bigint does', () => {
    const read = mapProgressRow(row({ tests_taken: '4', answers_given: '120' }));
    expect(read?.testsTaken).toBe(4);
    expect(read?.answersGiven).toBe(120);
  });

  it('is null for anything that is not a readable row', () => {
    expect(mapProgressRow(null)).toBeNull();
    expect(mapProgressRow('nope')).toBeNull();
    expect(mapProgressRow([])).toBeNull();
    expect(mapProgressRow({})).toBeNull();
    // One missing number is an unreadable row, never a quiet 0.
    expect(mapProgressRow(row({ current_streak: null }))).toBeNull();
    expect(mapProgressRow(row({ accuracy_percent: 'lots' }))).toBeNull();
    // A strip that is not an array of days cannot be drawn.
    expect(mapProgressRow(row({ activity: null }))).toBeNull();
    expect(mapProgressRow(row({ activity: [{ day: '2026-11-05' }] }))).toBeNull();
    expect(mapProgressRow(row({ activity: [{ day: 5, answered: 1 }] }))).toBeNull();
  });
});

describe('readStudentProgress', () => {
  it('calls the function with the student own token and nothing else', async () => {
    const fetchImpl = answers([row()]);

    const read = await readStudentProgress(SESSION, { env: ENV, fetchImpl });
    expect(read?.testsTaken).toBe(4);
    expect(read?.activity).toHaveLength(ACTIVITY_DAYS);

    const call = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(call[0])).toBe('https://project.supabase.co/rest/v1/rpc/student_progress');
    const init = call[1] as RequestInit;
    expect(init.method).toBe('POST');
    // No argument: the function answers for the CALLER and takes no user id,
    // so there is nothing a request could point at somebody else (70a).
    expect(init.body).toBe('{}');
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer student.token');
    expect(headers.apikey).toBe('anon-key');
  });

  it('is null with no session, and never calls fetch', async () => {
    const fetchImpl = answers([row()]);
    expect(await readStudentProgress(null, { env: ENV, fetchImpl })).toBeNull();
    expect(fetchImpl as unknown as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it('THROWS on an HTTP error, so a broken read is never shown as zeros', async () => {
    await expect(
      readStudentProgress(SESSION, { env: ENV, fetchImpl: answers({ message: 'boom' }, 500) }),
    ).rejects.toThrow(/500/);
  });

  it('THROWS on no row at all: the function always returns one', async () => {
    await expect(
      readStudentProgress(SESSION, { env: ENV, fetchImpl: answers([]) }),
    ).rejects.toThrow(/student progress/i);
  });

  it('throws when Supabase is not configured', async () => {
    await expect(readStudentProgress(SESSION, { env: {}, fetchImpl: answers([row()]) })).rejects.toThrow(
      /not configured/,
    );
  });
});

describe('readStudentProgressResult', () => {
  it('is an ok read with the numbers when the call works', async () => {
    const read = await readStudentProgressResult(SESSION, { env: ENV, fetchImpl: answers([row()]) });
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.data?.currentStreak).toBe(3);
  });

  it('is a FAILED read on HTTP 500, so the page shows Retry and not zeros', async () => {
    const read = await readStudentProgressResult(SESSION, {
      env: ENV,
      fetchImpl: answers({ message: 'boom' }, 500),
    });
    expect(read.ok).toBe(false);
  });

  it('is an ok read with null for a signed-out visitor: there is no progress to show', async () => {
    const read = await readStudentProgressResult(null, { env: ENV, fetchImpl: answers([row()]) });
    expect(read).toEqual({ ok: true, data: null });
  });
});
