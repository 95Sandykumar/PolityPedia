/**
 * The newest OPEN sitting Home offers to continue (issue 69-continue-card).
 *
 * Definition of done: Home shows "Continue" when the student has an open (not
 * submitted) attempt, with the paper or test name, the mode and the question
 * number. An EXAM sitting past its deadline shows "Submit your finished paper"
 * instead. No open attempt: no card.
 *
 * `fetch` is injected, so nothing here touches the network and no real key
 * exists in the suite (web/CLAUDE.md).
 */
import { describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import { mapOpenAttemptRows, readOpenAttempt } from '../open-attempt';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
};

const SESSION = { userId: 'u', accessToken: 'student.token' } as AuthSession;

const ATTEMPT_A = '11111111-1111-4111-8111-111111111111';
const ATTEMPT_B = '22222222-2222-4222-8222-222222222222';
const PAPER = '33333333-3333-4333-8333-333333333333';
const TEST = '44444444-4444-4444-8444-444444444444';
const TEACHER = '55555555-5555-4555-8555-555555555555';

/** 2026-11-18T10:00:00Z, the "now" every test below reads from. */
const NOW = Date.parse('2026-11-18T10:00:00.000Z');
const LATER = '2026-11-18T10:30:00.000Z';
const EARLIER = '2026-11-18T09:30:00.000Z';

function answered(count: number) {
  return Array.from({ length: count }, () => ({ chosen_idx: 0 }));
}

function paperRow(over: Record<string, unknown> = {}) {
  return {
    id: ATTEMPT_A,
    mode: 'practice',
    source: 'set',
    paper_id: PAPER,
    test_id: null,
    deadline_at: null,
    papers: { label: 'UGC NET 2024 Shift 1', teacher_id: TEACHER },
    mock_tests: null,
    attempt_answers: answered(11),
    ...over,
  };
}

function testRow(over: Record<string, unknown> = {}) {
  return {
    id: ATTEMPT_B,
    mode: 'exam',
    source: 'set',
    paper_id: null,
    test_id: TEST,
    deadline_at: LATER,
    papers: null,
    mock_tests: { title: 'Polity Test 3', mock_sets: { teacher_id: TEACHER } },
    attempt_answers: answered(4),
    ...over,
  };
}

function answers(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

function read(body: unknown, status = 200) {
  const fetchImpl = answers(body, status);
  return {
    fetchImpl,
    result: readOpenAttempt(SESSION, {
      env: ENV,
      now: NOW,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }),
  };
}

describe('mapOpenAttemptRows', () => {
  it('reads an open PRACTICE paper sitting: name, mode, question number, resume link', () => {
    expect(mapOpenAttemptRows([paperRow()], NOW)).toEqual({
      attemptId: ATTEMPT_A,
      kind: 'paper',
      mode: 'practice',
      title: 'UGC NET 2024 Shift 1',
      href: `/t/${TEACHER}/papers/${PAPER}/play`,
      questionNumber: 12,
      expired: false,
    });
  });

  it('reads an open EXAM mock sitting, whose link carries the mode', () => {
    expect(mapOpenAttemptRows([testRow()], NOW)).toEqual({
      attemptId: ATTEMPT_B,
      kind: 'test',
      mode: 'exam',
      title: 'Polity Test 3',
      href: `/t/${TEACHER}/mocks/${TEST}/play?mode=exam`,
      questionNumber: 5,
      expired: false,
    });
  });

  it('marks an exam sitting past its deadline as expired', () => {
    const one = mapOpenAttemptRows([testRow({ deadline_at: EARLIER })], NOW);
    expect(one?.expired).toBe(true);
  });

  it('never expires a practice sitting: practice has no deadline at all', () => {
    expect(mapOpenAttemptRows([paperRow()], NOW)?.expired).toBe(false);
  });

  it('takes the FIRST row, which the query ordered newest first', () => {
    const one = mapOpenAttemptRows([testRow(), paperRow()], NOW);
    expect(one?.attemptId).toBe(ATTEMPT_B);
  });

  it('counts only ANSWERED questions, so a fresh sitting is question 1', () => {
    expect(mapOpenAttemptRows([paperRow({ attempt_answers: [] })], NOW)?.questionNumber).toBe(1);
    expect(
      mapOpenAttemptRows([paperRow({ attempt_answers: [{ chosen_idx: null }] })], NOW)
        ?.questionNumber,
    ).toBe(1);
  });

  it('reads a saved-questions sitting, which has no parent and no name', () => {
    const row = paperRow({
      source: 'saved',
      paper_id: null,
      test_id: null,
      papers: null,
      attempt_answers: answered(2),
    });
    expect(mapOpenAttemptRows([row], NOW)).toEqual({
      attemptId: ATTEMPT_A,
      kind: 'saved',
      mode: 'practice',
      title: null,
      href: `/saved/practise/${ATTEMPT_A}`,
      questionNumber: 3,
      expired: false,
    });
  });

  it('skips a row whose parent RLS did not hand over, and is null when none is usable', () => {
    expect(mapOpenAttemptRows([paperRow({ papers: null })], NOW)).toBeNull();
    expect(mapOpenAttemptRows([testRow({ mock_tests: null })], NOW)).toBeNull();
    expect(mapOpenAttemptRows([], NOW)).toBeNull();
    expect(mapOpenAttemptRows('nope', NOW)).toBeNull();
  });
});

describe('readOpenAttempt', () => {
  it('is an ok read with no card when nothing is open', async () => {
    const { result } = read([]);
    expect(await result).toEqual({ ok: true, data: null });
  });

  it('returns the open practice sitting', async () => {
    const { result } = read([paperRow()]);
    expect(await result).toEqual({
      ok: true,
      data: {
        attemptId: ATTEMPT_A,
        kind: 'paper',
        mode: 'practice',
        title: 'UGC NET 2024 Shift 1',
        href: `/t/${TEACHER}/papers/${PAPER}/play`,
        questionNumber: 12,
        expired: false,
      },
    });
  });

  it('asks for the NEWEST OPEN sitting only, in ONE request', async () => {
    const { fetchImpl, result } = read([]);
    await result;

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const url = decodeURIComponent(String((fetchImpl.mock.calls[0] as unknown[])[0]));
    expect(url).toContain('/rest/v1/attempts?');
    expect(url).toContain('submitted_at=is.null');
    expect(url).toContain('order=started_at.desc');
    expect(url).toContain('limit=1');
    // The parents and the answer count ride along, so Home makes no second read.
    expect(url).toContain('papers(');
    expect(url).toContain('mock_tests(');
    expect(url).toContain('attempt_answers(');
  });

  it('sends the student token, so RLS decides the rows', async () => {
    const { fetchImpl, result } = read([]);
    await result;

    const init = (fetchImpl.mock.calls[0] as unknown[])[1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer student.token');
    expect(headers.apikey).toBe('anon-key');
  });

  it('is a FAILED read on a non-ok reply, never a quiet "nothing open"', async () => {
    const { result } = read({ message: 'denied' }, 401);
    expect(await result).toEqual({ ok: false });
  });

  it('reads nothing at all with no session', async () => {
    const fetchImpl = answers([]);
    const result = await readOpenAttempt(null, {
      env: ENV,
      now: NOW,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({ ok: true, data: null });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
