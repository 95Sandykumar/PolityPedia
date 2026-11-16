/**
 * Me > My purchases wiring (issue 62-prepay-card-and-my-purchases).
 *
 * The component tests prove the list draws the rows it is given. This proves
 * the PAGE hands it the right ones, passes a failed read on as a failed read,
 * and that the Me tab links to it. The readers are faked, so nothing here
 * touches the network and no real key exists in the suite (web/CLAUDE.md).
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PurchaseRow } from '@/lib/purchases/my-purchases';

const readStudentContext = vi.fn();
const readMyPurchases = vi.fn();

vi.mock('@/lib/follows/student-page', () => ({
  readStudentContext: () => readStudentContext(),
}));
vi.mock('@/lib/purchases/my-purchases', () => ({
  readMyPurchases: (...args: unknown[]) => readMyPurchases(...args),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { default: PurchasesPage } = await import('@/app/(student)/me/purchases/page');

const SESSION = {
  userId: '44444444-4444-4444-8444-444444444444',
  accessToken: 'student.access.token',
  refreshToken: 'student.refresh.token',
  expiresAt: 4_000_000_000,
};

const ROW: PurchaseRow = {
  id: 'p1',
  setTitle: 'UGC NET set 1',
  amountInr: 299,
  status: 'paid',
  createdAt: '2026-11-01T08:00:00Z',
  accessUntil: '2027-03-31T00:00:00+00:00',
};

beforeEach(() => {
  readStudentContext
    .mockReset()
    .mockResolvedValue({ session: SESSION, configured: true, mode: 'en', examIds: [] });
  readMyPurchases.mockReset().mockResolvedValue({ ok: true, data: [ROW] });
});

describe('/me/purchases', () => {
  it('reads with the signed-in session and draws the rows', async () => {
    render(await PurchasesPage());

    expect(readMyPurchases).toHaveBeenCalledWith(SESSION);
    expect(screen.getByRole('heading', { name: 'My purchases' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'UGC NET set 1' })).toBeInTheDocument();
  });

  it('links back to Me', async () => {
    render(await PurchasesPage());
    expect(screen.getByRole('link', { name: /Back to Me/ })).toHaveAttribute('href', '/me');
  });

  it('shows the friendly empty text when the read worked and found nothing', async () => {
    readMyPurchases.mockResolvedValue({ ok: true, data: [] });
    render(await PurchasesPage());
    expect(screen.getByText('You have not bought a mock set yet.')).toBeInTheDocument();
  });

  it('shows the shared error state, never the empty text, when the read FAILED', async () => {
    readMyPurchases.mockResolvedValue({ ok: false });
    render(await PurchasesPage());

    expect(screen.queryByText('You have not bought a mock set yet.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('asks a signed-out visitor to sign in and reads nothing', async () => {
    readStudentContext.mockResolvedValue({ session: null, configured: false, mode: 'en', examIds: [] });
    render(await PurchasesPage());

    expect(readMyPurchases).not.toHaveBeenCalled();
    expect(screen.getByText('Sign in to see your purchases.')).toBeInTheDocument();
  });
});
