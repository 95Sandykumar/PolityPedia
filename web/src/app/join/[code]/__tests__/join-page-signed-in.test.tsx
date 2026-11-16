/**
 * Issue 65-join-link-survives-sign-in: a signed-in student opening a join link
 * sees whose batch it is before tapping Join.
 *
 * Session and reads are faked: no network, no key.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const TEACHER = '11111111-1111-4111-8111-111111111111';
const SESSION = {
  userId: '22222222-2222-4222-8222-222222222222',
  accessToken: 'student.access.token',
  refreshToken: 'student.refresh.token',
  expiresAt: 4_000_000_000,
};

const readStudentContext = vi.fn();
const previewJoin = vi.fn();
const createClient = vi.fn((_options: unknown) => ({ previewJoin }));

vi.mock('@/lib/follows/student-page', () => ({
  readStudentContext: () => readStudentContext(),
}));
vi.mock('@/lib/batches/supabase-batches-client', () => ({
  createSupabaseBatchesClient: (options: unknown) => createClient(options),
}));
vi.mock('next/navigation', () => ({
  redirect: () => {
    throw new Error('a signed-in student must not be redirected');
  },
}));

const { default: JoinBatchPage } = await import('../page');

async function open(code: string) {
  render(await JoinBatchPage({ params: Promise.resolve({ code }) }));
}

beforeEach(() => {
  readStudentContext.mockReset();
  previewJoin.mockReset();
  createClient.mockClear();
  readStudentContext.mockResolvedValue({
    session: SESSION,
    configured: true,
    mode: 'en',
    examIds: [],
  });
  previewJoin.mockResolvedValue({
    batchName: 'Morning batch',
    teacherId: TEACHER,
    teacherName: 'Polity Guru',
    setTitles: ['Full length set 1'],
  });
});

describe('/join/<code> for a signed-in student', () => {
  it('shows the teacher, the batch, the free sets and the scores line', async () => {
    await open('ABC234');
    expect(screen.getByText('Polity Guru')).toBeInTheDocument();
    expect(screen.getByText('Morning batch')).toBeInTheDocument();
    expect(screen.getByText('Full length set 1')).toBeInTheDocument();
    expect(screen.getByText('Your teacher will see your scores.')).toBeInTheDocument();
  });

  it('reads the preview with the STUDENT\'s own token and the cleaned code', async () => {
    await open('abc-234');
    expect(createClient).toHaveBeenCalledWith({
      accessToken: SESSION.accessToken,
      userId: SESSION.userId,
    });
    expect(previewJoin).toHaveBeenCalledWith('ABC234');
  });

  it('shows the plain join form for an unknown or archived code (the read gave null)', async () => {
    previewJoin.mockResolvedValue(null);
    await open('ABC234');
    expect(screen.queryByText('Your teacher will see your scores.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Join' })).toBeEnabled();
  });

  it('shows the plain join form when the read throws', async () => {
    previewJoin.mockRejectedValue(new Error('network'));
    await open('ABC234');
    expect(screen.getByRole('button', { name: 'Join' })).toBeEnabled();
  });

  it('makes no read for a code that cannot be a join code', async () => {
    await open('%E0%A4%A');
    expect(previewJoin).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Join code' })).toHaveValue('');
  });

  it('makes no read when Supabase is not configured', async () => {
    readStudentContext.mockResolvedValue({
      session: SESSION,
      configured: false,
      mode: 'en',
      examIds: [],
    });
    await open('ABC234');
    expect(previewJoin).not.toHaveBeenCalled();
  });
});
