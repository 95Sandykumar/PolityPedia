/**
 * The Me tab links to My purchases (issue 62-prepay-card-and-my-purchases).
 *
 * Only for somebody who is signed in: a signed-out visitor has no purchases to
 * list. The link is `prefetch={false}` like every link in this app (B3), which
 * shows as the absence of a prefetch hint in the rendered anchor.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const decodeSession = vi.fn();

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
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/me',
}));

const { default: MePage } = await import('@/app/(student)/me/page');

const SESSION = {
  userId: '44444444-4444-4444-8444-444444444444',
  accessToken: 'student.access.token',
  refreshToken: 'student.refresh.token',
  expiresAt: 4_000_000_000,
};

beforeEach(() => {
  decodeSession.mockReset().mockReturnValue(SESSION);
});

describe('/me', () => {
  it('links a signed-in student to My purchases', async () => {
    render(await MePage());
    const link = screen.getByRole('link', { name: /My purchases/ });
    expect(link).toHaveAttribute('href', '/me/purchases');
  });

  it('shows no My purchases link to a signed-out visitor', async () => {
    decodeSession.mockReturnValue(null);
    render(await MePage());
    expect(screen.queryByRole('link', { name: /My purchases/ })).not.toBeInTheDocument();
  });
});
