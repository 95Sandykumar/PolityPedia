/**
 * After the Razorpay window closes (issue 60-after-pay-screen).
 *
 * Walk persona-3, gap 2, steps 5, 6 and 8: a student pays for a mock set on a
 * phone. Before this slice the gateway window closed onto the SAME locked
 * list: no "we are checking", no unlock, and after a failure not one word. The
 * student's own note was "did my money go?".
 *
 * What this file has to prove:
 *
 *  * PAID THEN ACCESS ARRIVES -- the banner says it is checking, the read
 *    finds the set open, and the rows unlock with NO reload.
 *  * PAID BUT ACCESS IS SLOW -- the poll is BOUNDED: at most 10 reads over 30
 *    seconds, then an honest "it can take a few minutes" and a Check again
 *    button. Not one read after the tenth.
 *  * CHECK AGAIN READS, AND NEVER ORDERS. A button that could make a second
 *    order is a button that could take a second payment.
 *  * A CLOSED WINDOW IS CHECKED, NOT GUESSED (issue 60b). The gateway
 *    window can shut on money that was already taken, with the success
 *    handler never fired. So a dismiss does ONE server read first: access
 *    true opens the set, access false or a FAILED read says "we could not
 *    confirm". The screen never claims the student was not charged.
 *  * A FREE COUPON opens the set at once and reads nothing: the server has
 *    already written `set_access`, so there is nothing to wait for.
 *  * AN UNMOUNT STOPS THE POLL, so leaving the page leaves no timer behind.
 *
 * ACCESS COMES FROM THE SERVER READ, never from the gateway callback alone
 * (design constraint A). The `onPaid` callback only starts the poll; the
 * reader is the only thing in this file that can unlock a row.
 *
 * The checkout client, the modal opener and the access reader are all fakes,
 * so there is no network call, no key and no gateway script here
 * (web/CLAUDE.md).
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockList } from '../mock-list';
import { buildMockRows, type MockSetRow, type SetAccessReader } from '@/lib/set-access/types';
import { dictionary } from '@/lib/i18n';
import type { BrowserCheckoutClient, CheckoutStart } from '@/lib/purchases/types';
import type { OpenCheckoutInput } from '@/lib/purchases/browser-checkout-client';

const TEACHER = '11111111-1111-4111-8111-111111111111';
const SET = '22222222-2222-4222-8222-222222222222';
const TEST_1 = '33333333-3333-4333-8333-333333333333';
const TEST_2 = '44444444-4444-4444-8444-444444444444';
const PURCHASE = '55555555-5555-4555-8555-555555555555';

const PAID_ORDER: CheckoutStart = {
  free: false,
  purchaseId: PURCHASE,
  orderId: 'order_test_1',
  amountPaise: 39_900,
  currency: 'INR',
  keyId: 'rzp_test_public',
};

function rows(): MockSetRow[] {
  return buildMockRows({
    sets: [{ id: SET, title: 'UGC NET Mock Set', priceInr: 399 }],
    tests: [
      { id: TEST_1, setId: SET, title: 'Test 1', position: 1, isFreeSample: true },
      { id: TEST_2, setId: SET, title: 'Test 2', position: 2, isFreeSample: false },
    ],
    access: [],
  });
}

interface Harness {
  started: { setId: string; coupon?: string | null }[];
  /** Every modal the page opened, callbacks and all. */
  opened: OpenCheckoutInput[];
  /** Every set id the access reader was asked about, in order. */
  reads: string[];
  checkout: BrowserCheckoutClient;
  accessReader: SetAccessReader;
  /** Flip what the server read answers, mid-poll. */
  grant(): void;
  /** Make the read THROW, which is not the same as "not paid". */
  breakRead(): void;
}

function harness(answer: CheckoutStart = PAID_ORDER): Harness {
  const started: Harness['started'] = [];
  const opened: OpenCheckoutInput[] = [];
  const reads: string[] = [];
  let open = false;
  let broken = false;

  return {
    started,
    opened,
    reads,
    checkout: {
      async start(input) {
        started.push(input);
        return answer;
      },
    },
    accessReader: {
      async isOpen(setId: string) {
        reads.push(setId);
        if (broken) throw new Error('read failed');
        return open;
      },
    },
    grant() {
      open = true;
    },
    breakRead() {
      broken = true;
    },
  };
}

function draw(h: Harness, mode?: 'en' | 'hi') {
  return render(
    <MockList
      sets={rows()}
      teacherId={TEACHER}
      {...(mode ? { mode } : {})}
      checkout={h.checkout}
      accessReader={h.accessReader}
      openCheckout={(async (input: OpenCheckoutInput) => {
        h.opened.push(input);
      }) as never}
    />,
  );
}

const unlock = (name = 'Unlock Rs 399') => screen.getByRole('button', { name });
/** The box is behind a "Have a coupon?" tap (issue 68), so open it first. */
const coupon = () => {
  const box = screen.queryByRole('textbox', { name: 'Coupon code (optional)' });
  if (box) return box;
  fireEvent.click(screen.getByRole('button', { name: 'Have a coupon?' }));
  return screen.getByRole('textbox', { name: 'Coupon code (optional)' });
};
const banner = () => screen.getByRole('status');

/** Tap Unlock and let the order resolve, so the modal is up. */
async function tapUnlock(h: Harness, name?: string) {
  const before = h.opened.length;
  await act(async () => {
    fireEvent.click(unlock(name));
  });
  expect(h.opened).toHaveLength(before + 1);
}

/** The gateway says it took the money. A HINT only: the read decides. */
async function gatewayPaid(h: Harness) {
  await act(async () => {
    h.opened[h.opened.length - 1].onPaid?.({ razorpay_payment_id: 'pay_test_1' });
  });
}

/** The student closed the window, or the card was refused. */
async function gatewayDismissed(h: Harness) {
  await act(async () => {
    h.opened[h.opened.length - 1].onDismiss?.();
  });
}

async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

// --------------------------------------------------------------------------
// Paid, and the webhook is quick
// --------------------------------------------------------------------------
describe('paid, then access arrives', () => {
  it('says it is checking, then unlocks the rows with no reload', async () => {
    const h = harness();
    draw(h);

    await tapUnlock(h);
    await gatewayPaid(h);

    // The window has closed. The page says what it is doing.
    expect(banner()).toHaveTextContent('Checking your payment...');
    // And it has NOT unlocked anything yet: the callback is not the sale.
    expect(h.reads).toHaveLength(0);
    expect(screen.getByText('Rs 399')).toBeInTheDocument();

    // The webhook landed while we waited.
    h.grant();
    await tick(3_000);

    expect(h.reads).toEqual([SET]);
    expect(banner()).toHaveTextContent('Payment received. Your tests are open.');
    // The rows are open: "Unlocked" in the header, Attempt on the paid test,
    // and no Unlock button left to tap.
    expect(screen.getByText('Unlocked')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Test 2: Attempt' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unlock Rs 399' })).toBeNull();
  });

  it('stops reading the moment access is there', async () => {
    const h = harness();
    draw(h);

    await tapUnlock(h);
    h.grant();
    await gatewayPaid(h);

    await tick(3_000);
    expect(h.reads).toHaveLength(1);

    await tick(60_000);
    expect(h.reads).toHaveLength(1);
  });
});

// --------------------------------------------------------------------------
// Paid, and the webhook is slow. THE BOUND.
// --------------------------------------------------------------------------
describe('paid, but access is slow', () => {
  it('reads 10 times over 30 seconds and then not once more', async () => {
    const h = harness();
    draw(h);

    await tapUnlock(h);
    await gatewayPaid(h);

    // One read every 3 seconds, never faster.
    await tick(2_999);
    expect(h.reads).toHaveLength(0);
    await tick(1);
    expect(h.reads).toHaveLength(1);

    // 30 seconds in: the tenth read, and the last.
    await tick(27_000);
    expect(h.reads).toHaveLength(10);

    expect(banner()).toHaveTextContent(
      'We have your payment request. Access can take a few minutes.',
    );
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
    // Still locked, because nothing said otherwise.
    expect(screen.getByText('Rs 399')).toBeInTheDocument();

    // THE BOUND: ten reads is ten reads, however long the page stays open.
    await tick(300_000);
    expect(h.reads).toHaveLength(10);
  });

  it('keeps counting a read that THREW, so a dead network is still bounded', async () => {
    const h = harness();
    h.breakRead();
    draw(h);

    await tapUnlock(h);
    await gatewayPaid(h);
    await tick(30_000);

    expect(h.reads).toHaveLength(10);
    expect(banner()).toHaveTextContent('Access can take a few minutes');

    await tick(300_000);
    expect(h.reads).toHaveLength(10);
  });
});

// --------------------------------------------------------------------------
// Check again: a READ, and only a read
// --------------------------------------------------------------------------
describe('Check again', () => {
  async function waitedOut(h: Harness) {
    draw(h);
    await tapUnlock(h);
    await gatewayPaid(h);
    await tick(30_000);
    expect(h.reads).toHaveLength(10);
  }

  it('never makes a second order', async () => {
    const h = harness();
    await waitedOut(h);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    });

    // One read more. And NO second order, ever: that would be a second charge.
    expect(h.reads).toHaveLength(11);
    expect(h.started).toHaveLength(1);
    expect(h.opened).toHaveLength(1);
  });

  it('unlocks the set when the access has arrived by then', async () => {
    const h = harness();
    await waitedOut(h);
    h.grant();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    });

    expect(banner()).toHaveTextContent('Payment received. Your tests are open.');
    expect(screen.getByText('Unlocked')).toBeInTheDocument();
  });

  it('says the same thing again when it is still not there', async () => {
    const h = harness();
    await waitedOut(h);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    });

    expect(banner()).toHaveTextContent('Access can take a few minutes');
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
  });
});

// --------------------------------------------------------------------------
// The window was closed (issue 60b-dismiss-checks-access).
// ONE SERVER READ BEFORE ONE WORD ABOUT THE MONEY.
// --------------------------------------------------------------------------
describe('the window was closed', () => {
  it('reads the server once, and opens the set when the money DID land', async () => {
    const h = harness();
    draw(h);

    await tapUnlock(h);
    // The webhook won the race and the success handler never fired: the phone
    // lost the network while the gateway window was still up.
    h.grant();
    await gatewayDismissed(h);

    expect(h.reads).toEqual([SET]);
    expect(banner()).toHaveTextContent('Payment received. Your tests are open.');
    expect(screen.getByText('Unlocked')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Test 2: Attempt' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unlock Rs 399' })).toBeNull();
  });

  it('says it could NOT CONFIRM, never that the money stayed put', async () => {
    const h = harness();
    draw(h);

    await tapUnlock(h);
    await gatewayDismissed(h);

    expect(h.reads).toEqual([SET]);
    expect(banner()).toHaveTextContent('We could not confirm a payment.');
    expect(banner()).toHaveTextContent('refunded or unlocked');
    // THE WHOLE TICKET: no false statement about money.
    expect(banner()).not.toHaveTextContent('not charged');
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
    // Still locked, because the read found nothing.
    expect(screen.getByText('Rs 399')).toBeInTheDocument();
  });

  it('says the same thing when the read itself FAILED', async () => {
    const h = harness();
    h.breakRead();
    draw(h);

    await tapUnlock(h);
    await gatewayDismissed(h);

    expect(h.reads).toEqual([SET]);
    expect(banner()).toHaveTextContent('We could not confirm a payment.');
    expect(banner()).not.toHaveTextContent('not charged');
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
  });

  it('reads ONCE, so a closed window never starts a 30 second poll', async () => {
    const h = harness();
    draw(h);

    await tapUnlock(h);
    await gatewayDismissed(h);

    expect(h.reads).toHaveLength(1);
    await tick(300_000);
    expect(h.reads).toHaveLength(1);
  });

  it('lets Check again read again, and never order again', async () => {
    const h = harness();
    draw(h);

    await tapUnlock(h);
    await gatewayDismissed(h);
    h.grant();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    });

    expect(h.reads).toHaveLength(2);
    expect(banner()).toHaveTextContent('Payment received. Your tests are open.');
    // A second order is a second charge. Check again only ever reads.
    expect(h.started).toHaveLength(1);
    expect(h.opened).toHaveLength(1);
  });

  it('still lets the student buy, from the set own Unlock button', async () => {
    const h = harness();
    draw(h);

    await tapUnlock(h);
    await gatewayDismissed(h);

    // Nothing is in flight, so the set's own Unlock button still works.
    await tapUnlock(h);
    expect(h.started).toHaveLength(2);
  });

  it('does not read twice when the dismiss follows a SUCCESSFUL payment', async () => {
    const h = harness();
    draw(h);

    await tapUnlock(h);
    await gatewayPaid(h);
    // Razorpay fires onDismiss after onPaid when the window shuts itself.
    await gatewayDismissed(h);

    // The paid poll owns the screen: no extra read, and the same sentence.
    expect(h.reads).toHaveLength(0);
    expect(banner()).toHaveTextContent('Checking your payment...');
  });

  // Review 2026-11-16, finding 1: while the one read is still out, the
  // banner must not keep saying "Opening payment..." after the window shut.
  it('says it is checking while the read is still out, and never "Opening payment"', async () => {
    const h = harness();
    // A read that never answers: a phone that lost the network.
    h.accessReader = {
      isOpen: (setId: string) => {
        h.reads.push(setId);
        return new Promise<boolean>(() => {});
      },
    };
    draw(h);

    await tapUnlock(h);
    await gatewayDismissed(h);

    expect(h.reads).toEqual([SET]);
    expect(banner()).toHaveTextContent('Checking your payment...');
    expect(banner()).not.toHaveTextContent('Opening payment');
    expect(banner()).not.toHaveTextContent('not charged');
    // Still one order. The button is held only while the read is out.
    expect(h.started).toHaveLength(1);
  });

  // Review 2026-11-16, finding 2: a student who cancelled and taps Check
  // again must not be told "We have your payment request".
  it('Check again from "could not confirm" still says could not confirm', async () => {
    const h = harness();
    draw(h);

    await tapUnlock(h);
    await gatewayDismissed(h);
    expect(banner()).toHaveTextContent('We could not confirm a payment.');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    });

    expect(h.reads).toHaveLength(2);
    expect(banner()).toHaveTextContent('We could not confirm a payment.');
    expect(banner()).not.toHaveTextContent('We have your payment request');
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
    expect(h.started).toHaveLength(1);
  });
});

// --------------------------------------------------------------------------
// The sentence itself
// --------------------------------------------------------------------------
describe('"you were not charged"', () => {
  it('is in neither dictionary, in either language', () => {
    for (const lang of ['en', 'hi'] as const) {
      const every = Object.values(dictionary[lang]).join(' | ');
      expect(every).not.toContain('not charged');
      expect(every).not.toContain('पैसे नहीं लिए गए');
    }
  });
});

// --------------------------------------------------------------------------
// The free coupon path
// --------------------------------------------------------------------------
describe('a 100% coupon', () => {
  it('opens the set at once, with no reload and no poll', async () => {
    const h = harness({ free: true, purchaseId: PURCHASE });
    draw(h);

    // Opened BEFORE the act: a state update inside one is not drawn until it ends.
    const box = coupon();
    await act(async () => {
      fireEvent.change(box, { target: { value: 'FREE100' } });
      fireEvent.click(unlock());
    });

    expect(banner()).toHaveTextContent('Unlocked with your coupon. Your tests are open.');
    expect(screen.getByText('Unlocked')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Test 2: Attempt' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unlock Rs 399' })).toBeNull();

    // Nothing to wait for: the server wrote `set_access` before it answered.
    expect(h.opened).toHaveLength(0);
    await tick(300_000);
    expect(h.reads).toHaveLength(0);
  });
});

// --------------------------------------------------------------------------
// Leaving the page
// --------------------------------------------------------------------------
describe('unmount', () => {
  it('stops the poll, so no timer outlives the list', async () => {
    const h = harness();
    const view = draw(h);

    await tapUnlock(h);
    await gatewayPaid(h);
    await tick(3_000);
    expect(h.reads).toHaveLength(1);

    await act(async () => {
      view.unmount();
    });

    await tick(300_000);
    expect(h.reads).toHaveLength(1);
  });
});

// --------------------------------------------------------------------------
// Hindi
// --------------------------------------------------------------------------
describe('Hindi', () => {
  it('writes every one of the new sentences in Hindi', async () => {
    const h = harness();
    draw(h, 'hi');

    await tapUnlock(h, 'खोलें ₹399');
    await gatewayPaid(h);
    expect(banner()).toHaveTextContent('आपका पेमेंट जाँचा जा रहा है...');

    await tick(30_000);
    expect(banner()).toHaveTextContent('खुलने में कुछ मिनट लग सकते हैं');
    expect(screen.getByRole('button', { name: 'फिर जाँचें' })).toBeInTheDocument();

    h.grant();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'फिर जाँचें' }));
    });
    expect(banner()).toHaveTextContent('पेमेंट मिल गया। आपके टेस्ट खुल गए।');
  });

  it('says it could not confirm the payment in Hindi', async () => {
    const h = harness();
    draw(h, 'hi');

    await tapUnlock(h, 'खोलें ₹399');
    await gatewayDismissed(h);

    expect(banner()).toHaveTextContent('हम पेमेंट की पुष्टि नहीं कर सके');
    expect(banner()).not.toHaveTextContent('आपसे पैसे नहीं लिए गए');
    expect(screen.getByRole('button', { name: 'फिर जाँचें' })).toBeInTheDocument();
  });
});
