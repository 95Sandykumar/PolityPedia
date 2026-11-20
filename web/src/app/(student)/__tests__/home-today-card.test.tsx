/**
 * Home wiring and card ORDER for issue 75-today-card.
 *
 * Definition of done: the order on Home is Continue, Today, exam countdown,
 * teachers, notices. The component test proves the card draws; this proves the
 * PAGE reads the due list, puts the card in the right place, and draws no card
 * at all when the read FAILED.
 *
 * Every reader is faked, so nothing here touches the network (web/CLAUDE.md).
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictionary } from '@/lib/i18n';

const readStudentContext = vi.fn();
const readFollowedTeachersResult = vi.fn();
const readDueTodayResult = vi.fn();
const readOpenAttempt = vi.fn();
const readHomeExam = vi.fn();

vi.mock('@/lib/follows/student-page', () => ({
  readStudentContext: () => readStudentContext(),
  readFollowedTeachersResult: (...args: unknown[]) => readFollowedTeachersResult(...args),
}));
vi.mock('@/lib/saved/due-today', async (importOriginal) => {
  const real = (await importOriginal()) as Record<string, unknown>;
  return { ...real, readDueTodayResult: (...args: unknown[]) => readDueTodayResult(...args) };
});
vi.mock('@/lib/attempts/open-attempt', () => ({
  readOpenAttempt: (...args: unknown[]) => readOpenAttempt(...args),
}));
vi.mock('@/lib/mocks/free-sample', () => ({
  readFreeSample: async () => ({ ok: true, data: null }),
}));
vi.mock('@/lib/posts/server-posts', () => ({
  readHomePostsResult: async () => ({ ok: true, data: [] }),
}));
vi.mock('../_data/student-ui-data', () => ({ readHomeExam: (...a: unknown[]) => readHomeExam(...a) }));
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

const FOLLOWED = {
  userId: TEACHER,
  displayName: 'Dr Sharma',
  avatarPath: null,
  videosVisible: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  readStudentContext.mockResolvedValue({
    session: SESSION,
    configured: true,
    mode: 'en',
    examIds: [EXAM],
  });
  readFollowedTeachersResult.mockResolvedValue({ ok: true, data: [FOLLOWED] });
  readDueTodayResult.mockResolvedValue({ ok: true, data: { count: 3, items: [] } });
  readOpenAttempt.mockResolvedValue({ ok: true, data: null });
  readHomeExam.mockResolvedValue({
    exam: { examId: EXAM, name: 'UGC NET', nameHi: 'यूजीसी नेट', date: '2026-12-01' },
    teacherName: 'Dr Sharma',
    daysLeft: 13,
  });
});

describe('Home Today card', () => {
  it('shows the due count read on the server', async () => {
    render(await HomePage());

    expect(screen.getByText('3 questions due')).toBeTruthy();
    expect(readDueTodayResult).toHaveBeenCalledWith(SESSION);
  });

  it('comes before the exam countdown', async () => {
    const { container } = render(await HomePage());

    const labels = [...container.querySelectorAll('section')].map((one) =>
      one.getAttribute('aria-label'),
    );
    // Nothing is open in this test, so Today is the first card of the page.
    expect(labels[0]).toBe(dictionary.en['today.title']);
    expect(labels[1]).toBe(dictionary.en['portfolio.nextExam']);
  });

  it('comes SECOND, under Continue, when a sitting is still open', async () => {
    readOpenAttempt.mockResolvedValue({
      ok: true,
      data: {
        attemptId: '66666666-6666-4666-8666-666666666666',
        kind: 'paper',
        mode: 'practice',
        title: 'UGC NET 2024 Shift 1',
        href: `/t/${TEACHER}/papers/55555555-5555-4555-8555-555555555555/play`,
        questionNumber: 12,
        expired: false,
      },
    });

    const { container } = render(await HomePage());

    const labels = [...container.querySelectorAll('section')].map((one) =>
      one.getAttribute('aria-label'),
    );
    expect(labels.slice(0, 3)).toEqual([
      dictionary.en['continue.title'],
      dictionary.en['today.title'],
      dictionary.en['portfolio.nextExam'],
    ]);
  });

  it('says "all caught up" with nothing due, and links to the one teacher mocks', async () => {
    readDueTodayResult.mockResolvedValue({ ok: true, data: { count: 0, items: [] } });

    render(await HomePage());

    expect(screen.getByText(dictionary.en['today.caughtUp'])).toBeTruthy();
    expect(
      screen.getByRole('link', { name: dictionary.en['today.mocks'] }).getAttribute('href'),
    ).toBe(`/t/${TEACHER}/mocks`);
  });

  it('draws NO card when the due read FAILED: a failure is not "caught up"', async () => {
    readDueTodayResult.mockResolvedValue({ ok: false });

    render(await HomePage());

    expect(screen.queryByText(dictionary.en['today.caughtUp'])).toBeNull();
    expect(screen.queryByText('3 questions due')).toBeNull();
  });

  it('draws no card and makes NO read for a signed-out visitor', async () => {
    readStudentContext.mockResolvedValue({
      session: null,
      configured: true,
      mode: 'en',
      examIds: [],
    });

    render(await HomePage());

    expect(screen.queryByText(dictionary.en['today.caughtUp'])).toBeNull();
    expect(readDueTodayResult).not.toHaveBeenCalled();
  });
});
