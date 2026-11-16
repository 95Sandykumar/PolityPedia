/**
 * The Finish confirm of practice and past-paper play
 * (ticket 59-start-screen-and-submit-confirm).
 *
 * Finish closes the sitting, so it asks first: answered, marked and unanswered
 * counts, then Confirm or Back. Nothing is submitted and no score is shown
 * until Confirm. The queue is a fake: no network call, no key (web/CLAUDE.md).
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { QuestionPlayer } from '../question-player';
import type { AnswerQueue, AttemptAnswer } from '@/lib/attempts/types';
import type { Question, QuestionOptions } from '@/lib/questions/types';

const OPTIONS: QuestionOptions = ['A', 'B', 'C', 'D'];

function question(number: number): Question {
  return {
    id: `aaaaaaaa-0000-4000-8000-00000000000${number}`,
    teacherId: '22222222-2222-4222-8222-222222222222',
    paperId: '55555555-5555-4555-8555-555555555555',
    testId: null,
    number,
    stem: `Question ${number}`,
    options: OPTIONS,
    correctIdx: 0,
    teacherExplanation: null,
    topicId: null,
    lang: 'en',
    imagePath: null,
    checked: true,
    status: 'live',
  };
}

const QUESTIONS = [question(1), question(2), question(3)];

const queue: AnswerQueue = {
  push: async () => {},
  flush: async () => {},
  pending: () => 0,
  subscribe: () => () => {},
};

/** Q1 answered, Q2 only marked, Q3 untouched. */
const STORED: [string, AttemptAnswer][] = [
  [QUESTIONS[0].id, { chosenIdx: 0, isCorrect: true, marked: false }],
  [QUESTIONS[1].id, { chosenIdx: null, isCorrect: null, marked: true }],
];

function drawAtLast(onFinish = vi.fn(), mode: 'en' | 'hi' = 'en') {
  render(
    <QuestionPlayer
      questions={QUESTIONS}
      attemptId="11111111-1111-4111-8111-111111111111"
      queue={queue}
      startedAnswers={new Map(STORED)}
      onFinish={onFinish}
      mode={mode}
    />,
  );
  // Walk to the last question.
  fireEvent.click(screen.getByRole('button', { name: /Next|आगे/ }));
  fireEvent.click(screen.getByRole('button', { name: /Next|आगे/ }));
  return onFinish;
}

describe('finish confirm', () => {
  it('asks first: nothing is submitted and no score shows until Confirm', () => {
    const onFinish = drawAtLast();

    fireEvent.click(screen.getByTestId('player-finish'));

    expect(screen.getByTestId('player-confirm')).toBeTruthy();
    expect(onFinish).not.toHaveBeenCalled();
    expect(screen.queryByTestId('player-score')).toBeNull();
  });

  it('shows counts that match the answers held', () => {
    drawAtLast();
    fireEvent.click(screen.getByTestId('player-finish'));

    expect(screen.getByTestId('player-confirm-answered').textContent).toBe('Answered: 1');
    expect(screen.getByTestId('player-confirm-marked').textContent).toBe('Marked for later: 1');
    expect(screen.getByTestId('player-confirm-unanswered').textContent).toBe('Not answered: 2');
  });

  it('Back closes it and the paper stays open', () => {
    const onFinish = drawAtLast();
    fireEvent.click(screen.getByTestId('player-finish'));

    fireEvent.click(screen.getByTestId('player-confirm-back'));

    expect(screen.queryByTestId('player-confirm')).toBeNull();
    expect(screen.getByTestId('player-finish')).toBeTruthy();
    expect(onFinish).not.toHaveBeenCalled();
  });

  it('Confirm finishes once and shows the score', () => {
    const onFinish = drawAtLast();
    fireEvent.click(screen.getByTestId('player-finish'));

    fireEvent.click(screen.getByTestId('player-confirm-yes'));

    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('player-score')).toBeTruthy();
    expect(screen.queryByTestId('player-confirm')).toBeNull();
  });

  it('speaks Hindi', () => {
    drawAtLast(vi.fn(), 'hi');
    fireEvent.click(screen.getByTestId('player-finish'));
    expect(screen.getByTestId('player-confirm-answered').textContent).toBe('उत्तर दिए: 1');
  });
});
