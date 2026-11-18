/**
 * Home wiring for issue 69-continue-card.
 *
 * Definition of done: Home shows "Continue" as its FIRST card when the student
 * has an open (not submitted) attempt. An exam sitting past its deadline shows
 * "Submit your finished paper" instead. No open attempt: no card.
 *
 * The component test proves the card draws; this proves the PAGE decides when,
 * and that the card is first. The readers are faked, so nothing here touches
 * the network and no real key exists in the suite (web/CLAUDE.md).
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const readStudentContext = vi.fn();
const readFollowedTeachersResult = vi.fn();
const readOpenAttempt = vi.fn();

vi.mock('@/lib/follows/student-page', () => ({
  readStudentContext: () => readStudentContext(),
  readFollowedTeachersResult: (...args: unknown[]) => readFollowedTeachersResult(...args),
}));
vi.mock('@/lib/attempts/open-attempt', () => ({
  readOpenAttempt: (...args: unknown[]) => readOpenAttempt(...args),
}));
vi.mock('@/lib/mocks/free-sample', () => ({
  readFreeSample: async () => ({ ok: true, data: null }),
}));
vi.mock('@/lib/posts/server-posts', () => ({
  readHomePostsResult: async () => ({ ok: true, data: [] }),
}));
vi.mock('../_data/student-ui-data', () => ({ readHomeExam: async () => null }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { default: HomePage } = await import('@/app/(student)/page');

const SESSION = {
  userId: '11111111-1111-4111-8111-111111111111',
  accessToken: 'student.access.token',
  refreshToken: 'student.refresh.token',
  expiresAt: 4_000_000_000,
};
const EXAM = '22222222-2222-4222-8222-222222222222';
const TEACHER = '44444444-4444-4444-8444-444444444444';
const PAPER = '55555555-5555-4555-8555-555555555555';
const ATTEMPT = '66666666-6666-4666-8666-666666666666';

const OPEN = {
  attemptId: ATTEMPT,
  kind: 'paper',
  mode: 'practice',
  title: 'UGC NET 2024 Shift 1',
  href: `/t/${TEACHER}/papers/${PAPER}/play`,
  questionNumber: 12,
  expired: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  readStudentContext.mockResolvedValue({
    session: SESSION,
    configured: true,
    mode: 'en',
    examIds: [EXAM],
  });
  readFollowedTeachersResult.mockResolvedValue({ ok: true, data: [] });
  readOpenAttempt.mockResolvedValue({ ok: true, data: OPEN });
});

describe('Home continue card', () => {
  it('shows Continue for an open sitting, one tap back into the player', async () => {
    render(await HomePage());

    expect(screen.getByText('UGC NET 2024 Shift 1')).toBeTruthy();
    expect(screen.getByRole('link', { name: /resume/i }).getAttribute('href')).toBe(
      `/t/${TEACHER}/papers/${PAPER}/play`,
    );
    expect(readOpenAttempt).toHaveBeenCalledWith(SESSION);
  });

  it('puts the card FIRST, above every other card on Home', async () => {
    const { container } = render(await HomePage());

    const first = container.querySelectorAll('section')[0];
    expect(first?.getAttribute('aria-label')).toBe('Continue');
  });

  it('asks an expired exam sitting to be submitted', async () => {
    readOpenAttempt.mockResolvedValue({
      ok: true,
      data: { ...OPEN, kind: 'test', mode: 'exam', expired: true },
    });

    render(await HomePage());

    expect(screen.getByRole('link', { name: /submit your finished paper/i })).toBeTruthy();
  });

  it('shows no card when nothing is open', async () => {
    readOpenAttempt.mockResolvedValue({ ok: true, data: null });

    render(await HomePage());

    expect(screen.queryByRole('link', { name: /resume/i })).toBeNull();
  });

  it('shows no card when the open-sitting read FAILED', async () => {
    readOpenAttempt.mockResolvedValue({ ok: false });

    render(await HomePage());

    expect(screen.queryByRole('link', { name: /resume/i })).toBeNull();
  });

  it('shows no card to a signed-out visitor, and makes no read', async () => {
    readStudentContext.mockResolvedValue({
      session: null,
      configured: true,
      mode: 'en',
      examIds: [],
    });

    render(await HomePage());

    expect(screen.queryByRole('link', { name: /resume/i })).toBeNull();
    expect(readOpenAttempt).not.toHaveBeenCalled();
  });
});
