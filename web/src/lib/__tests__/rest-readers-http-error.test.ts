/**
 * Ticket 86: the student REST readers THROW on a non-ok reply.
 *
 * The 1116 combined review found the same bug in three clients. Each had a
 * `rows()` helper that answered `[]` for ANY non-ok status, so a 401 (an
 * expired token) or a 500 looked exactly like "nothing here". The error states
 * built by tickets 54 and 59 could never show:
 *
 *  * a student with an open timed sitting saw Start instead of Resume, and
 *    tapping it would have been refused by `attempts_one_open_per_test_idx`,
 *  * the saved practise page said "not available" instead of Retry.
 *
 * The old tests hid it, because they faked failure with a THROWN Error. A
 * thrown fetch is a network drop; the bug was in the reply-handling path, so
 * every test here answers with a REAL `Response` carrying status 401 or 500.
 *
 * The page-level tests stub the GLOBAL fetch and run the real clients the page
 * builds for itself, so what is proved is the whole chain: reply -> client ->
 * reader -> the state the screen draws.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseAttemptsClient } from '@/lib/attempts/supabase-attempts-client';
import { readPracticeData } from '@/lib/attempts/student-page';
import { createSupabaseExamClient } from '@/lib/exam/supabase-exam-client';
import { readExamIntro } from '@/lib/exam/student-page';
import { createSupabaseSavedSessionClient } from '@/lib/saved-session/supabase-session-client';
import { readSavedSessionPage } from '@/lib/saved-session/student-page';
import type { AuthSession } from '@/lib/auth/types';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
};

const STUDENT = '11111111-1111-4111-8111-111111111111';
const TEST = '33333333-3333-4333-8333-333333333333';
const PAPER = '22222222-2222-4222-8222-222222222222';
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

/** Every table answers 200 with an empty list, except `attempts`. */
function routed(attemptsStatus: number) {
  return vi.fn(async (input: unknown) => {
    const url = String(input);
    if (url.includes('/rest/v1/attempts?')) {
      return json({ message: 'denied' }, attemptsStatus);
    }
    return json([]);
  });
}

describe('exam client rows() on a non-ok reply (ticket 86)', () => {
  const client = (fetchImpl: typeof fetch) =>
    createSupabaseExamClient({
      accessToken: 'student-token',
      userId: STUDENT,
      env: ENV,
      fetchImpl,
    });

  it('throws on 401 instead of reporting no open sitting', async () => {
    const fetchImpl = vi.fn(async () => json({ message: 'JWT expired' }, 401));
    await expect(
      client(fetchImpl as unknown as typeof fetch).findOpenExam({
        testId: TEST,
        topicId: null,
      }),
    ).rejects.toThrow('status 401');
  });

  it('throws on 500 from the latest-sitting read', async () => {
    const fetchImpl = vi.fn(async () => json({ message: 'boom' }, 500));
    await expect(
      client(fetchImpl as unknown as typeof fetch).findLatestExam({
        testId: TEST,
        topicId: null,
      }),
    ).rejects.toThrow('status 500');
  });

  it('carries no response body in the message', async () => {
    const fetchImpl = vi.fn(async () =>
      json({ message: 'policy "attempts_select_own" denied' }, 403),
    );
    await expect(
      client(fetchImpl as unknown as typeof fetch).findOpenExam({
        testId: TEST,
        topicId: null,
      }),
    ).rejects.toThrow(/^Supabase exam read failed with status 403$/);
  });
});

describe('attempts client rows() on a non-ok reply (ticket 86)', () => {
  const client = (fetchImpl: typeof fetch) =>
    createSupabaseAttemptsClient({
      accessToken: 'student-token',
      userId: STUDENT,
      env: ENV,
      fetchImpl,
    });

  it('throws on 401 from the open-sitting look-up for a test', async () => {
    const fetchImpl = vi.fn(async () => json({ message: 'JWT expired' }, 401));
    await expect(
      client(fetchImpl as unknown as typeof fetch).findOpenForTest?.({
        testId: TEST,
        mode: 'practice',
        topicId: null,
      }),
    ).rejects.toThrow('status 401');
  });

  it('throws on 500 from the open-sitting look-up for a paper', async () => {
    const fetchImpl = vi.fn(async () => json({ message: 'boom' }, 500));
    await expect(
      client(fetchImpl as unknown as typeof fetch).findOpenForPaper?.({
        paperId: PAPER,
        mode: 'practice',
      }),
    ).rejects.toThrow('status 500');
  });

  it('throws on 500 from the answers read instead of an empty map', async () => {
    const fetchImpl = vi.fn(async () => json({ message: 'boom' }, 500));
    await expect(
      client(fetchImpl as unknown as typeof fetch).listAnswers(ATTEMPT),
    ).rejects.toThrow('status 500');
  });
});

describe('saved session client rows() on a non-ok reply (ticket 86)', () => {
  const client = (fetchImpl: typeof fetch) =>
    createSupabaseSavedSessionClient({
      accessToken: 'student-token',
      userId: STUDENT,
      env: ENV,
      fetchImpl,
    });

  it('throws on 401 instead of saying the sitting is not there', async () => {
    const fetchImpl = vi.fn(async () => json({ message: 'JWT expired' }, 401));
    await expect(client(fetchImpl as unknown as typeof fetch).read(ATTEMPT)).rejects.toThrow(
      'status 401',
    );
  });

  it('throws on 500 from the answers read', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json([{ id: ATTEMPT, user_id: STUDENT, submitted_at: null }]))
      .mockResolvedValueOnce(json({ message: 'boom' }, 500));
    await expect(client(fetchImpl as unknown as typeof fetch).read(ATTEMPT)).rejects.toThrow(
      'status 500',
    );
  });
});

describe('the student screens show their error state (ticket 86)', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', ENV.NEXT_PUBLIC_SUPABASE_URL);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', ENV.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('exam start screen: a 401 on the open-sitting look-up is error, not locked', async () => {
    // Zero questions AND a failed look-up. Before ticket 86 the look-up
    // answered null, so the verdict was `locked`: "your teacher has not set
    // this up", to a student whose token had simply expired.
    vi.stubGlobal('fetch', routed(401));

    const intro = await readExamIntro(SESSION, TEST, { topicId: null, langMode: 'en' });

    expect(intro.state).toBe('error');
  });

  it('exam start screen: a 500 is error too', async () => {
    vi.stubGlobal('fetch', routed(500));

    const intro = await readExamIntro(SESSION, TEST, { topicId: null, langMode: 'en' });

    expect(intro.state).toBe('error');
  });

  it('practice play screen: a 500 on the look-up sets readFailed', async () => {
    vi.stubGlobal('fetch', routed(500));

    const data = await readPracticeData(SESSION, PAPER, 'practice', { start: false });

    expect(data.readFailed).toBe(true);
    expect(data.attempt).toBeNull();
  });

  it('saved practise page: a 401 is failed, not missing', async () => {
    vi.stubGlobal('fetch', routed(401));

    const page = await readSavedSessionPage(SESSION, ATTEMPT);

    expect(page.state).toBe('failed');
  });

  it('saved practise page: a 500 is failed too', async () => {
    vi.stubGlobal('fetch', routed(500));

    const page = await readSavedSessionPage(SESSION, ATTEMPT);

    expect(page.state).toBe('failed');
  });
});
