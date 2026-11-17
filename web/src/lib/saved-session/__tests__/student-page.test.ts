/**
 * The server read behind `/saved/practise/[attemptId]` (issue 73).
 *
 * Fakes only. What this guards: the page shows a sitting only to its owner,
 * asks for keys only for the questions the sitting holds, and never shows a
 * key or an explanation after the exam lock (0030, 0037) said no.
 */
import { describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import type { Question } from '@/lib/questions/types';
import { readSavedSessionPage } from '../student-page';
import type { SavedSessionClient, SavedSessionRead } from '../types';

const ATTEMPT = '66666666-6666-4666-8666-666666666666';
const Q1 = '22222222-2222-4222-8222-222222222221';
const Q2 = '22222222-2222-4222-8222-222222222222';
const Q3 = '22222222-2222-4222-8222-222222222223';

const SESSION: AuthSession = {
  userId: '11111111-1111-4111-8111-111111111111',
  accessToken: 'student-token',
  refreshToken: 'student-refresh',
  role: 'student',
};

function question(id: string, number: number): Question {
  return {
    id,
    teacherId: '44444444-4444-4444-8444-444444444444',
    paperId: '55555555-5555-4555-8555-555555555555',
    testId: null,
    number,
    stem: 'Which house?',
    options: ['A', 'B', 'C', 'D'],
    correctIdx: 2,
    teacherExplanation: 'Article 80.',
    topicId: null,
    lang: 'en',
    imagePath: null,
    checked: true,
    status: 'live',
  } as Question;
}

function sitting(over: Partial<SavedSessionRead> = {}): SavedSessionRead {
  return {
    attemptId: ATTEMPT,
    submittedAt: null,
    answers: [
      [Q1, { chosenIdx: null, isCorrect: null, marked: false }],
      [Q2, { chosenIdx: 1, isCorrect: false, marked: false }],
    ],
    ...over,
  };
}

function deps(
  read: SavedSessionRead | null,
  listByIds: (ids: readonly string[]) => Promise<Question[]> = async (ids) =>
    ids.map((id, i) => question(id, i + 1)),
) {
  const sessions: SavedSessionClient = {
    isConfigured: () => true,
    start: vi.fn(async () => null),
    read: vi.fn(async () => read),
  };
  const listSpy = vi.fn(listByIds);
  return { sessions, questions: { listByIds: listSpy }, listSpy };
}

describe('readSavedSessionPage', () => {
  it('is missing for nobody signed in, without any read', async () => {
    const d = deps(sitting());
    expect(await readSavedSessionPage(null, ATTEMPT, d)).toEqual({ state: 'missing' });
    expect(d.sessions.read).not.toHaveBeenCalled();
  });

  it('is missing when the sitting is not the caller s saved one', async () => {
    const d = deps(null);
    expect(await readSavedSessionPage(SESSION, ATTEMPT, d)).toEqual({ state: 'missing' });
    expect(d.listSpy).not.toHaveBeenCalled();
  });

  it('is finished once the sitting was submitted, and reads no key', async () => {
    const d = deps(sitting({ submittedAt: '2026-11-16T10:05:00Z' }));
    expect(await readSavedSessionPage(SESSION, ATTEMPT, d)).toEqual({
      state: 'finished',
      attemptId: ATTEMPT,
    });
    expect(d.listSpy).not.toHaveBeenCalled();
  });

  it('serves the questions of the sitting, keys asked only for those ids, in number order', async () => {
    const d = deps(sitting(), async () => [question(Q2, 2), question(Q1, 1)]);
    const page = await readSavedSessionPage(SESSION, ATTEMPT, d);

    expect(d.listSpy).toHaveBeenCalledWith([Q1, Q2], { keys: true });
    expect(page.state).toBe('ready');
    if (page.state !== 'ready') return;
    expect(page.attemptId).toBe(ATTEMPT);
    expect(page.questions.map((q) => q.id)).toEqual([Q1, Q2]);
    expect(page.answers).toEqual([
      [Q1, { chosenIdx: null, isCorrect: null, marked: false }],
      [Q2, { chosenIdx: 1, isCorrect: false, marked: false }],
    ]);
  });

  it('drops a question the student can no longer read, and its answer row with it', async () => {
    const d = deps(sitting(), async () => [question(Q1, 1)]);
    const page = await readSavedSessionPage(SESSION, ATTEMPT, d);

    expect(page.state).toBe('ready');
    if (page.state !== 'ready') return;
    expect(page.questions.map((q) => q.id)).toEqual([Q1]);
    expect(page.answers.map(([id]) => id)).toEqual([Q1]);
  });

  it('is missing when none of its questions can be read any more', async () => {
    const d = deps(sitting(), async () => []);
    expect(await readSavedSessionPage(SESSION, ATTEMPT, d)).toEqual({ state: 'missing' });
  });

  it('is locked, with no question at all, while an exam is open (the key lock)', async () => {
    const d = deps(sitting(), async () => {
      const lock = new Error('locked');
      lock.name = 'ExamKeyLocked';
      throw lock;
    });
    expect(await readSavedSessionPage(SESSION, ATTEMPT, d)).toEqual({ state: 'locked' });
  });

  it('is a read failure, not an empty page, on any other error', async () => {
    const d = deps(sitting(), async () => {
      throw new Error('boom');
    });
    expect(await readSavedSessionPage(SESSION, ATTEMPT, d)).toEqual({ state: 'failed' });
  });

  it('ignores a question the answer rows do not hold', async () => {
    const d = deps(sitting(), async () => [question(Q1, 1), question(Q3, 3)]);
    const page = await readSavedSessionPage(SESSION, ATTEMPT, d);
    expect(page.state === 'ready' && page.questions.map((q) => q.id)).toEqual([Q1]);
  });
});
