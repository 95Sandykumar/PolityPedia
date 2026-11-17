/**
 * The submit CONFIRM of the exam player (ticket 59-start-screen-and-submit-confirm).
 *
 * Tapping Submit used to close the paper at once. Now it asks first, with the
 * three counts a student needs to decide, and only Confirm closes it. The
 * counts are read from the same answers the player holds, so they must match
 * what is stored. The clock's own auto-submit does not ask (a student who is
 * out of time has no choice to make), and that path is pinned in
 * exam-player.test.tsx and exam-player-queue.test.tsx.
 *
 * The client is a fake: no network call and no key (web/CLAUDE.md).
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ExamPlayer } from '../exam-player';
import type { AttemptAnswer } from '@/lib/attempts/types';
import type { BrowserExamClient } from '@/lib/exam/types';
import { stripAnswerKey } from '@/lib/exam/types';
import type { Question } from '@/lib/questions/types';

const ATTEMPT = '11111111-1111-4111-8111-111111111111';

function question(number: number): Question {
  return {
    id: `aaaaaaaa-0000-4000-8000-00000000000${number}`,
    teacherId: '22222222-2222-4222-8222-222222222222',
    paperId: null,
    testId: '33333333-3333-4333-8333-333333333333',
    number,
    stem: `Question ${number}`,
    options: ['A', 'B', 'C', 'D'],
    correctIdx: 0,
    teacherExplanation: null,
    topicId: null,
    lang: 'en',
    imagePath: null,
    checked: true,
    status: 'live',
  };
}

const PAPER = [question(1), question(2), question(3), question(4)].map(stripAnswerKey);

/** Q1 answered, Q2 answered and marked, Q3 only marked, Q4 untouched. */
const STORED: [string, AttemptAnswer][] = [
  [PAPER[0].id, { chosenIdx: 0, isCorrect: null, marked: false }],
  [PAPER[1].id, { chosenIdx: 1, isCorrect: null, marked: true }],
  [PAPER[2].id, { chosenIdx: null, isCorrect: null, marked: true }],
];

function fake() {
  const submitted: string[] = [];
  const client: BrowserExamClient = {
    saveAnswer: async () => {},
    submit: async (id) => {
      submitted.push(id);
      return 5;
    },
    load: async () => null,
  };
  return { client, submitted };
}

function draw(mode: 'en' | 'hi' = 'en') {
  const { client, submitted } = fake();
  render(
    <ExamPlayer
      questions={PAPER}
      attemptId={ATTEMPT}
      deadlineAt={new Date(Date.now() + 90 * 60 * 1000).toISOString()}
      mode={mode}
      client={client}
      startedAnswers={STORED}
      now={() => Date.now()}
    />,
  );
  return { submitted };
}

describe('submit confirm', () => {
  it('asks first and sends nothing when Submit is tapped', () => {
    const { submitted } = draw();

    fireEvent.click(screen.getByTestId('exam-submit'));

    expect(screen.getByTestId('exam-confirm')).toBeTruthy();
    expect(submitted).toEqual([]);
  });

  it('shows answered, marked and unanswered counts that match the stored answers', () => {
    draw();

    fireEvent.click(screen.getByTestId('exam-submit'));

    // Two have a chosen option, two are marked, two have no chosen option.
    expect(screen.getByTestId('exam-confirm-answered').textContent).toBe('Answered: 2');
    expect(screen.getByTestId('exam-confirm-marked').textContent).toBe('Marked for later: 2');
    expect(screen.getByTestId('exam-confirm-unanswered').textContent).toBe('Not answered: 2');
  });

  it('Back closes the confirm and the paper stays open', () => {
    const { submitted } = draw();
    fireEvent.click(screen.getByTestId('exam-submit'));

    fireEvent.click(screen.getByTestId('exam-confirm-back'));

    expect(screen.queryByTestId('exam-confirm')).toBeNull();
    expect(screen.getByTestId('exam-submit')).toBeTruthy();
    expect(submitted).toEqual([]);
  });

  it('Confirm submits exactly once', async () => {
    const { submitted } = draw();
    fireEvent.click(screen.getByTestId('exam-submit'));

    fireEvent.click(screen.getByTestId('exam-confirm-yes'));

    await waitFor(() => expect(submitted).toEqual([ATTEMPT]));
    await waitFor(() => expect(screen.queryByTestId('exam-confirm')).toBeNull());
  });

  it('speaks Hindi when the mode is Hindi', () => {
    draw('hi');

    fireEvent.click(screen.getByTestId('exam-submit'));

    expect(screen.getByTestId('exam-confirm-answered').textContent).toBe('उत्तर दिए: 2');
  });
});
