/**
 * Home wiring for issue 71-exam-countdown-own-exam.
 *
 * Definition of done: the countdown is for the student's OWN exams, and there
 * is NO card when no followed teacher has a date for one of them. The reader
 * test proves which row is picked; this proves the PAGE hands the student's
 * chosen exam ids over in the first place, which is the half the reader cannot
 * see.
 *
 * The readers are faked, so nothing here touches the network and no real key
 * exists in the suite (web/CLAUDE.md).
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const readStudentContext = vi.fn();
const readFollowedTeachersResult = vi.fn();
const readHomeExam = vi.fn();

vi.mock('@/lib/follows/student-page', () => ({
  readStudentContext: () => readStudentContext(),
  readFollowedTeachersResult: (...args: unknown[]) => readFollowedTeachersResult(...args),
}));
vi.mock('../_data/student-ui-data', () => ({
  readHomeExam: (...args: unknown[]) => readHomeExam(...args),
}));
vi.mock('@/lib/attempts/open-attempt', () => ({
  readOpenAttempt: async () => ({ ok: true, data: null }),
}));
vi.mock('@/lib/mocks/free-sample', () => ({
  readFreeSample: async () => ({ ok: true, data: null }),
}));
vi.mock('@/lib/posts/server-posts', () => ({
  readHomePostsResult: async () => ({ ok: true, data: [] }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { default: HomePage } = await import('@/app/(student)/page');

const SESSION = {
  userId: '11111111-1111-4111-8111-111111111111',
  accessToken: 'student.access.token',
  refreshToken: 'student.refresh.token',
  expiresAt: 4_000_000_000,
};
const NET = 'a4000001-0000-4000-8000-000000000001';
const TEACHER = '44444444-4444-4444-8444-444444444444';

const FOLLOWED = {
  userId: TEACHER,
  identityMode: 'alias',
  displayName: 'Polity Guru',
  avatarPath: null,
  bioEn: null,
  bioHi: null,
  videosVisible: true,
};

const HOME_EXAM = {
  exam: {
    label: 'NET',
    nameEn: 'UGC NET Political Science',
    nameHi: 'यूजीसी नेट राजनीति विज्ञान',
    date: '2026-12-18',
  },
  teacherName: 'Polity Guru',
  daysLeft: 17,
};

beforeEach(() => {
  vi.clearAllMocks();
  readStudentContext.mockResolvedValue({
    session: SESSION,
    configured: true,
    mode: 'en',
    examIds: [NET],
  });
  readFollowedTeachersResult.mockResolvedValue({ ok: true, data: [FOLLOWED] });
  readHomeExam.mockResolvedValue(HOME_EXAM);
});

describe('Home exam countdown', () => {
  it('asks for the date with the student’s OWN exam ids', async () => {
    render(await HomePage());

    expect(readHomeExam).toHaveBeenCalledWith(SESSION, [FOLLOWED], [NET]);
  });

  it('draws the countdown and the teacher whose date it is', async () => {
    render(await HomePage());

    expect(screen.getByText('17')).toBeTruthy();
    expect(screen.getByText('days left')).toBeTruthy();
    expect(screen.getByText('NET')).toBeTruthy();
  });

  it('hides the card when no followed teacher has a date for their exam', async () => {
    readHomeExam.mockResolvedValue(null);

    render(await HomePage());

    expect(screen.queryByText('days left')).toBeNull();
    expect(screen.queryByText('NET')).toBeNull();
  });

  it('asks with an empty list when the student picked no exam, so no card is drawn', async () => {
    readStudentContext.mockResolvedValue({
      session: SESSION,
      configured: true,
      mode: 'en',
      examIds: [],
    });
    readHomeExam.mockResolvedValue(null);

    render(await HomePage());

    expect(readHomeExam).toHaveBeenCalledWith(SESSION, [FOLLOWED], []);
    expect(screen.queryByText('days left')).toBeNull();
  });
});
