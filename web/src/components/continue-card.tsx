/**
 * The "Continue" card at the top of Home (issue 69-continue-card).
 *
 * A student who left a sitting open had no way back to it: the server resumed
 * one happily, but no screen said one existed (persona-2 step 1, gap 6). This
 * card is that one tap. It is the FIRST card on Home, above the next-exam card,
 * because finishing something already started beats starting something new.
 *
 * The page decides WHETHER to draw it (an open sitting exists); this file only
 * draws. Two shapes, from one flag:
 *
 *  * open  -- "Resume", into the player's own URL with the mode kept, so an
 *             exam resumes as an exam and not as untimed practice.
 *  * expired -- an EXAM past its deadline. "Submit your finished paper": the
 *             sitting is over, and the only thing left to do is close it.
 *
 * `prefetch={false}` (B3). A server component: no state, nothing ships.
 */
import { PlayCircle, Send } from 'lucide-react';
import Link from 'next/link';
import { Lines } from '@/components/student-ui';
import type { OpenAttempt } from '@/lib/attempts/open-attempt';
import { DEFAULT_MODE, plain, type LangMode, type MessageKey } from '@/lib/i18n';

/** The mode chip: the word the student picked when they started. */
const MODE_KEY: Record<OpenAttempt['mode'], MessageKey> = {
  practice: 'continue.practice',
  exam: 'continue.exam',
};

export function ContinueCard({
  open,
  mode = DEFAULT_MODE,
}: {
  open: OpenAttempt;
  mode?: LangMode;
}) {
  const actionKey: MessageKey = open.expired ? 'continue.submit' : 'continue.resume';
  const Icon = open.expired ? Send : PlayCircle;
  // A saved sitting has no paper and no test, so it is named by what it is.
  const title = open.title ?? plain('continue.saved', mode);

  return (
    <section
      aria-label={plain('continue.title', mode)}
      className="flex flex-col gap-3 rounded-[10px] border border-border bg-card p-4"
    >
      <div className="flex flex-col gap-1">
        <p className="text-sm leading-5 text-muted-foreground">
          {plain('continue.title', mode)}
        </p>
        <p className="text-[18px] leading-7 font-bold">{title}</p>
        <p className="text-sm leading-5 text-muted-foreground tabular-nums">
          {plain(MODE_KEY[open.mode], mode)}
          <span aria-hidden="true"> · </span>
          {open.expired
            ? plain('continue.expired', mode)
            : `${plain('continue.question', mode)} ${open.questionNumber}`}
        </p>
      </div>
      <Link
        href={open.href}
        prefetch={false}
        aria-label={plain(actionKey, mode)}
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-base font-medium text-primary-foreground transition-colors duration-100"
      >
        <Icon aria-hidden="true" className="size-5 shrink-0" strokeWidth={2} />
        <span>
          <Lines keyName={actionKey} mode={mode} />
        </span>
      </Link>
    </section>
  );
}
