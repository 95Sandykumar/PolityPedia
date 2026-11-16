/**
 * Practice and past-paper play reads WITHOUT writing
 * (ticket 59-start-screen-and-submit-confirm).
 *
 * `{ start: false }` is what the play pages use: it may look for an open
 * sitting but must never open or start one. The default (`start: true`) keeps
 * the old create-or-resume, which is what the Start route's reads rely on.
 *
 * Fake clients only: no network call and no key (web/CLAUDE.md).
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
const PAPER_ID = '77777777-7777-4777-8777-777777777777';
const SET_ID = '11111111-1111-4111-8111-111111111111';

const OPEN = { id: 'open-1', submittedAt: null } as unknown as Attempt;

const state: {
  open: Attempt | null;
  writes: number;
  test: MockTest;
  questions: { id: string }[];
  listFails: boolean;
  openFails: boolean;
} = {
  open: null,
  writes: 0,
  test: {
    id: TEST_ID,
    setId: SET_ID,
    title: 'T',
    position: 1,
    durationMin: 60,
    isFreeSample: false,
  },
  questions: [],
  listFails: false,
  openFails: false,
};

vi.mock('@/lib/attempts/supabase-attempts-client', () => ({
  createSupabaseAttemptsClient: () => ({
    findOpenForTest: async () => {
      if (state.openFails) throw new Error('network');
      return state.open;
    },
    findOpenForPaper: async () => {
      if (state.openFails) throw new Error('network');
      return state.open;
    },
    openOrStartForTest: async () => {
      state.writes += 1;
      return state.open ?? OPEN;
    },
    openOrStartForPaper: async () => {
      state.writes += 1;
      return state.open ?? OPEN;
    },
    listAnswers: async () => new Map(),
  }),
}));
vi.mock('@/lib/mocks/supabase-mocks-client', () => ({
  createSupabaseMocksClient: () => ({
    readTest: async () => state.test,
    readOne: async () =>
      ({
        id: SET_ID,
        teacherId: '44444444-4444-4444-8444-444444444444',
        examId: 'a4000001-0000-4000-8000-000000000001',
        title: 'S',
        priceInr: 0,
        status: 'live',
      }) satisfies MockSet,
  }),
}));
vi.mock('@/lib/questions/supabase-questions-client', () => ({
  createSupabaseQuestionsClient: () => ({
    listForTest: async () => {
      if (state.listFails) throw new Error('network');
      return state.questions;
    },
  }),
}));
vi.mock('@/lib/questions/teacher-page', () => ({
  readPaperQuestions: async () => state.questions,
}));
vi.mock('@/lib/teacher-exams/teacher-page', () => ({
  readExamCatalogue: async () => [],
}));

import { readPracticeData } from '@/lib/attempts/student-page';
import { readMockPracticeData } from '../student-page';

const OPTIONS = { mode: 'practice' as const, topicId: null, langMode: 'en' as const };

beforeEach(() => {
  state.open = null;
  state.writes = 0;
  state.questions = [{ id: 'q1' }, { id: 'q2' }];
  state.listFails = false;
  state.openFails = false;
  state.test = { ...state.test, archivedAt: undefined };
});

describe('readMockPracticeData with start: false', () => {
  it('writes nothing, finds no sitting, and still returns the questions', async () => {
    const data = await readMockPracticeData(SESSION, TEST_ID, { ...OPTIONS, start: false });

    expect(state.writes).toBe(0);
    expect(data.attempt).toBeNull();
    expect(data.questions).toHaveLength(2);
  });

  it('hands back the open sitting so the page can say Resume', async () => {
    state.open = OPEN;
    const data = await readMockPracticeData(SESSION, TEST_ID, { ...OPTIONS, start: false });

    expect(data.attempt?.id).toBe('open-1');
    expect(state.writes).toBe(0);
  });

  it('flags an archived test, and a failed read as a failure, not as locked', async () => {
    state.test = { ...state.test, archivedAt: '2026-11-01T00:00:00Z' };
    expect((await readMockPracticeData(SESSION, TEST_ID, { ...OPTIONS, start: false })).archived).toBe(
      true,
    );

    state.test = { ...state.test, archivedAt: undefined };
    state.listFails = true;
    const failed = await readMockPracticeData(SESSION, TEST_ID, { ...OPTIONS, start: false });
    expect(failed.readFailed).toBe(true);
    expect(failed.archived).toBe(false);
  });

  it('the default still starts or resumes, as before', async () => {
    await readMockPracticeData(SESSION, TEST_ID, OPTIONS);
    expect(state.writes).toBe(1);
  });
});

describe('readPracticeData with start: false', () => {
  it('writes nothing and finds no sitting', async () => {
    const data = await readPracticeData(SESSION, PAPER_ID, 'practice', { start: false });

    expect(state.writes).toBe(0);
    expect(data.attempt).toBeNull();
    expect(data.questions).toHaveLength(2);
  });

  it('hands back the open sitting for Resume', async () => {
    state.open = OPEN;
    const data = await readPracticeData(SESSION, PAPER_ID, 'practice', { start: false });
    expect(data.attempt?.id).toBe('open-1');
    expect(state.writes).toBe(0);
  });

  it('the default still starts or resumes, as before', async () => {
    await readPracticeData(SESSION, PAPER_ID);
    expect(state.writes).toBe(1);
  });
});

describe('a failed open-sitting look-up is an error, not "no sitting" (ticket 59 review)', () => {
  it('practice flags readFailed', async () => {
    state.openFails = true;
    const data = await readMockPracticeData(SESSION, TEST_ID, { ...OPTIONS, start: false });

    expect(data.readFailed).toBe(true);
    expect(data.attempt).toBeNull();
  });

  it('a past paper flags readFailed', async () => {
    state.openFails = true;
    const data = await readPracticeData(SESSION, PAPER_ID, 'practice', { start: false });

    expect(data.readFailed).toBe(true);
    expect(data.attempt).toBeNull();
  });

  it('a clean look-up leaves readFailed false', async () => {
    const data = await readPracticeData(SESSION, PAPER_ID, 'practice', { start: false });
    expect(data.readFailed).toBeFalsy();
  });
});
