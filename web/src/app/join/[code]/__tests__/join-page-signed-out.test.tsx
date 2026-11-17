/**
 * Issue 65-join-link-survives-sign-in: a signed-out student opening a join
 * link is sent to sign-in WITH the link, so signing in returns them to it.
 *
 * Session and reads are faked: no network, no key.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const readStudentContext = vi.fn();

vi.mock('@/lib/follows/student-page', () => ({
  readStudentContext: () => readStudentContext(),
}));

class Redirected extends Error {
  constructor(public to: string) {
    super('NEXT_REDIRECT');
  }
}
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Redirected(to);
  },
}));

const { default: JoinBatchPage } = await import('../page');

function open(code: string) {
  return JoinBatchPage({ params: Promise.resolve({ code }) });
}

async function redirectOf(code: string): Promise<string | null> {
  try {
    await open(code);
    return null;
  } catch (error) {
    if (error instanceof Redirected) return error.to;
    throw error;
  }
}

beforeEach(() => {
  readStudentContext.mockReset();
  readStudentContext.mockResolvedValue({
    session: null,
    configured: false,
    mode: 'en',
    examIds: [],
  });
});

describe('/join/<code> with nobody signed in', () => {
  it('sends the student to sign-in carrying the join link', async () => {
    expect(await redirectOf('ABC234')).toBe('/sign-in?next=%2Fjoin%2FABC234');
  });

  it('normalises a lower-case or spaced code in the link it carries', async () => {
    expect(await redirectOf('abc-234')).toBe('/sign-in?next=%2Fjoin%2FABC234');
  });

  it.each([
    ['//evil.com'],
    ['..%2F..%2Fevil'],
    ['%2F%2Fevil.com'],
    ['https%3A%2F%2Fevil.com'],
    ['javascript%3Aalert(1)'],
    ['%5Cevil.com'],
    ['%E0%A4%A'],
    ['O0I1O0'],
  ])('carries nothing for a code that cannot be a join code: %s', async (hostile) => {
    expect(await redirectOf(hostile)).toBe('/sign-in');
  });
});
