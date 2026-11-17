/**
 * The exam START SCREEN (ticket 59-start-screen-and-submit-confirm).
 *
 * Opening an exam test shows how long and how many, the marking and "you
 * cannot pause", and nothing starts until Start is tapped. When a sitting is
 * already open it skips the intro and offers Resume. The start call is a fake
 * and the player is stubbed: no network call, no key (web/CLAUDE.md).
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ExamIntro, ExamLoad } from '@/lib/exam/types';
import { ExamRequestError } from '@/lib/exam/browser-exam-client';

vi.mock('../mock-exam-player', () => ({
  MockExamPlayer: (props: { attemptId: string }) => (
    <div data-testid="player-stub">{props.attemptId}</div>
  ),
}));

import { ExamStart } from '../exam-start';

const TEST = '33333333-3333-4333-8333-333333333333';

const READY: ExamIntro = {
  state: 'ready',
  questionCount: 100,
  durationMin: 120,
  marking: { marksCorrect: 4, marksWrong: -1 },
  heading: 'CUET PG',
};

function load(over: Partial<ExamLoad> = {}): ExamLoad {
  return {
    questions: [],
    attempt: {
      id: 'att-1',
      userId: 'u',
      paperId: null,
      testId: TEST,
      mode: 'exam',
      topicId: null,
      deadlineAt: '2026-11-16T12:00:00.000Z',
      submittedAt: null,
      score: null,
    },
    answers: [],
    marking: READY.marking,
    heading: 'CUET PG',
    durationMin: 120,
    revealed: false,
    ...over,
  };
}

function draw(intro: ExamIntro, start = vi.fn(async () => load()), mode: 'en' | 'hi' = 'en') {
  render(
    <ExamStart
      intro={intro}
      testId={TEST}
      topicId={null}
      mode={mode}
      start={start}
      nextHref="/next"
      reviewHref="/review"
    />,
  );
  return start;
}

describe('exam start screen', () => {
  it('shows questions, minutes, marking and "you cannot pause", and starts nothing', () => {
    const start = draw(READY);

    expect(screen.getByTestId('start-questions').textContent).toBe('100 questions');
    expect(screen.getByTestId('start-minutes').textContent).toBe('120 minutes');
    expect(screen.getByTestId('start-marking').textContent).toContain('+4');
    expect(screen.getByTestId('start-marking').textContent).toContain('-1');
    expect(screen.getByTestId('start-no-pause').textContent).toContain('cannot pause');
    expect(screen.getByTestId('start-button').textContent).toBe('Start');
    expect(start).not.toHaveBeenCalled();
    expect(screen.queryByTestId('player-stub')).toBeNull();
  });

  it('says no marks are lost when there is no negative marking', () => {
    draw({ ...READY, marking: { marksCorrect: 1, marksWrong: 0 } });
    expect(screen.getByTestId('start-marking').textContent).toContain('no marks lost');
  });

  it('Start calls the start action once and then draws the player', async () => {
    const start = draw(READY);

    fireEvent.click(screen.getByTestId('start-button'));
    fireEvent.click(screen.getByTestId('start-button'));

    await waitFor(() => expect(screen.getByTestId('player-stub').textContent).toBe('att-1'));
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('skips the intro and shows Resume when a sitting is already open', async () => {
    const start = draw({ ...READY, state: 'resume' });

    expect(screen.queryByTestId('start-questions')).toBeNull();
    expect(screen.queryByTestId('start-no-pause')).toBeNull();
    expect(screen.getByTestId('start-button').textContent).toBe('Resume');

    fireEvent.click(screen.getByTestId('start-button'));
    await waitFor(() => expect(screen.getByTestId('player-stub')).toBeTruthy());
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('says it could not start, and lets the student try again', async () => {
    const start = vi
      .fn<() => Promise<ExamLoad>>()
      .mockRejectedValueOnce(new ExamRequestError(502))
      .mockResolvedValueOnce(load());
    draw(READY, start);

    fireEvent.click(screen.getByTestId('start-button'));
    await waitFor(() => expect(screen.getByTestId('start-failed')).toBeTruthy());

    fireEvent.click(screen.getByTestId('start-button'));
    await waitFor(() => expect(screen.getByTestId('player-stub')).toBeTruthy());
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('shows the archived wording on a 409', async () => {
    draw(READY, vi.fn(async () => Promise.reject(new ExamRequestError(409))));

    fireEvent.click(screen.getByTestId('start-button'));

    await waitFor(() =>
      expect(screen.getByTestId('start-locked').textContent).toContain('archived'),
    );
  });

  it('shows the locked wording when the server hands back no sitting', async () => {
    draw(READY, vi.fn(async () => load({ attempt: null })));

    fireEvent.click(screen.getByTestId('start-button'));

    await waitFor(() =>
      expect(screen.getByTestId('start-locked').textContent).toBe('This test is locked'),
    );
  });

  it('speaks Hindi', () => {
    draw(READY, vi.fn(async () => load()), 'hi');
    expect(screen.getByTestId('start-questions').textContent).toBe('100 प्रश्न');
    expect(screen.getByTestId('start-button').textContent).toBe('शुरू करें');
  });
});
