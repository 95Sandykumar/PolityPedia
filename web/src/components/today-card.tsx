'use client';

/**
 * The Home "Today" card (issue 75-today-card).
 *
 * Ticket 74 gave saved wrong questions a review date, and ticket 73 gave them
 * a one-tap practise sitting. Both of them live behind the Saved tab, which a
 * student has to remember to open (walk persona-2 opportunity 2, gap 6). This
 * card is the daily nudge on the screen they land on: how many questions are
 * due, and one button that starts them.
 *
 * Two shapes, from one number the PAGE read on the server:
 *
 *  * `count > 0`  -- "N questions due" and Start.
 *  * `count === 0` -- "You are all caught up" and a link to the teacher's mock
 *                     tests, so a caught-up student has somewhere to go next
 *                     instead of a dead card.
 *
 * A PAGE VIEW WRITES NOTHING (the issue's design constraint). Drawing this card
 * only reads. The sitting is created by the Start TAP, which posts to our own
 * route; the button is off while that call is in flight, so two quick taps are
 * one sitting, never two.
 *
 * WHAT START OPENS. Ticket 73's saved WRONG sitting: the student's own saved
 * wrong questions, newest first, picked by `start_saved_session('wrong')` in
 * Postgres (0052), which also drops anything they may not read. Every due
 * question is in that set. Narrowing the SQL to the due rows ALONE would need a
 * new database function, and this ticket owns no migration, so the card's
 * number is the due count and the sitting is the Wrong sitting.
 *
 * A client component, because the Start tap holds state. The client is a PROP,
 * so the test injects a fake: no network call and no key in the suite
 * (web/CLAUDE.md). It posts to our own route and never holds a Supabase key.
 *
 * `prefetch={false}` on the link (B3).
 */
import { ListChecks, PlayCircle } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { Lines } from '@/components/student-ui';
import { DEFAULT_MODE, labels, plain, type LangMode } from '@/lib/i18n';
import { createBrowserSavedSessionClient } from '@/lib/saved-session/browser-session-client';
import type { BrowserSavedSessionClient } from '@/lib/saved-session/types';

/** The one filled button on the card: it starts the sitting (DESIGN.md 5). */
const START =
  'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-base font-medium text-primary-foreground transition-colors duration-100 disabled:opacity-50';

/** The caught-up state only offers somewhere to go, so it is an outline. */
const GO =
  'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[10px] border border-primary bg-card px-4 text-base font-medium text-primary transition-colors duration-100';

export function TodayCard({
  count,
  mocksHref,
  mode = DEFAULT_MODE,
  sessionClient,
  onStarted = (href: string) => window.location.assign(href),
}: {
  /** How many questions are due, read on the server. Already capped at 10. */
  count: number;
  /** Where a caught-up student goes next: `caughtUpHref()` picked it. */
  mocksHref: string;
  mode?: LangMode;
  /**
   * Starts the sitting (ticket 73). Left out, the real one posts to our own
   * route. A tap starts it; showing the card never does.
   */
  sessionClient?: BrowserSavedSessionClient;
  /** Where to go once the sitting exists. Tests pass a spy. */
  onStarted?: (href: string) => void;
}) {
  const fallback = useMemo(() => createBrowserSavedSessionClient(), []);
  const sessions = sessionClient ?? fallback;
  /** idle, a start in flight, nothing to practise, or the call failed. */
  const [state, setState] = useState<'idle' | 'starting' | 'none' | 'failed'>('idle');
  /** Covers the gap before React re-renders the disabled button. */
  const starting = useRef(false);

  async function start(): Promise<void> {
    if (starting.current) return;
    starting.current = true;
    setState('starting');
    try {
      const href = await sessions.start('wrong');
      if (href === null) {
        setState('none');
        return;
      }
      // Left on 'starting' while the browser navigates, so the button stays off.
      onStarted(href);
    } catch {
      setState('failed');
    } finally {
      starting.current = false;
    }
  }

  return (
    <section
      aria-label={plain('today.title', mode)}
      className="flex flex-col gap-3 rounded-[10px] border border-border bg-card p-4"
    >
      <div className="flex flex-col gap-1">
        <p className="text-sm leading-5 text-muted-foreground">{plain('today.title', mode)}</p>

        {count > 0 ? (
          // One block per language, and {n} is replaced in EACH of them, so a
          // Hindi reader reads the number too (DESIGN.md section 1).
          <p className="text-[18px] leading-7 font-bold tabular-nums">
            {labels('today.due', mode).map((line, index) => (
              <span key={line} className={index === 0 ? 'block' : 'block text-xs'}>
                {line.replace('{n}', String(count))}
              </span>
            ))}
          </p>
        ) : (
          <p className="text-[18px] leading-7 font-bold">
            <Lines keyName="today.caughtUp" mode={mode} />
          </p>
        )}
      </div>

      {count > 0 ? (
        <>
          <button
            type="button"
            onClick={start}
            disabled={state === 'starting'}
            aria-label={plain('today.start', mode)}
            className={START}
          >
            <PlayCircle aria-hidden="true" className="size-5 shrink-0" strokeWidth={2} />
            <span>
              <Lines keyName="today.start" mode={mode} />
            </span>
          </button>

          {/* Both silences are said out loud: a student who tapped and went
              nowhere would think the card is broken. */}
          {state === 'none' || state === 'failed' ? (
            <p role="status" className="text-sm leading-5 text-muted-foreground">
              {plain(state === 'none' ? 'saved.practiseNone' : 'saved.practiseFailed', mode)}
            </p>
          ) : null}
        </>
      ) : (
        <Link
          href={mocksHref}
          prefetch={false}
          aria-label={plain('today.mocks', mode)}
          className={GO}
        >
          <ListChecks aria-hidden="true" className="size-5 shrink-0" strokeWidth={2} />
          <span>
            <Lines keyName="today.mocks" mode={mode} />
          </span>
        </Link>
      )}
    </section>
  );
}
