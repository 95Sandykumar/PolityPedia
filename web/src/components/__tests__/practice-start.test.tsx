/**
 * The practice and past-paper INTRO (ticket 59-start-screen-and-submit-confirm).
 *
 * "N questions, no timer, answers show as you go" and a Start button. The
 * attempt is created only on Start; with a sitting already open the intro is
 * skipped and the button says Resume. The start call is a fake and the player
 * is stubbed: no network call, no key (web/CLAUDE.md).
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Attempt, AttemptAnswer } from '@/lib/attempts/types';
import type { Question } from '@/lib/questions/types';

vi.mock('../practice-player', () => ({
  PracticePlayer: (props: {
    attemptId: string;
    startedAnswers?: readonly (readonly [string, AttemptAnswer])[];
  }) => (
    <div data-testid="player-stub">
      {props.attemptId}:{props.startedAnswers?.length ?? 0}
    </div>
  ),
}));

import { PracticeStart } from '../practice-start';

const QUESTIONS = [{ id: 'q1' }, { id: 'q2' }, { id: 'q3' }] as unknown as Question[];

function started(): { attempt: Attempt; answers: [string, AttemptAnswer][] } {
  return {
    attempt: { id: 'att-1' } as Attempt,
    answers: [['q1', { chosenIdx: 1, isCorrect: true, marked: false }]],
  };
}

function draw(
  resume: boolean,
  start = vi.fn(async () => started()),
  mode: 'en' | 'hi' = 'en',
) {
  render(
    <PracticeStart
      questions={QUESTIONS}
      resume={resume}
      target={{ testId: '33333333-3333-4333-8333-333333333333', paperId: null, topicId: null }}
      mode={mode}
      start={start}
    />,
  );
  return start;
}

describe('practice start screen', () => {
  it('says "N questions, no timer, answers show as you go" and starts nothing', () => {
    const start = draw(false);

    expect(screen.getByTestId('start-practice-intro').textContent).toBe(
      '3 questions, no timer, answers show as you go',
    );
    expect(screen.getByTestId('start-button').textContent).toBe('Start');
    expect(start).not.toHaveBeenCalled();
    expect(screen.queryByTestId('player-stub')).toBeNull();
  });

  it('Start calls the start action once, then draws the player with the answers so far', async () => {
    const start = draw(false);

    fireEvent.click(screen.getByTestId('start-button'));
    fireEvent.click(screen.getByTestId('start-button'));

    await waitFor(() => expect(screen.getByTestId('player-stub').textContent).toBe('att-1:1'));
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('skips the intro and shows Resume when a sitting is open', async () => {
    const start = draw(true);

    expect(screen.queryByTestId('start-practice-intro')).toBeNull();
    expect(screen.getByTestId('start-button').textContent).toBe('Resume');

    fireEvent.click(screen.getByTestId('start-button'));
    await waitFor(() => expect(screen.getByTestId('player-stub')).toBeTruthy());
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('says it could not start and lets the student try again', async () => {
    const start = vi
      .fn<() => Promise<ReturnType<typeof started>>>()
      .mockRejectedValueOnce(new Error('Request failed with status 502'))
      .mockResolvedValueOnce(started());
    draw(false, start);

    fireEvent.click(screen.getByTestId('start-button'));
    await waitFor(() => expect(screen.getByTestId('start-failed')).toBeTruthy());

    fireEvent.click(screen.getByTestId('start-button'));
    await waitFor(() => expect(screen.getByTestId('player-stub')).toBeTruthy());
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('speaks Hindi', () => {
    draw(false, undefined, 'hi');
    expect(screen.getByTestId('start-practice-intro').textContent).toBe(
      '3 प्रश्न, कोई टाइमर नहीं, उत्तर साथ-साथ दिखते हैं',
    );
  });
});
