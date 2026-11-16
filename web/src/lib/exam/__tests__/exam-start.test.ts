/**
 * The Start action of an exam test (ticket 59-start-screen-and-submit-confirm).
 *
 *  * Rendering the play page (the intro read) creates NO attempts row.
 *  * The Start POST creates exactly one.
 *  * A second Start resumes the SAME row, so the clock is never restarted.
 *  * A locked student gets no sitting; an archived test answers 409.
 *
 * The attempts table is an in-memory list behind a fake exam client that
 * resumes-or-inserts the way `openOrStartExam` does (that behaviour itself is
 * pinned in supabase-exam-client.test.ts). No network call, no key.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import type { Attempt } from '@/lib/attempts/types';
import type { MockSet, MockTest } from '@/lib/mocks/types';

const SESSION: AuthSession = {
  accessToken: 'student-token',
  refreshToken: 'refresh',
  userId: '22222222-2222-4222-8222-222222222222',
  role: 'student',
  teacherStatus: undefined,
};
const TEST_ID = '33333333-3333-4333-8333-333333333333';
const SET_ID = '11111111-1111-4111-8111-111111111111';

const db: {
  attempts: Attempt[];
  test: MockTest;
  questions: { id: string }[];
  refuseInsert: boolean;
} = {
  attempts: [],
  test: {
    id: TEST_ID,
    setId: SET_ID,
    title: 'Test 1',
    position: 1,
    durationMin: 60,
    isFreeSample: false,
  },
  questions: [],
  refuseInsert: false,
};

vi.mock('@/lib/mocks/supabase-mocks-client', () => ({
  createSupabaseMocksClient: () => ({
    readTest: async () => db.test,
    readOne: async () =>
      ({
        id: SET_ID,
        teacherId: '44444444-4444-4444-8444-444444444444',
        examId: 'a4000001-0000-4000-8000-000000000001',
        title: 'Sold set',
        priceInr: 299,
        status: 'live',
      }) satisfies MockSet,
  }),
}));
vi.mock('@/lib/questions/supabase-questions-client', () => ({
  createSupabaseQuestionsClient: () => ({
    listForTest: async () =>
      db.questions.map((one, i) => ({
        id: one.id,
        number: i + 1,
        prompt: 'Q',
        options: ['a', 'b', 'c', 'd'],
      })),
  }),
}));
vi.mock('@/lib/exam/supabase-exam-client', () => ({
  createSupabaseExamClient: () => ({
    findOpenExam: async () => db.attempts.find((one) => one.submittedAt === null) ?? null,
    findLatestExam: async () =>
      db.attempts.find((one) => one.submittedAt === null) ??
      db.attempts.filter((one) => one.submittedAt !== null).at(-1) ??
      null,
    openOrStartExam: async () => {
      const open = db.attempts.find((one) => one.submittedAt === null);
      if (open) return open;
      if (db.refuseInsert) throw new Error('row-level security');
      const row = {
        id: `a${db.attempts.length + 1}`,
        testId: TEST_ID,
        submittedAt: null,
        deadlineAt: '2026-11-16T12:00:00.000Z',
        score: null,
      } as unknown as Attempt;
      db.attempts.push(row);
      return row;
    },
  }),
}));
vi.mock('@/lib/attempts/supabase-attempts-client', () => ({
  createSupabaseAttemptsClient: () => ({ listAnswers: async () => new Map() }),
}));
vi.mock('@/lib/teacher-exams/teacher-page', () => ({
  readExamCatalogue: async () => [],
}));

import { handleExamStart } from '../exam-route';
import { readExamIntro, readExamLoad } from '../student-page';

const start = () =>
  handleExamStart({
    testId: TEST_ID,
    body: {},
    session: SESSION,
    langMode: 'en',
    load: (id, options) => readExamLoad(SESSION, id, options),
  });

beforeEach(() => {
  db.attempts = [];
  db.questions = [{ id: 'q1' }, { id: 'q2' }];
  db.refuseInsert = false;
  db.test = { ...db.test, archivedAt: undefined };
});

describe('exam Start', () => {
  it('rendering the play page creates no attempts row', async () => {
    const intro = await readExamIntro(SESSION, TEST_ID, { topicId: null, langMode: 'en' });

    expect(intro.state).toBe('ready');
    expect(db.attempts).toHaveLength(0);
  });

  it('the Start POST creates exactly one row and starts the clock', async () => {
    const reply = await start();

    expect(reply.status).toBe(200);
    expect(db.attempts).toHaveLength(1);
    expect((reply.body as { attempt: Attempt }).attempt.deadlineAt).toBe(
      '2026-11-16T12:00:00.000Z',
    );
  });

  it('a second Start resumes the same row', async () => {
    const first = await start();
    const second = await start();

    expect(db.attempts).toHaveLength(1);
    expect((second.body as { attempt: Attempt }).attempt.id).toBe(
      (first.body as { attempt: Attempt }).attempt.id,
    );
  });

  it('the intro says "resume" once a sitting is open', async () => {
    await start();
    const intro = await readExamIntro(SESSION, TEST_ID, { topicId: null, langMode: 'en' });
    expect(intro.state).toBe('resume');
  });

  it('refuses a caller with no session', async () => {
    const reply = await handleExamStart({
      testId: TEST_ID,
      body: {},
      session: null,
      langMode: 'en',
      load: async () => {
        throw new Error('must not run');
      },
    });
    expect(reply.status).toBe(401);
  });

  it('an archived test answers 409 and creates nothing', async () => {
    db.test = { ...db.test, archivedAt: '2026-11-01T00:00:00Z' };
    db.refuseInsert = true;

    const reply = await start();

    expect(reply.status).toBe(409);
    expect(db.attempts).toHaveLength(0);
  });

  it('a locked test (no readable question, insert refused) gives no sitting', async () => {
    db.questions = [];
    db.refuseInsert = true;

    const reply = await start();

    expect((reply.body as { attempt: Attempt | null }).attempt).toBeNull();
    expect(db.attempts).toHaveLength(0);
  });
});

describe('GET load is read only (ticket 59)', () => {
  const OPTIONS = { topicId: null, langMode: 'en' as const };

  it('after submit it writes nothing and returns the SUBMITTED sitting, revealed', async () => {
    await start();
    db.attempts[0] = { ...db.attempts[0], submittedAt: '2026-11-16T11:00:00.000Z', score: 7 };

    const load = await readExamLoad(SESSION, TEST_ID, { ...OPTIONS, start: false });

    expect(db.attempts).toHaveLength(1);
    expect(load.attempt?.id).toBe(db.attempts[0].id);
    expect(load.revealed).toBe(true);
  });

  it('with no sitting it writes nothing and returns no attempt', async () => {
    const load = await readExamLoad(SESSION, TEST_ID, { ...OPTIONS, start: false });

    expect(db.attempts).toHaveLength(0);
    expect(load.attempt).toBeNull();
  });

  it('with an open sitting it returns that one, not a second', async () => {
    await start();

    const load = await readExamLoad(SESSION, TEST_ID, { ...OPTIONS, start: false });

    expect(db.attempts).toHaveLength(1);
    expect(load.revealed).toBe(false);
    expect(load.attempt?.id).toBe(db.attempts[0].id);
  });

  it('an archived test does not throw on a plain load: only Start refuses', async () => {
    db.test = { ...db.test, archivedAt: '2026-11-01T00:00:00Z' };
    const load = await readExamLoad(SESSION, TEST_ID, { ...OPTIONS, start: false });
    expect(load.attempt).toBeNull();
  });
});
