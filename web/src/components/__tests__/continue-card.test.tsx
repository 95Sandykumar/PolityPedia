/**
 * Issue 69-continue-card: the "Continue" card on Home.
 *
 * It is the first thing a returning student sees when a sitting is still open:
 * the paper or test name, the mode, the question they are on, and one tap back
 * in. An exam past its deadline offers Submit instead of Resume.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ContinueCard } from '../continue-card';
import type { OpenAttempt } from '@/lib/attempts/open-attempt';

const TEACHER = '11111111-1111-4111-8111-111111111111';
const PAPER = '22222222-2222-4222-8222-222222222222';
const TEST = '33333333-3333-4333-8333-333333333333';
const ATTEMPT = '44444444-4444-4444-8444-444444444444';

const PRACTICE: OpenAttempt = {
  attemptId: ATTEMPT,
  kind: 'paper',
  mode: 'practice',
  title: 'UGC NET 2024 Shift 1',
  href: `/t/${TEACHER}/papers/${PAPER}/play`,
  questionNumber: 12,
  expired: false,
};

const EXAM: OpenAttempt = {
  attemptId: ATTEMPT,
  kind: 'test',
  mode: 'exam',
  title: 'Polity Test 3',
  href: `/t/${TEACHER}/mocks/${TEST}/play?mode=exam`,
  questionNumber: 5,
  expired: false,
};

describe('ContinueCard', () => {
  it('names the paper, the mode and the question, and resumes in one tap', () => {
    render(<ContinueCard open={PRACTICE} />);

    expect(screen.getByText('UGC NET 2024 Shift 1')).toBeTruthy();
    expect(screen.getByText(/practice/i)).toBeTruthy();
    expect(screen.getByText(/question 12/i)).toBeTruthy();

    const link = screen.getByRole('link', { name: /resume/i });
    expect(link.getAttribute('href')).toBe(`/t/${TEACHER}/papers/${PAPER}/play`);
  });

  it('keeps the mode in the mock test link, so an exam resumes as an exam', () => {
    render(<ContinueCard open={EXAM} />);

    expect(screen.getByText('Polity Test 3')).toBeTruthy();
    expect(screen.getByText(/exam/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /resume/i }).getAttribute('href')).toBe(
      `/t/${TEACHER}/mocks/${TEST}/play?mode=exam`,
    );
  });

  it('asks an expired exam sitting to be SUBMITTED, not resumed', () => {
    render(<ContinueCard open={{ ...EXAM, expired: true }} />);

    expect(screen.getByRole('link', { name: /submit your finished paper/i })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^resume$/i })).toBeNull();
  });

  it('names a saved-questions sitting, which has no paper or test title', () => {
    render(
      <ContinueCard
        open={{
          attemptId: ATTEMPT,
          kind: 'saved',
          mode: 'practice',
          title: null,
          href: `/saved/practise/${ATTEMPT}`,
          questionNumber: 3,
          expired: false,
        }}
      />,
    );

    expect(screen.getByText(/saved questions/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /resume/i }).getAttribute('href')).toBe(
      `/saved/practise/${ATTEMPT}`,
    );
  });

  it('never prefetches the link (B3)', () => {
    render(<ContinueCard open={PRACTICE} />);

    expect(screen.getByRole('link').getAttribute('data-prefetch')).not.toBe('true');
  });

  it('speaks Hindi in hi mode', () => {
    render(<ContinueCard open={PRACTICE} mode="hi" />);

    expect(screen.getByRole('link', { name: 'फिर से शुरू करें' })).toBeTruthy();
  });
});
