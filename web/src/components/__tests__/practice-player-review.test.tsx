/**
 * Issue 74-spaced-repetition: a right answer in the SAVED practise sitting
 * moves the question up the review ladder; an ordinary practice sitting does
 * not make that call at all (no wasted request per right answer, B8).
 *
 * `fetch` is stubbed: no network call and no key (web/CLAUDE.md).
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PracticePlayer } from '../practice-player';
import type { Question, QuestionOptions } from '@/lib/questions/types';

const ATTEMPT = '11111111-1111-4111-8111-111111111111';
const OPTIONS: QuestionOptions = ['A one', 'B two', 'C three', 'D four'];

const QUESTION: Question = {
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  teacherId: '22222222-2222-4222-8222-222222222222',
  paperId: '33333333-3333-4333-8333-333333333333',
  testId: null,
  number: 1,
  stem: 'Question 1',
  options: OPTIONS,
  correctIdx: 1,
  teacherExplanation: null,
  topicId: null,
  lang: 'en',
  imagePath: null,
  checked: true,
  status: 'live',
};

function stubFetch() {
  const fn = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

function urls(fn: ReturnType<typeof stubFetch>): string[] {
  return fn.mock.calls.map((call) => String((call as unknown as [string])[0]));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PracticePlayer and the review schedule', () => {
  it('reports a right answer to the review route when scheduleReviews is on', async () => {
    const fetchFn = stubFetch();
    render(
      <PracticePlayer questions={[QUESTION]} attemptId={ATTEMPT} mode="en" scheduleReviews />,
    );

    fireEvent.click(screen.getAllByTestId('player-option')[1]);

    await waitFor(() => expect(urls(fetchFn)).toContain('/api/saved/review'));
    const call = fetchFn.mock.calls.find(
      (one) => String((one as unknown as [string])[0]) === '/api/saved/review',
    ) as unknown as [string, RequestInit];
    expect(JSON.parse(String(call[1].body))).toEqual({ questionId: QUESTION.id, correct: true });
  });

  it('does not report a wrong answer to the review route: saving it already resets it', async () => {
    const fetchFn = stubFetch();
    render(
      <PracticePlayer questions={[QUESTION]} attemptId={ATTEMPT} mode="en" scheduleReviews />,
    );

    fireEvent.click(screen.getAllByTestId('player-option')[0]);

    await waitFor(() => expect(urls(fetchFn)).toContain('/api/saved'));
    expect(urls(fetchFn)).not.toContain('/api/saved/review');
  });

  it('makes no review call in an ordinary practice sitting', async () => {
    const fetchFn = stubFetch();
    render(<PracticePlayer questions={[QUESTION]} attemptId={ATTEMPT} mode="en" />);

    fireEvent.click(screen.getAllByTestId('player-option')[1]);
    // Let any call that was going to happen happen.
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(urls(fetchFn)).not.toContain('/api/saved/review');
  });
});
