/**
 * Me shows "Your progress" (issue 70b-progress-in-me).
 *
 * The section's own three states are proved in
 * `src/components/__tests__/progress-section.test.tsx`. THIS file proves the
 * wiring: the Me page reads the progress with the signed-in student's session,
 * ONCE (B8), and hands the result to the section. A signed-out visitor is read
 * for nothing and sees no section.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictionary } from '@/lib/i18n';
import { ACTIVITY_DAYS } from '@/lib/progress/student-page';
import { readFailed, readOk } from '@/lib/read-result';

const decodeSession = vi.fn();
const readStudentProgressResult = vi.fn();

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => ({ value: 'cookie' }) }),
}));
vi.mock('@/lib/auth/session', () => ({
  SESSION_COOKIE: 'session',
  decodeSession: (...args: unknown[]) => decodeSession(...args),
}));
vi.mock('@/lib/exams/supabase-exams-client', () => ({
  createSupabaseExamsClient: () => ({
    isConfigured: () => true,
    readStudentState: async () => ({ lang: 'en', hasExams: true, examIds: [] }),
  }),
}));
vi.mock('../_data/student-ui-data', () => ({
  emailFromToken: () => 'student@example.com',
  readPlanState: async () => ({ plan: null, validUntil: null }),
}));
vi.mock('@/lib/progress/student-page', async () => {
  const real = await import('@/lib/progress/student-page');
  return {
    ...real,
    readStudentProgressResult: (...args: unknown[]) => readStudentProgressResult(...args),
  };
});
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/me',
}));

const { default: MePage } = await import('@/app/(student)/me/page');

const en = dictionary.en;

const SESSION = {
  userId: '44444444-4444-4444-8444-444444444444',
  accessToken: 'student.access.token',
  refreshToken: 'student.refresh.token',
  expiresAt: 4_000_000_000,
};

const PROGRESS = {
  testsTaken: 7,
  answersGiven: 210,
  answersRight: 147,
  accuracyPercent: 70,
  currentStreak: 5,
  activity: Array.from({ length: ACTIVITY_DAYS }, (_unused, index) => ({
    day: `2026-11-${String(5 + index).padStart(2, '0')}`,
    answered: index,
  })),
};

beforeEach(() => {
  decodeSession.mockReset().mockReturnValue(SESSION);
  readStudentProgressResult.mockReset().mockResolvedValue(readOk(PROGRESS));
});

describe('/me "Your progress"', () => {
  it('shows the numbers and the 14 day strip for a signed-in student', async () => {
    render(await MePage());

    expect(screen.getByText(en['progress.title'])).toBeInTheDocument();
    expect(screen.getByTestId('progress-tests')).toHaveTextContent('7');
    expect(screen.getByTestId('progress-accuracy')).toHaveTextContent('70%');
    expect(screen.getByTestId('progress-streak')).toHaveTextContent('5');
    expect(screen.getAllByTestId('progress-day')).toHaveLength(ACTIVITY_DAYS);
  });

  it('reads it ONCE, with the student own session (B8)', async () => {
    render(await MePage());

    expect(readStudentProgressResult).toHaveBeenCalledTimes(1);
    expect(readStudentProgressResult).toHaveBeenCalledWith(SESSION);
  });

  it('shows the read-error state with Retry when the read failed, not zeros', async () => {
    readStudentProgressResult.mockResolvedValue(readFailed());
    render(await MePage());

    expect(screen.getByText(en['read.failed'])).toBeInTheDocument();
    expect(screen.getByRole('button', { name: en['read.retry'] })).toBeInTheDocument();
    expect(screen.queryByTestId('progress-tests')).not.toBeInTheDocument();
  });

  it('shows the friendly empty state to a brand new student', async () => {
    readStudentProgressResult.mockResolvedValue(
      readOk({
        testsTaken: 0,
        answersGiven: 0,
        answersRight: 0,
        accuracyPercent: 0,
        currentStreak: 0,
        activity: PROGRESS.activity.map((one) => ({ ...one, answered: 0 })),
      }),
    );
    render(await MePage());

    expect(screen.getByText(en['progress.empty'])).toBeInTheDocument();
    expect(screen.queryByTestId('progress-tests')).not.toBeInTheDocument();
  });

  it('reads nothing and shows no section to a signed-out visitor', async () => {
    decodeSession.mockReturnValue(null);
    render(await MePage());

    expect(readStudentProgressResult).not.toHaveBeenCalled();
    expect(screen.queryByText(en['progress.title'])).not.toBeInTheDocument();
  });
});
