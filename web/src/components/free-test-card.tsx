/**
 * The "Start your free test" card on Home
 * (issue 68-free-test-card-and-mock-list-cleanup).
 *
 * Home showed a student who follows nobody an empty strip and never the free
 * sample (persona-1 step 5). This card is the first step: one tap into the
 * first live free sample for the student's exam. The page decides WHETHER to
 * draw it (no follows, a sample exists); this file only draws.
 *
 * Practice mode, because a first test should show answers as you go. The link
 * is the player's own URL (`mockPlayerPath`), and the player's RLS is the gate,
 * so a free sample opens for everyone and nothing else does.
 *
 * `prefetch={false}` (B3). A server component: no state, nothing ships.
 */
import { PlayCircle } from 'lucide-react';
import Link from 'next/link';
import { Lines } from '@/components/student-ui';
import { DEFAULT_MODE, plain, type LangMode } from '@/lib/i18n';
import type { FreeSample } from '@/lib/mocks/free-sample';
import { mockPlayerPath } from '@/lib/set-access/types';

export function FreeTestCard({
  sample,
  mode = DEFAULT_MODE,
}: {
  sample: FreeSample;
  mode?: LangMode;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-[10px] border border-border bg-card p-4">
      <div className="flex flex-col gap-1">
        <p className="text-sm leading-5 text-muted-foreground">
          {plain('home.freeTestHint', mode)}
        </p>
        <p className="text-[18px] leading-7 font-bold">{sample.title}</p>
      </div>
      <Link
        href={mockPlayerPath(sample.teacherId, sample.testId, { mode: 'practice' })}
        prefetch={false}
        aria-label={plain('home.freeTest', mode)}
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-base font-medium text-primary-foreground transition-colors duration-100"
      >
        <PlayCircle aria-hidden="true" className="size-5 shrink-0" strokeWidth={2} />
        <span>
          <Lines keyName="home.freeTest" mode={mode} />
        </span>
      </Link>
    </section>
  );
}
