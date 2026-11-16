/**
 * Me > My purchases (issue 62-prepay-card-and-my-purchases, definition of done 3).
 *
 * "Me has 'My purchases': set name, date, amount, status (paid or refunded),
 * access until, and a support link from the same constant."
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MyPurchasesList } from '../my-purchases-list';
import type { PurchaseRow } from '@/lib/purchases/my-purchases';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const PAID: PurchaseRow = {
  id: 'p1',
  setTitle: 'UGC NET set 1',
  amountInr: 299,
  status: 'paid',
  createdAt: '2026-11-01T08:00:00Z',
  accessUntil: '2027-03-31T00:00:00+00:00',
};
const REFUNDED: PurchaseRow = {
  id: 'p2',
  setTitle: 'UGC NET set 2',
  amountInr: 349,
  status: 'refunded',
  createdAt: '2026-10-02T08:00:00Z',
  accessUntil: null,
};

function card(title: string): HTMLElement {
  return screen.getByRole('heading', { name: title }).closest('section') as HTMLElement;
}

function value(scope: HTMLElement, label: string): string {
  const row = within(scope).getByText(label).closest('div') as HTMLElement;
  return within(row).getByRole('definition').textContent ?? '';
}

describe('MyPurchasesList', () => {
  it('shows set name, date, amount, status and access until for a paid purchase', () => {
    render(<MyPurchasesList purchases={[PAID]} failed={false} signedIn mode="en" />);

    const one = card('UGC NET set 1');
    expect(within(one).getByText('Paid')).toBeInTheDocument();
    expect(value(one, 'Date')).toBe('1 Nov 2026');
    expect(value(one, 'Amount')).toBe('Rs 299');
    expect(value(one, 'Access until')).toBe('31 Mar 2027');
  });

  it('shows a refunded purchase as Refunded with no access date', () => {
    render(<MyPurchasesList purchases={[REFUNDED]} failed={false} signedIn mode="en" />);

    const one = card('UGC NET set 2');
    expect(within(one).getByText('Refunded')).toBeInTheDocument();
    expect(value(one, 'Amount')).toBe('Rs 349');
    expect(value(one, 'Access until')).toBe('Not applicable');
  });

  it('words a set that never closes as "No end date"', () => {
    render(
      <MyPurchasesList
        purchases={[{ ...PAID, accessUntil: 'infinity' }]}
        failed={false}
        signedIn
        mode="en"
      />,
    );
    expect(value(card('UGC NET set 1'), 'Access until')).toBe('No end date');
  });

  it('gives a set that has left the list a plain name, never a blank heading', () => {
    render(
      <MyPurchasesList purchases={[{ ...PAID, setTitle: null }]} failed={false} signedIn mode="en" />,
    );
    expect(
      screen.getByRole('heading', { name: 'A mock set that is not listed any more' }),
    ).toBeInTheDocument();
  });

  it('shows the support line from the one placeholder constant under a list', () => {
    render(<MyPurchasesList purchases={[PAID, REFUNDED]} failed={false} signedIn mode="en" />);
    expect(
      screen.getByText('Refund policy: coming soon. Support: set by PolityPedia.'),
    ).toBeInTheDocument();
  });

  it('has no refund button, no receipt download and no email option (scope guard)', () => {
    render(<MyPurchasesList purchases={[PAID, REFUNDED]} failed={false} signedIn mode="en" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText(/invoice|receipt|e-?mail/i)).not.toBeInTheDocument();
  });

  it('never says GST or "incl" (design constraint A)', () => {
    const { container } = render(
      <MyPurchasesList purchases={[PAID, REFUNDED]} failed={false} signedIn mode="both" />,
    );
    expect(container.textContent).not.toMatch(/gst|incl/i);
  });

  it('writes Hindi under English in both mode', () => {
    render(<MyPurchasesList purchases={[PAID]} failed={false} signedIn mode="both" />);
    expect(screen.getByText('Paid / भुगतान हुआ')).toBeInTheDocument();
    expect(screen.getByText('Amount / रकम')).toBeInTheDocument();
  });

  it('says there is nothing yet for a student who bought nothing', () => {
    render(<MyPurchasesList purchases={[]} failed={false} signedIn mode="en" />);
    expect(screen.getByText('You have not bought a mock set yet.')).toBeInTheDocument();
  });

  it('shows the shared error state, never the empty text, when the read failed', () => {
    render(<MyPurchasesList purchases={[]} failed signedIn mode="en" />);
    expect(screen.queryByText('You have not bought a mock set yet.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('asks a signed-out visitor to sign in', () => {
    render(<MyPurchasesList purchases={[]} failed={false} signedIn={false} mode="en" />);
    expect(screen.getByText('Sign in to see your purchases.')).toBeInTheDocument();
  });
});
