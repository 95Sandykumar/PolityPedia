/**
 * Home wiring for issue 68-free-test-card-and-mock-list-cleanup.
 *
 * Definition of done 1: a student who follows NOBODY sees "Start your free
 * test", linking to the first live free sample for their exam. No free sample
 * for the exam: no card. The component test proves the card draws; this proves
 * the PAGE decides when, which is the half the component cannot see.
 *
 * The readers are faked, so nothing here touches the network and no real key
 * exists in the suite (web/CLAUDE.md).
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const readStudentContext = vi.fn();
const readFollowedTeachersResult = vi.fn();
const readFreeSample = vi.fn();

vi.mock('@/lib/follows/student-page', () => ({
  readStudentContext: () => readStudentContext(),
  readFollowedTeachersResult: (...args: unknown[]) => readFollowedTeachersResult(...args),
}));
vi.mock('@/lib/mocks/free-sample', () => ({
  readFreeSample: (...args: unknown[]) => readFreeSample(...args),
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
const TEST = '55555555-5555-4555-8555-555555555555';
const SAMPLE = { testId: TEST, teacherId: TEACHER, title: 'Polity Test 1' };

const FOLLOWED = {
  userId: TEACHER,
  identityMode: 'alias',
  displayName: 'Polity Guru',
  avatarPath: null,
  bioEn: null,
  bioHi: null,
  videosVisible: true,
};

const CARD_NAME = /start your free test/i;

beforeEach(() => {
  vi.clearAllMocks();
  readStudentContext.mockResolvedValue({ session: SESSION, configured: true, mode: 'en', examIds: [EXAM] });
  readFollowedTeachersResult.mockResolvedValue({ ok: true, data: [] });
  readFreeSample.mockResolvedValue({ ok: true, data: SAMPLE });
});

describe('Home free test card', () => {
  it('shows the card to a student who follows nobody, linking to the free sample', async () => {
    render(await HomePage());

    const link = screen.getByRole('link', { name: CARD_NAME });
    expect(link.getAttribute('href')).toBe(`/t/${TEACHER}/mocks/${TEST}/play?mode=practice`);
    expect(readFreeSample).toHaveBeenCalledWith(SESSION, [EXAM]);
  });

  it('shows no card when the exam has no free sample', async () => {
    readFreeSample.mockResolvedValue({ ok: true, data: null });

    render(await HomePage());

    expect(screen.queryByRole('link', { name: CARD_NAME })).toBeNull();
  });

  it('shows no card when the free sample read failed', async () => {
    readFreeSample.mockResolvedValue({ ok: false });

    render(await HomePage());

    expect(screen.queryByRole('link', { name: CARD_NAME })).toBeNull();
  });

  it('shows no card, and makes no free sample read, once the student follows a teacher', async () => {
    readFollowedTeachersResult.mockResolvedValue({ ok: true, data: [FOLLOWED] });

    render(await HomePage());

    expect(screen.queryByRole('link', { name: CARD_NAME })).toBeNull();
    expect(readFreeSample).not.toHaveBeenCalled();
  });

  it('shows no card when the follows read FAILED (we do not know they follow nobody)', async () => {
    readFollowedTeachersResult.mockResolvedValue({ ok: false });

    render(await HomePage());

    expect(screen.queryByRole('link', { name: CARD_NAME })).toBeNull();
    expect(readFreeSample).not.toHaveBeenCalled();
  });

  it('shows no card to a signed-out visitor (the landing), with no read', async () => {
    readStudentContext.mockResolvedValue({ session: null, configured: true, mode: 'en', examIds: [] });

    render(await HomePage());

    expect(screen.queryByRole('link', { name: CARD_NAME })).toBeNull();
    expect(readFreeSample).not.toHaveBeenCalled();
  });
});
