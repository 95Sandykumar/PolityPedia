/**
 * The result page of a SAVED sitting (issue 73-practise-saved-session).
 *
 * A saved sitting has no paper and no test, so "the questions of this
 * sitting" cannot come from a parent. They are the `attempt_answers` rows
 * `start_saved_session()` seeded. The reader that finishes a sitting (ticket
 * 56) must therefore find them there, and must keep reading by parent for an
 * ordinary sitting.
 */
import { describe, expect, it, vi } from 'vitest';
import { createSupabaseResultSource } from '../result';
import type { ResultAttempt } from '../types';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://proj.supabase.test/',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
};

const ATTEMPT = '66666666-6666-4666-8666-666666666666';
const STUDENT = '11111111-1111-4111-8111-111111111111';
const Q1 = '22222222-2222-4222-8222-222222222221';
const Q2 = '22222222-2222-4222-8222-222222222222';
const PAPER = '55555555-5555-4555-8555-555555555555';

function attempt(over: Partial<ResultAttempt> = {}): ResultAttempt {
  return {
    id: ATTEMPT,
    userId: STUDENT,
    paperId: null,
    testId: null,
    mode: 'practice',
    topicId: null,
    startedAt: '2026-11-16T10:00:00Z',
    deadlineAt: null,
    submittedAt: '2026-11-16T10:05:00Z',
    score: 1,
    ...over,
  };
}

function questionRow(id: string, number: number) {
  return { id, number, stem: 'Which house?', options: ['A', 'B', 'C', 'D'] };
}

function source(handler: (url: string) => unknown) {
  const urls: string[] = [];
  const fetchImpl = vi.fn(async (url: string | URL) => {
    urls.push(String(url));
    return new Response(JSON.stringify(handler(String(url))), { status: 200 });
  }) as unknown as typeof fetch;
  return {
    urls,
    source: createSupabaseResultSource({ accessToken: 'tok', env: ENV, fetchImpl }),
  };
}

describe('createSupabaseResultSource.readQuestions', () => {
  it('finds the questions of a saved sitting through its own answer rows', async () => {
    const { source: s, urls } = source((url) =>
      url.includes('/attempt_answers')
        ? [{ question_id: Q1 }, { question_id: Q2 }]
        : [questionRow(Q1, 1), questionRow(Q2, 2)],
    );

    const out = await s.readQuestions(attempt());

    expect(out.map((q) => q.id)).toEqual([Q1, Q2]);
    expect(urls[0]).toContain('/rest/v1/attempt_answers?');
    expect(urls[0]).toContain(`attempt_id=eq.${ATTEMPT}`);
    expect(urls[1]).toContain('/rest/v1/questions?');
    expect(urls[1]).toContain(`id=in.(${Q1},${Q2})`);
    // The key and the explanation are not columns of this read (0030, 0037).
    expect(urls[1]).not.toContain('correct_idx');
    expect(urls[1]).not.toContain('teacher_explanation');
  });

  it('asks the questions table for nothing when the sitting has no answer rows', async () => {
    const { source: s, urls } = source(() => []);
    expect(await s.readQuestions(attempt())).toEqual([]);
    expect(urls).toHaveLength(1);
  });

  it('still reads an ordinary sitting by its parent', async () => {
    const { source: s, urls } = source(() => [questionRow(Q1, 1)]);
    await s.readQuestions(attempt({ paperId: PAPER }));
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain(`paper_id=eq.${PAPER}`);
  });
});
