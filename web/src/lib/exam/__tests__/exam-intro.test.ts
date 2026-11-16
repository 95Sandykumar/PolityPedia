/**
 * The read behind the exam START SCREEN (ticket 59-start-screen-and-submit-confirm).
 *
 * Opening the play URL must write nothing: no `attempts` row, so no clock.
 * These tests pin that with a fake exam client whose `openOrStartExam` COUNTS
 * its calls, and then pin the four states the screen can be in.
 *
 * Every client is a fake: no real network call and no key (web/CLAUDE.md).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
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

const state: {
  test: MockTest | null;
  set: MockSet | null;
  questions: { id: string }[];
  open: unknown;
  starts: number;
  failList: boolean;
  failOpen: boolean;
} = { test: null, set: null, questions: [], open: null, starts: 0, failList: false, failOpen: false };

vi.mock('@/lib/mocks/supabase-mocks-client', () => ({
  createSupabaseMocksClient: () => ({
    readTest: async () => state.test,
    readOne: async () => state.set,
  }),
}));
vi.mock('@/lib/questions/supabase-questions-client', () => ({
  createSupabaseQuestionsClient: () => ({ listForTest: async () => {
      if (state.failList) throw new Error('network');
      return state.questions;
    },
  }),
}));
vi.mock('@/lib/exam/supabase-exam-client', () => ({
  createSupabaseExamClient: () => ({
    findOpenExam: async () => {
      if (state.failOpen) throw new Error('network');
      return state.open;
    },
    openOrStartExam: async () => {
      state.starts += 1;
      return state.open;
    },
  }),
}));
vi.mock('@/lib/teacher-exams/teacher-page', () => ({
  readExamCatalogue: async () => [],
}));

import { readExamIntro } from '../student-page';

const OPTIONS = { topicId: null, langMode: 'en' as const };

function test(over: Partial<MockTest> = {}): MockTest {
  return {
    id: TEST_ID,
    setId: SET_ID,
    title: 'Test 1',
    position: 1,
    durationMin: 90,
    isFreeSample: false,
    ...over,
  };
}

beforeEach(() => {
  state.test = test();
  state.set = {
    id: SET_ID,
    teacherId: '44444444-4444-4444-8444-444444444444',
    examId: 'a4000001-0000-4000-8000-000000000001',
    title: 'Sold set',
    priceInr: 299,
    status: 'live',
  };
  state.questions = [{ id: 'q1' }, { id: 'q2' }, { id: 'q3' }];
  state.open = null;
  state.starts = 0;
  state.failList = false;
  state.failOpen = false;
});

describe('readExamIntro', () => {
  it('reads the paper size and the clock, and creates NO sitting', async () => {
    const intro = await readExamIntro(SESSION, TEST_ID, OPTIONS);

    expect(intro).toMatchObject({ state: 'ready', questionCount: 3, durationMin: 90 });
    expect(intro.marking).toMatchObject({ marksCorrect: 1, marksWrong: 0 });
    expect(state.starts).toBe(0);
  });

  it('says "resume" when a sitting is already open, still without writing', async () => {
    state.open = { id: 'a1', testId: TEST_ID, submittedAt: null, deadlineAt: 'x', score: null };

    const intro = await readExamIntro(SESSION, TEST_ID, OPTIONS);

    expect(intro.state).toBe('resume');
    expect(state.starts).toBe(0);
  });

  it('says "locked" when the student can read no questions', async () => {
    state.questions = [];
    expect((await readExamIntro(SESSION, TEST_ID, OPTIONS)).state).toBe('locked');
  });

  it('says "archived" when the TEST is archived and no sitting is open', async () => {
    state.test = test({ archivedAt: '2026-11-01T00:00:00Z' });
    expect((await readExamIntro(SESSION, TEST_ID, OPTIONS)).state).toBe('archived');
  });

  it('lets an archived SET through: only the test being archived refuses new sittings', async () => {
    state.set = { ...(state.set as MockSet), archivedAt: '2026-11-01T00:00:00Z' };
    expect((await readExamIntro(SESSION, TEST_ID, OPTIONS)).state).toBe('ready');
  });

  it('says "error", not "locked", when the question read itself fails', async () => {
    state.failList = true;
    expect((await readExamIntro(SESSION, TEST_ID, OPTIONS)).state).toBe('error');
  });

  it('says "error" when the open-sitting look-up fails, not "ready"', async () => {
    state.failOpen = true;
    expect((await readExamIntro(SESSION, TEST_ID, OPTIONS)).state).toBe('error');
  });

  it('is unconfigured with no session', async () => {
    expect((await readExamIntro(null, TEST_ID, OPTIONS)).state).toBe('unconfigured');
  });
});
