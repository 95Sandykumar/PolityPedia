/**
 * The page loaders hand down the TEST's marking, not the exam's (88a).
 *
 * Three loaders read a marking scheme and give it to a screen:
 *
 *  * `readMockPracticeData`  the practice player,
 *  * `readExamLoad`          the timed player,
 *  * `readExamIntro`         the exam start screen.
 *
 * Before this slice all three used `markingOf(exam)`, so a +1 / 0 topic test
 * inside a +4 / -1 exam promised "+4 per right" and showed a +4 / -1 score
 * while `score_attempt` stored +1 / 0. Each loader now uses `markingOfTest`,
 * with the test row's own `marks_correct` / `marks_wrong`.
 *
 * Every client is a fake: no real network call and no key (web/CLAUDE.md).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import type { Exam } from '@/lib/exams/types';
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
const EXAM_ID = 'a4000001-0000-4000-8000-000000000001';

/** CUET PG: +4 for a right answer, -1 for a wrong one. */
const EXAM: Exam = {
  id: EXAM_ID,
  code: 'cuet-pg',
  nameEn: 'CUET PG',
  nameHi: 'CUET PG',
  marksCorrect: 4,
  marksWrong: -1,
  durationMin: 120,
  questionCount: 75,
  markingUnverified: false,
};

const state: { test: MockTest | null; set: MockSet | null } = { test: null, set: null };

vi.mock('@/lib/mocks/supabase-mocks-client', () => ({
  createSupabaseMocksClient: () => ({
    readTest: async () => state.test,
    readOne: async () => state.set,
  }),
}));
vi.mock('@/lib/questions/supabase-questions-client', () => ({
  createSupabaseQuestionsClient: () => ({ listForTest: async () => [] }),
}));
vi.mock('@/lib/teacher-exams/teacher-page', () => ({
  readExamCatalogue: async () => [EXAM],
}));
vi.mock('@/lib/attempts/student-page', () => ({
  attemptsClient: () => ({
    findOpenForTest: async () => null,
    openOrStartForTest: async () => null,
    listAnswers: async () => new Map(),
  }),
}));
vi.mock('@/lib/attempts/supabase-attempts-client', () => ({
  createSupabaseAttemptsClient: () => ({ listAnswers: async () => new Map() }),
}));
vi.mock('@/lib/exam/supabase-exam-client', () => ({
  createSupabaseExamClient: () => ({
    findOpenExam: async () => null,
    findLatestExam: async () => null,
    openOrStartExam: async () => null,
  }),
}));

import { readMockPracticeData } from '../student-page';
import { readExamIntro, readExamLoad } from '@/lib/exam/student-page';

function mockTest(over: Partial<MockTest> = {}): MockTest {
  return {
    id: TEST_ID,
    setId: SET_ID,
    title: 'Topic test: Fundamental Rights',
    position: 2,
    durationMin: 10,
    isFreeSample: false,
    kind: 'topic',
    subjectId: null,
    topicId: null,
    marksCorrect: null,
    marksWrong: null,
    ...over,
  };
}

beforeEach(() => {
  state.test = mockTest();
  state.set = {
    id: SET_ID,
    teacherId: '44444444-4444-4444-8444-444444444444',
    examId: EXAM_ID,
    title: 'Sold set',
    priceInr: 299,
    status: 'live',
  };
});

/** The three loaders, each reduced to "what marking did you hand the screen?". */
const LOADERS: [string, () => Promise<{ marksCorrect: number; marksWrong: number }>][] = [
  [
    'readMockPracticeData',
    async () =>
      (
        await readMockPracticeData(SESSION, TEST_ID, {
          mode: 'practice',
          topicId: null,
          langMode: 'en',
          start: false,
        })
      ).marking,
  ],
  [
    'readExamLoad',
    async () =>
      (await readExamLoad(SESSION, TEST_ID, { topicId: null, langMode: 'en', start: false }))
        .marking,
  ],
  [
    'readExamIntro',
    async () => (await readExamIntro(SESSION, TEST_ID, { topicId: null, langMode: 'en' })).marking,
  ],
];

describe.each(LOADERS)('%s per-test marking', (_name, marking) => {
  it('hands down the TEST override: +1 / 0 inside a +4 / -1 exam', async () => {
    state.test = mockTest({ marksCorrect: 1, marksWrong: 0 });
    expect(await marking()).toEqual({ marksCorrect: 1, marksWrong: 0 });
  });

  it('hands down the exam when the test overrides nothing', async () => {
    expect(await marking()).toEqual({ marksCorrect: 4, marksWrong: -1 });
  });

  it('falls back per half: a null wrong mark keeps the exam penalty', async () => {
    state.test = mockTest({ marksCorrect: 2, marksWrong: null });
    expect(await marking()).toEqual({ marksCorrect: 2, marksWrong: -1 });
  });

  it('refuses a right override of zero or less: one mark', async () => {
    state.test = mockTest({ marksCorrect: 0, marksWrong: null });
    expect((await marking()).marksCorrect).toBe(1);
  });

  it('uses the exam for a test row read before the 0068 columns existed', async () => {
    state.test = { ...mockTest(), kind: undefined, marksCorrect: undefined, marksWrong: undefined };
    expect(await marking()).toEqual({ marksCorrect: 4, marksWrong: -1 });
  });

  it('still answers with the default scheme when the test cannot be read', async () => {
    state.test = null;
    state.set = null;
    expect(await marking()).toEqual({ marksCorrect: 1, marksWrong: 0 });
  });
});
