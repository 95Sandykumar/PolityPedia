'use client';

/**
 * The student's Mock test list (issue 16-set-access-mock-list).
 *
 * DESIGN.md section 8, the whole rule in one paragraph: "Set header with price
 * or 'Unlocked'. Rows: test name, score 64/200 (tabular), tick when taken,
 * button Attempt or Review. Locked rows show a lock icon and one 'Unlock
 * Rs 399' button for the whole set. Above the list: Topic dropdown (Full paper
 * by default) and a 2-way switch Practice | Exam."
 *
 * Issue 68-free-test-card-and-mock-list-cleanup: the Topic dropdown is GONE
 * (it had one option; topics return in ticket 76), one line now says what
 * Practice and Exam mean, and the coupon box opens on "Have a coupon?".
 *
 * A client component, because the mode, the coupon toggle and the checkout
 * state are all state. The rows themselves arrive already built by `buildMockRows()` on
 * the server, so no key and no access rule ships to the browser.
 *
 * WHAT THIS COMPONENT IS NOT. It is not the gate. `open` on a row only decides
 * which button is drawn; a student who taps Attempt on a locked test reaches a
 * player that reads ZERO questions, because the restrictive policy in
 * `0016_set_access.sql` is the gate. Never move that rule up here.
 *
 * UNLOCK TAKES MONEY (issue 26-razorpay-order-checkout). On tap it posts to
 * `/api/checkout/order`, which asks Postgres for the price and Razorpay for an
 * order, then opens the gateway modal. Two rules live in that one sentence:
 *
 *  * NO PRICE IS SENT. `set.priceInr` is drawn on the button and nowhere else.
 *    What is charged is what `start_set_purchase()` quotes (F-G2), so a student
 *    who edits this component's props changes the label and not the bill.
 *  * `checkout.js` IS LOADED ON TAP, inside `openRazorpayCheckout()`, never at
 *    import time. DESIGN.md section 10 caps a student page at 150 KB gzipped,
 *    and a student who never buys must not carry a gateway bundle.
 *
 * Confirming the payment is issue 27's webhook, not this file.
 *
 * AFTER THE WINDOW CLOSES (issue 60-after-pay-screen). The gateway window shuts
 * before that webhook has written `set_access`, and it used to shut onto this
 * same locked list: no word about the money, and a manual reload the only way
 * in. Now one of three things happens, and the SERVER decides which:
 *
 *  * Razorpay says it took the money -> "Checking your payment..." and a
 *    BOUNDED read of `set_access` (`startAccessPoll`: 10 reads, 3 seconds
 *    apart, 30 seconds, B6). A live row unlocks the rows here and now; no row
 *    after 30 seconds gets an honest "this can take a few minutes" and a Check
 *    again button that only ever READS.
 *  * The window was closed with no success handler -> ONE read of `set_access`
 *    first (issue 60b-dismiss-checks-access). A closed window is NOT proof the
 *    money stayed put: a phone can lose its network between the charge and the
 *    callback. Access true opens the set; access false, or a read that failed,
 *    says "we could not confirm a payment". This screen never tells a student
 *    they were not charged, because from here we cannot know that.
 *  * A 100% coupon -> the rows open at once, because the server wrote
 *    `set_access` before it answered `start()`.
 *
 * `onPaid` IS STILL NOT THE SALE. It starts a read and nothing else, so a
 * patched handler opens no set: only `set_access`, read by our own route under
 * the student's own token, can flip a row open (design constraint A).
 */
import { BookOpenCheck, Check, ChevronRight, ListChecks, Lock, LockOpen, Timer } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ReadError } from '@/components/read-error';
import { SetFactsCard } from '@/components/set-facts-card';
import { CARD, EmptyState, Lines } from '@/components/student-ui';
import { ATTEMPT_MODES, type AttemptMode } from '@/lib/attempts/types';
import { startAccessPoll, type AccessPollHandle } from '@/lib/purchases/access-poll';
import {
  createBrowserCheckoutClient,
  openRazorpayCheckout as openRazorpayCheckoutDefault,
} from '@/lib/purchases/browser-checkout-client';
import {
  MAX_COUPON_LENGTH,
  normaliseCoupon,
  type BrowserCheckoutClient,
} from '@/lib/purchases/types';
import { createBrowserSetAccessReader } from '@/lib/set-access/browser-access-reader';
import {
  MOCK_TOPIC_ALL,
  filterMockTests,
  type MockKindFilter,
  isTaken,
  mockPlayerPath,
  mockReviewPath,
  priceLabels,
  unlockLabels,
  type MockSetRow,
  type SetAccessReader,
} from '@/lib/set-access/types';
import { DEFAULT_MODE, plain, type LangMode, type MessageKey } from '@/lib/i18n';
import type { SetFacts } from '@/lib/set-facts/types';
import { nameOf, type Subject } from '@/lib/taxonomy/types';
import { cn } from '@/lib/utils';

/** 48 px tall, the touch-target floor (DESIGN.md section 5). */
const ACTION =
  'inline-flex min-h-12 min-w-24 shrink-0 items-center justify-center gap-1 rounded-[10px] border border-primary bg-card px-3 text-base font-medium text-primary transition-colors duration-100';
const ACTION_PRIMARY =
  'inline-flex min-h-12 min-w-24 shrink-0 items-center justify-center gap-1 rounded-[10px] bg-primary px-3 text-base font-medium text-primary-foreground transition-colors duration-100';
const UNLOCK =
  'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-primary px-3 text-base font-medium text-primary-foreground transition-colors duration-100';
const FIELD =
  'min-h-12 w-full rounded-[10px] border border-border bg-card px-3 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring';
const SWITCH_ON =
  'inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-[8px] bg-primary px-3 text-base font-medium text-primary-foreground transition-colors duration-100';
const SWITCH_OFF =
  'inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-[8px] px-3 text-base font-medium text-foreground transition-colors duration-100';
const BADGE =
  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-sm leading-5 font-medium';

/**
 * What a refusal from our own route says on screen. Every code the route can
 * answer with gets a sentence of its own, because "already unlocked" and "that
 * coupon is wrong" ask the student to do different things. An unknown code
 * falls back to "try again": a code we do not recognise is not a code we can
 * explain.
 */
const CHECKOUT_MESSAGE: Record<string, MessageKey> = {
  coupon: 'checkout.badCoupon',
  owned: 'checkout.owned',
  // The student tapped Unlock twice while Razorpay was still confirming
  // (issue 61-block-second-order). The server refused the second order, so
  // the honest thing to say is that their payment is already running.
  pending: 'checkout.pending',
  sign_in: 'checkout.signIn',
  not_configured: 'checkout.notConfigured',
};

/** One client for the whole page, built on first use and never at import. */
let sharedCheckout: BrowserCheckoutClient | null = null;
function defaultCheckout(): BrowserCheckoutClient {
  sharedCheckout ??= createBrowserCheckoutClient();
  return sharedCheckout;
}

/** The same, for the read-only access reader (issue 60-after-pay-screen). */
let sharedReader: SetAccessReader | null = null;
function defaultReader(): SetAccessReader {
  sharedReader ??= createBrowserSetAccessReader();
  return sharedReader;
}

/**
 * What Unlock is doing, for the one set whose button was tapped.
 *
 * Six of these are one sentence each; only `error` carries its own, because
 * the route has several refusals and they ask for different things.
 */
type UnlockKind =
  /** The order is being made at our own route. */
  | 'working'
  /** Razorpay said paid, and we are reading `set_access` (B6). */
  | 'checking'
  /** A live row was read. The rows on screen are open. */
  | 'received'
  /** 30 seconds of reads found nothing. Not a failure: a wait. */
  | 'slow'
  /**
   * The window closed, one read of `set_access` answered, and the set is shut
   * (issue 60b-dismiss-checks-access). "We could not confirm", never "you
   * were not charged": the read says nothing about the student's bank.
   */
  | 'unconfirmed'
  /** A 100% coupon. The server opened the set before it answered. */
  | 'free';

type UnlockState =
  | { setId: string; kind: UnlockKind }
  | { setId: string; kind: 'error'; message: MessageKey };

/** One sentence per state, so the banner has no `if` ladder in the JSX. */
const UNLOCK_MESSAGE: Record<UnlockKind, MessageKey> = {
  working: 'checkout.opening',
  checking: 'checkout.checking',
  received: 'checkout.received',
  slow: 'checkout.slow',
  unconfirmed: 'checkout.unconfirmed',
  free: 'checkout.unlockedFree',
};

/**
 * WHY we are reading `set_access`, which decides what the banner says while
 * the read runs and what it says when the read finds nothing.
 *
 *  * `paid` -- Razorpay's success handler fired. The webhook is on its way, so
 *    the full bounded poll runs (B6) and "a few minutes" is the honest end.
 *  * `again` -- the Check again button: a student saying "look now". One read.
 *  * `closed` -- the window shut and the success handler never fired (issue
 *    60b-dismiss-checks-access). One read decides between the open set and
 *    "we could not confirm". While it runs the banner says "Checking your
 *    payment...", which makes no claim either way. It must not keep saying
 *    "Opening payment..." after the window has shut: a stalled read would
 *    leave that stale line up with no button (review 2026-11-16, finding 1).
 *    The reader's own timeout turns a stall into a failed read.
 *
 * Check again keeps the sentence it was pressed from when the set is still
 * shut: pressed from "could not confirm" it ends in "could not confirm", and
 * only after a real `paid` does it end in "we have your payment request". A
 * student who cancelled must never be told we have their payment (finding 2).
 */
type CheckReason = 'paid' | 'again' | 'closed';

const CHECK_PLAN: Record<
  CheckReason,
  { immediate: boolean; maxReads?: number; saying?: UnlockKind; whenShut: UnlockKind }
> = {
  paid: { immediate: false, saying: 'checking', whenShut: 'slow' },
  again: { immediate: true, maxReads: 1, saying: 'checking', whenShut: 'slow' },
  closed: { immediate: true, maxReads: 1, saying: 'checking', whenShut: 'unconfirmed' },
};

export function MockList({
  sets,
  teacherId,
  subjects = [],
  mode = DEFAULT_MODE,
  failed = false,
  checkout,
  accessReader,
  openCheckout = openRazorpayCheckoutDefault,
  facts,
  factsFailed = false,
}: {
  sets: readonly MockSetRow[];
  /**
   * True when the server read FAILED rather than came back empty
   * (issue 54a-read-error-core). It wins over `sets`: a failure with rows in
   * hand means part of the read chain answered and part did not, so the locks,
   * ticks and scores could be wrong, and a wrong lock is a set sold twice or a
   * paid set still shut. The screen says so and offers Retry instead.
   */
  failed?: boolean;
  /** Whose portfolio this is, so the player link knows where it came from. */
  teacherId: string;
  /**
   * The exam subjects for the subject dropdown (issue 49). EMPTY = no kind
   * chips and no subject dropdown, so an older caller sees the list as before.
   * (Issue 68 removed the old one-option topic dropdown and its `topics` prop.)
   */
  subjects?: readonly Subject[];
  mode?: LangMode;
  /** Injected in tests, so no request to our route is ever real. */
  checkout?: BrowserCheckoutClient;
  /**
   * Reads `set_access` after a payment (issue 60-after-pay-screen). Injected
   * in tests. READ ONLY: there is no write on this interface, so the banner it
   * feeds can never start a second order.
   */
  accessReader?: SetAccessReader;
  /** Injected in tests. The default is what loads `checkout.js` on tap. */
  openCheckout?: typeof openRazorpayCheckoutDefault;
  /**
   * What one payment buys, per set id, read on the server
   * (issue 62-prepay-card-and-my-purchases). Left out, no card is drawn, so
   * every older caller keeps working. A locked set only: a set the student
   * owns has nothing left to decide.
   */
  facts?: Readonly<Record<string, SetFacts>>;
  /** True when that read FAILED, so the card says so instead of staying quiet. */
  factsFailed?: boolean;
}) {
  /** The kind chip and the subject dropdown (issue 49). */
  const [kindFilter, setKindFilter] = useState<MockKindFilter>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>(MOCK_TOPIC_ALL);
  const [attemptMode, setAttemptMode] = useState<AttemptMode>('practice');
  /** The coupon box per set. Empty is the normal case, not a mistake. */
  const [coupons, setCoupons] = useState<Record<string, string>>({});
  /**
   * The sets whose coupon box is open (issue 68). Most students hold no code,
   * so the box sits behind a "Have a coupon?" tap. Closing it keeps the typed
   * code in `coupons`, and the code is still sent when Unlock is tapped.
   */
  const [couponOpen, setCouponOpen] = useState<Record<string, boolean>>({});
  /** The set whose Unlock button was tapped, so the message sits next to it. */
  const [unlocking, setUnlocking] = useState<UnlockState | null>(null);
  /**
   * Sets this page has SEEN open since it loaded (issue 60-after-pay-screen).
   *
   * The rows arrived from the server with the locks of the moment they were
   * read. Once our own route has read a live `set_access` row, that snapshot is
   * out of date and the student is looking at a lock they have paid to be rid
   * of. This is the only thing allowed to overrule it, and it is only ever
   * written from a SERVER read, never from a gateway callback.
   */
  const [opened, setOpened] = useState<Record<string, true>>({});
  /**
   * A ref and not the state above, because two taps inside one tick both read
   * the OLD state and would both order. A double order is a double charge.
   */
  const inFlight = useRef(false);
  /** The one poll in flight, so Check again and an unmount can stop it. */
  const poll = useRef<AccessPollHandle | null>(null);

  // Leaving the page stops the reads. A timer that outlives the list would
  // keep hitting our own route from a tab nobody is looking at.
  useEffect(() => () => poll.current?.stop(), []);

  /**
   * Read `set_access` until it says the set is open, or until this reason's
   * budget runs out (B6). The reason, not the caller, decides the budget and
   * the two sentences: see CHECK_PLAN.
   */
  function check(set: MockSetRow, reason: CheckReason, pressedFrom?: UnlockKind | 'error') {
    const plan = CHECK_PLAN[reason];
    // Check again from "could not confirm" must not end in "we have your
    // payment request": nothing says a payment was ever made.
    const whenShut: UnlockKind =
      reason === 'again' && pressedFrom === 'unconfirmed' ? 'unconfirmed' : plan.whenShut;
    poll.current?.stop();
    if (plan.saying) setUnlocking({ setId: set.id, kind: plan.saying });
    poll.current = startAccessPoll({
      reader: accessReader ?? defaultReader(),
      setId: set.id,
      immediate: plan.immediate,
      // One read for Check again and for a closed window, not a second 30
      // seconds; the full ten only after Razorpay said it took the money.
      ...(plan.maxReads === undefined ? {} : { maxReads: plan.maxReads }),
      onOpen: () => {
        setOpened((was) => ({ ...was, [set.id]: true }));
        setUnlocking({ setId: set.id, kind: 'received' });
      },
      onWaiting: () => setUnlocking({ setId: set.id, kind: whenShut }),
    });
  }

  async function unlock(set: MockSetRow) {
    if (inFlight.current) return;
    inFlight.current = true;
    setUnlocking({ setId: set.id, kind: 'working' });

    try {
      const start = await (checkout ?? defaultCheckout()).start({
        setId: set.id,
        // Trimmed and upper-cased by the same function the server uses, so a
        // student who typed " free100 " is not told their coupon is wrong.
        coupon: normaliseCoupon(coupons[set.id]),
      });

      if (start.free) {
        // A4. The server has already written `purchases` paid and
        // `set_access`, so the set IS open: no gateway, no poll and no reload.
        setOpened((was) => ({ ...was, [set.id]: true }));
        setUnlocking({ setId: set.id, kind: 'free' });
        return;
      }

      /**
       * True once Razorpay's handler has fired, so a dismiss that follows a
       * SUCCESSFUL payment cannot overwrite the check with "you were not
       * charged". The money may already be ours by then, and that sentence
       * would be the worst thing on the screen.
       */
      let paid = false;

      await openCheckout({
        order: start,
        description: set.title,
        // A HINT that the money moved, and the only thing it is allowed to do
        // is start a read. The webhook plus `set_access` are the sale.
        onPaid: () => {
          paid = true;
          check(set, 'paid');
        },
        // The window shut with no success handler. Razorpay may still have
        // taken the money: the handler is a browser callback and a phone on a
        // train loses it. So ASK THE SERVER ONCE before saying anything
        // (issue 60b-dismiss-checks-access). The old code said "you were not
        // charged" here with no read at all, which is a false statement about
        // money every time the callback is the thing that got lost.
        onDismiss: () => {
          if (paid) return;
          check(set, 'closed');
        },
      });
      // The window is up. One of the two callbacks above says what happened.
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      const message = typeof code === 'string' ? CHECKOUT_MESSAGE[code] : undefined;
      setUnlocking({ setId: set.id, kind: 'error', message: message ?? 'checkout.failed' });
    } finally {
      inFlight.current = false;
    }
  }

  // Checked BEFORE the empty state, never after: the whole point of the
  // ticket is that a broken read must not say "No mock tests yet".
  if (failed) {
    return <ReadError mode={mode} />;
  }

  if (sets.length === 0) {
    return (
      <EmptyState Icon={ListChecks} text={plain('mockList.none', mode)} />
    );
  }

  // The kind chip and the subject dropdown narrow the TESTS inside each set; a
  // set with no match left is hidden (issue 49). No subjects = no filters.
  const filtering = kindFilter !== 'all' || subjectFilter !== MOCK_TOPIC_ALL;
  const shownSets = filtering
    ? sets
        .map((one) => ({ ...one, tests: filterMockTests(one.tests, kindFilter, subjectFilter) }))
        .filter((one) => one.tests.length > 0)
    : sets;

  return (
    <div className="flex flex-col gap-4">
      {subjects.length > 0 ? (
        <div className={`${CARD} flex flex-col gap-3 p-4`}>
          <div role="group" aria-label={plain('tag.kind', mode)} className="flex flex-wrap gap-2">
            {(['all', 'full', 'subject', 'topic'] as const).map((one) => (
              <button
                key={one}
                type="button"
                aria-pressed={kindFilter === one}
                onClick={() => setKindFilter(one)}
                className={cn(
                  kindFilter === one ? SWITCH_ON : SWITCH_OFF,
                  'min-w-20 flex-none border border-border',
                )}
              >
                {plain(
                  one === 'all'
                    ? 'tag.filterAll'
                    : one === 'full'
                      ? 'tag.kindFull'
                      : one === 'subject'
                        ? 'tag.kindSubject'
                        : 'tag.kindTopic',
                  mode,
                )}
              </button>
            ))}
          </div>
          <select
            id="mock-subject"
            name="subject"
            value={subjectFilter}
            aria-label={plain('tag.subject', mode)}
            onChange={(event) => setSubjectFilter(event.target.value)}
            className={FIELD}
          >
            <option value={MOCK_TOPIC_ALL}>{plain('tag.allSubjects', mode)}</option>
            {subjects.map((one) => (
              <option key={one.id} value={one.id}>
                {nameOf(one, mode)}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {/* Above the list: the kind chips and subject dropdown (issue 49), then
          the mode with one line on what each mode means. The old topic
          dropdown is gone (issue 68): it had one option. Topics return in
          ticket 76. */}
      <div className={`${CARD} flex flex-col gap-3 p-4`}>
        <fieldset className="flex flex-col gap-2">
          <legend className="pb-2 text-sm leading-5 font-medium">{plain('mockList.mode', mode)}</legend>
          {/* A 2-way segmented switch: one track, two 48 px halves. */}
          <div className="flex gap-1 rounded-[10px] border border-border bg-background p-1">
            {ATTEMPT_MODES.map((one) => (
              <button
                key={one}
                type="button"
                // A 2-way switch, so the pressed state is spoken, not only
                // coloured (DESIGN.md section 11).
                aria-pressed={attemptMode === one}
                onClick={() => setAttemptMode(one)}
                className={attemptMode === one ? SWITCH_ON : SWITCH_OFF}
              >
                {one === 'exam' ? (
                  <Timer aria-hidden="true" className="size-5" strokeWidth={2} />
                ) : (
                  <BookOpenCheck aria-hidden="true" className="size-5" strokeWidth={2} />
                )}
                {plain(one === 'exam' ? 'mockList.exam' : 'mockList.practice', mode)}
              </button>
            ))}
          </div>
          {/* One line, so a student knows what the switch changes (persona-1 gap 9). */}
          <p className="text-sm leading-5 text-muted-foreground">
            {plain('mockList.modeHint', mode)}
          </p>
        </fieldset>
      </div>

      {filtering && shownSets.length === 0 ? (
        <p role="status" className="text-muted-foreground">
          {plain('tag.noMatch', mode)}
        </p>
      ) : null}

      {shownSets.map((set) => {
        const taken =set.tests.filter((test) => isTaken(test)).length;
        const total = set.tests.length;
        /**
         * The set the SERVER sent, plus anything a server read has told us
         * since (issue 60-after-pay-screen). `opened` only ever comes from
         * `/api/me/set-access`, so this is still the server's answer and not
         * the browser's opinion.
         */
        const unlocked = set.unlocked || opened[set.id] === true;
        const status = unlocking?.setId === set.id ? unlocking : null;
        return (
          <section key={set.id} className={`${CARD} flex flex-col gap-3 p-4`}>
            <div className="flex items-start justify-between gap-3">
              <h2 className="min-w-0 text-[18px] leading-7 font-bold">{set.title}</h2>
              {/* Price or "Unlocked", never both. Prices are tabular. */}
              <span
                className={`${BADGE} shrink-0 tabular-nums ${
                  unlocked
                    ? 'border-correct-icon bg-correct-soft text-correct'
                    : 'border-primary bg-primary/10 text-primary'
                }`}
              >
                {unlocked ? <LockOpen aria-hidden="true" className="size-4" /> : null}
                {priceLabels({ ...set, unlocked }, mode).join(' / ')}
              </span>
            </div>

            {total > 0 ? (
              <div className="flex items-center gap-3">
                <div
                  aria-hidden="true"
                  className="h-2 grow overflow-hidden rounded-full bg-border"
                >
                  <span
                    className="block h-full bg-primary"
                    style={{ width: `${(taken / total) * 100}%` }}
                  />
                </div>
                <p className="shrink-0 text-sm leading-5 font-medium tabular-nums text-muted-foreground">
                  {taken}/{total} {plain('sui.takenOf', mode)}
                </p>
              </div>
            ) : null}

            {set.tests.length === 0 ? (
              <p role="status" className="text-muted-foreground">
                {plain('mockList.noTests', mode)}
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {set.tests.map((test, rowIndex) => {
                  // A row the server drew locked is OPEN once a server read has
                  // unlocked its set (issue 60-after-pay-screen). The player is
                  // still gated by `0016_set_access.sql`, which is the gate.
                  const open = test.open || unlocked;
                  return (
                    <li
                      key={test.id}
                      className="flex items-center gap-3 rounded-[10px] border border-border bg-background p-3"
                    >
                      <span
                        aria-hidden="true"
                        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-card text-sm font-bold tabular-nums text-muted-foreground ring-1 ring-border"
                      >
                        {rowIndex + 1}
                      </span>

                      <div className="flex min-w-0 grow flex-col gap-1">
                        <span className="text-base leading-6 font-medium">{test.title}</span>
                        <span className="flex flex-wrap items-center gap-2">
                          {/* Locked: the lock is not colour alone, it has a name a
                              screen reader reads out. */}
                          {open ? null : (
                            <>
                              <Lock
                                aria-label={plain('mockList.locked', mode)}
                                role="img"
                                className="size-5 text-muted-foreground"
                              />
                              <span aria-hidden="true" className="text-sm leading-5 text-muted-foreground">
                                {plain('mockList.locked', mode)}
                              </span>
                            </>
                          )}
                          {test.isFreeSample ? (
                            <span className={`${BADGE} border-primary text-primary`}>
                              {plain('mocks.freeSample', mode)}
                            </span>
                          ) : null}
                          {isTaken(test) ? (
                            <>
                              <Check
                                aria-label={plain('mockList.taken', mode)}
                                role="img"
                                className="size-5 text-correct"
                              />
                              <span
                                aria-label={`${plain('mockList.score', mode)}: ${test.score}`}
                                className="inline-flex items-baseline gap-1 text-sm leading-5 text-muted-foreground"
                              >
                                <span aria-hidden="true">{plain('mockList.score', mode)}</span>
                                <span className="text-base leading-6 font-bold tabular-nums text-foreground">
                                  {test.score}
                                </span>
                              </span>
                            </>
                          ) : null}
                        </span>
                      </div>

                      {/* An open test gets exactly one button: Review once it has
                          been taken, Attempt before that. A locked test gets none:
                          the set has ONE Unlock button, under the list.

                          THE TWO BUTTONS GO TO DIFFERENT ROUTES (ticket 57c).
                          Attempt opens `play`, the start route, in the mode
                          chosen above. Review opens `review`, which
                          writes nothing: persona-1 gap 5 was that Review went to
                          `play` too, so looking at a finished test opened a blank
                          new sitting. Retake on the review page is now the only
                          way from a review to a new sitting. */}
                      {open ? (
                        <Link
                          href={
                            isTaken(test)
                              ? mockReviewPath(teacherId, test.id)
                              : mockPlayerPath(teacherId, test.id, { mode: attemptMode })
                          }
                          prefetch={false}
                          aria-label={`${test.title}: ${plain(
                            isTaken(test) ? 'mockList.review' : 'mockList.attempt',
                            mode,
                          )}`}
                          className={isTaken(test) ? ACTION : ACTION_PRIMARY}
                        >
                          <span className="flex flex-col items-center">
                            <Lines
                              keyName={isTaken(test) ? 'mockList.review' : 'mockList.attempt'}
                              mode={mode}
                            />
                          </span>
                          <ChevronRight aria-hidden="true" className="size-4" strokeWidth={2.5} />
                        </Link>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}

            {/* One button for the whole set, not one per row (DESIGN.md). */}
            {unlocked ? null : (
              <div className="flex flex-col gap-3 rounded-[10px] border border-primary/30 bg-primary/5 p-3">
                <p className="flex items-start gap-2 text-sm leading-5">
                  <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>{plain('sui.unlockHint', mode)}</span>
                </p>
                {facts ? (
                  <SetFactsCard
                    facts={facts[set.id] ?? null}
                    priceInr={set.priceInr}
                    failed={factsFailed}
                    mode={mode}
                  />
                ) : null}
                {/* The coupon box is for the few who hold a code: behind a
                    tap (issue 68). Only the box is hidden. The price and the
                    coupon logic are unchanged: the server still quotes. */}
                <button
                  type="button"
                  onClick={() => setCouponOpen((was) => ({ ...was, [set.id]: !was[set.id] }))}
                  aria-expanded={couponOpen[set.id] === true}
                  aria-controls={`coupon-${set.id}`}
                  className="min-h-12 self-start text-sm leading-5 font-medium text-primary underline underline-offset-4"
                >
                  {plain('mockList.haveCoupon', mode)}
                </button>
                {couponOpen[set.id] === true ? (
                  <>
                    <label htmlFor={`coupon-${set.id}`} className="text-sm leading-5 font-medium">
                      <Lines keyName="checkout.coupon" mode={mode} />
                    </label>
                    <input
                      id={`coupon-${set.id}`}
                      name="coupon"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={MAX_COUPON_LENGTH}
                      value={coupons[set.id] ?? ''}
                      onChange={(event) =>
                        setCoupons((was) => ({ ...was, [set.id]: event.target.value }))
                      }
                      aria-label={plain('checkout.coupon', mode)}
                      className={`${FIELD} uppercase`}
                    />
                  </>
                ) : null}
                <button
                  type="button"
                  onClick={() => void unlock(set)}
                  // Disabled only while THIS set's order is being made or
                  // its payment is being checked, so the other sets on the
                  // page stay tappable and this one cannot be ordered twice.
                  disabled={status?.kind === 'working' || status?.kind === 'checking'}
                  aria-label={unlockLabels(set.priceInr, mode).join(' / ')}
                  className={`${UNLOCK} tabular-nums disabled:opacity-60`}
                >
                  <span className="flex flex-col items-center">
                    {unlockLabels(set.priceInr, mode).map((line, index) => (
                      <span key={line} className={index === 0 ? undefined : 'text-xs'}>
                        {line}
                      </span>
                    ))}
                  </span>
                </button>
              </div>
            )}

            {/* The one banner for this set, and it sits OUTSIDE the unlock
                panel above (issue 60-after-pay-screen): the panel goes away
                the moment the set opens, and "Payment received." has to stay
                on screen when it does.

                `aria-live="polite"` because the sentence changes under the
                student while they read it: Opening -> Checking -> Received.
                A payment they cannot see the state of is the whole gap. */}
            {status ? (
              <div className="flex flex-col gap-3">
                <p
                  role="status"
                  aria-live="polite"
                  className={
                    status.kind === 'error' || status.kind === 'unconfirmed'
                      ? 'text-sm leading-5 text-wrong'
                      : status.kind === 'received' || status.kind === 'free'
                        ? 'text-sm leading-5 font-medium text-correct'
                        : 'text-sm leading-5 text-muted-foreground'
                  }
                >
                  {plain(
                    status.kind === 'error' ? status.message : UNLOCK_MESSAGE[status.kind],
                    mode,
                  )}
                </p>

                {/* READS, and only reads. `check()` goes to
                    `/api/me/set-access`, which has no POST on it, so this
                    button can never become a second charge. */}
                {status.kind === 'slow' || status.kind === 'unconfirmed' ? (
                  <button type="button" onClick={() => check(set, 'again', status.kind)} className={ACTION}>
                    <span className="flex flex-col items-center">
                      <Lines keyName="checkout.checkAgain" mode={mode} />
                    </span>
                  </button>
                ) : null}

                {/* NO second checkout button here (issue
                    60b-dismiss-checks-access). We could not confirm the
                    payment, so offering "Try again" right under that sentence
                    invites a second charge for money that may already be ours.
                    The set's own Unlock button is still on screen for a
                    student who really was not charged, and the server refuses
                    a second order while one is pending (issue 61). */}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
