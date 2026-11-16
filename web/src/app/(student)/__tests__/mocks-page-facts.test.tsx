/**
 * The Mock tests page hands the facts card the right facts
 * (issue 62-prepay-card-and-my-purchases).
 *
 * The component tests prove the card draws what it is given. This proves the
 * PAGE reads the facts for the LOCKED sets only, and passes a failed read on as
 * a failed read. The readers are faked, so nothing here touches the network and
 * no real key exists in the suite (web/CLAUDE.md).
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildMockRows } from '@/lib/set-access/types';
import { buildSetFacts } from '@/lib/set-facts/types';

const readStudentContext = vi.fn();
const readMockListResult = vi.fn();
const readSetFacts = vi.fn();

vi.mock('@/lib/follows/student-page', () => ({
  readStudentContext: () => readStudentContext(),
}));
vi.mock('@/lib/set-access/student-page', () => ({
  readMockListResult: (...args: unknown[]) => readMockListResult(...args),
}));
vi.mock('@/lib/set-facts/reader', () => ({
  readSetFacts: (...args: unknown[]) => readSetFacts(...args),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { default: MocksPage } = await import('@/app/(student)/t/[teacherId]/mocks/page');

const TEACHER = '11111111-1111-4111-8111-111111111111';
const LOCKED = '22222222-2222-4222-8222-222222222222';
const OWNED = '33333333-3333-4333-8333-333333333333';
const SESSION = {
  userId: '44444444-4444-4444-8444-444444444444',
  accessToken: 'student.access.token',
  refreshToken: 'student.refresh.token',
  expiresAt: 4_000_000_000,
};

const ROWS = buildMockRows({
  sets: [
    { id: LOCKED, title: 'Locked set', priceInr: 349 },
    { id: OWNED, title: 'Owned set', priceInr: 299 },
  ],
  tests: [],
  access: [{ setId: OWNED, source: 'admin' as const, validUntil: 'infinity' }],
});

const FACTS = buildSetFacts({
  setId: LOCKED,
  priceInr: 349,
  durations: [60],
  questionCount: 120,
  exam: null,
  nextExamDate: null,
  now: new Date('2026-11-16T10:00:00.000Z'),
});

function draw() {
  return MocksPage({ params: Promise.resolve({ teacherId: TEACHER }) }).then((page) => render(page));
}

beforeEach(() => {
  readStudentContext
    .mockReset()
    .mockResolvedValue({ session: SESSION, configured: true, mode: 'en', examIds: [] });
  readMockListResult.mockReset().mockResolvedValue({ ok: true, data: ROWS });
  readSetFacts.mockReset().mockResolvedValue({ ok: true, data: { [LOCKED]: FACTS } });
});

describe('/t/<teacher>/mocks facts wiring', () => {
  it('reads facts for the locked set only, never for one the student owns', async () => {
    await draw();

    expect(readSetFacts).toHaveBeenCalledTimes(1);
    expect(readSetFacts.mock.calls[0][1]).toEqual([LOCKED]);
    expect(screen.getAllByRole('heading', { name: 'Before you pay' })).toHaveLength(1);
  });

  it('makes no facts request when every set is already owned', async () => {
    readMockListResult.mockResolvedValue({
      ok: true,
      data: ROWS.filter((row) => row.id === OWNED),
    });
    await draw();
    expect(readSetFacts).not.toHaveBeenCalled();
  });

  it('says the details could not be loaded when the facts read failed', async () => {
    readSetFacts.mockResolvedValue({ ok: false });
    await draw();

    expect(
      screen.getByText('Test details could not be loaded. Refresh to try again.'),
    ).toBeInTheDocument();
    // The set can still be bought: the price and Unlock came from the list read.
    expect(screen.getByRole('button', { name: 'Unlock Rs 349' })).toBeInTheDocument();
  });

  it('makes no facts request when the list itself failed', async () => {
    readMockListResult.mockResolvedValue({ ok: false });
    await draw();
    expect(readSetFacts).not.toHaveBeenCalled();
  });
});
