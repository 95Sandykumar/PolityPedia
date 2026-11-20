/**
 * "Your progress" in Me (issue 70b-progress-in-me, slice 2 of 2 of ticket 70).
 *
 * Walk persona-2 step 12 and gaps 2 and 3: a student could take ten mock tests
 * and the app never told them so. This is the one place that sums their own
 * work up: tests taken, overall accuracy, the current streak and a 14 day
 * activity strip.
 *
 * A server component. It holds no state and reads nothing: it draws the ONE
 * result `readStudentProgressResult` hands over (B8, one query for the whole
 * section). `ReadError` is the only client thing it renders, and only because
 * Retry needs a router.
 *
 * THREE STATES, NEVER MIXED UP (issue 54a):
 *
 *   * `{ ok: false }` -> the shared read-error state with Retry. NOT zeros. A
 *     student with a 12 day streak must never be shown "0" because a read
 *     broke.
 *   * nothing answered AND no test taken -> the friendly empty state with one
 *     way out of it. This is a REAL answer from the database, not an absence:
 *     the function always returns a row (0073).
 *   * anything else -> the numbers and the strip.
 *
 * A signed-out visitor has no progress, so the result carries `null` and this
 * renders nothing at all.
 *
 * DESIGN.md: tokens only, 1 px borders, radius 10, no shadow, no gradient.
 * Numbers are `tabular-nums` and stay in Latin digits in both languages
 * (section 1), so the three tiles do not jiggle as the counts grow. The strip
 * is the primary token at three opacities, which is a tint and not a new
 * colour.
 */
import { CalendarCheck, Flame, Percent, TrendingUp } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { CARD, EmptyState, SectionTitle } from '@/components/student-ui';
import { ReadError } from '@/components/read-error';
import { plain, type LangMode, type MessageKey } from '@/lib/i18n';
import type { ProgressDay, StudentProgress } from '@/lib/progress/types';
import type { ReadResult } from '@/lib/read-result';

/** One number with its label. `testId` is how this section's test finds it. */
function Stat({
  Icon,
  labelKey,
  value,
  mode,
  testId,
}: {
  Icon: LucideIcon;
  labelKey: MessageKey;
  value: string;
  mode: LangMode;
  testId: string;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center">
      <Icon aria-hidden="true" className="size-5 text-primary" strokeWidth={2} />
      <span
        data-testid={testId}
        className="text-[22px] leading-8 font-bold tabular-nums"
      >
        {value}
      </span>
      <span className="text-sm leading-5 text-muted-foreground">{plain(labelKey, mode)}</span>
    </div>
  );
}

/**
 * How dark one cell of the strip is. Three steps, so a glance tells a busy day
 * from a quiet one without the student counting anything.
 */
function cellTone(answered: number): string {
  if (answered === 0) return 'bg-border';
  if (answered < 10) return 'bg-primary/40';
  return 'bg-primary';
}

/** The 14 day strip, oldest day on the left. A quiet day is a pale cell, never a gap. */
function ActivityStrip({ days, mode }: { days: readonly ProgressDay[]; mode: LangMode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm leading-5 text-muted-foreground">{plain('progress.last14', mode)}</p>
      {/* One image to a screen reader: 14 bare cells read out one by one
          would be noise. A pointer still gets the day and the count. */}
      <div role="img" aria-label={plain('progress.last14', mode)} className="flex items-end gap-1">
        {days.map((one) => (
          <span
            key={one.day}
            aria-hidden="true"
            data-testid="progress-day"
            data-day={one.day}
            data-answered={String(one.answered)}
            title={plain('progress.dayLabel', mode)
              .replace('{count}', String(one.answered))
              .replace('{day}', one.day)}
            className={`h-6 min-w-0 flex-1 rounded-full ${cellTone(one.answered)}`}
          />
        ))}
      </div>
    </div>
  );
}

export function ProgressSection({
  read,
  mode,
}: {
  read: ReadResult<StudentProgress | null>;
  mode: LangMode;
}) {
  // Signed out: no token, no progress, no section. Not an error and not empty.
  if (read.ok && read.data === null) return null;

  const progress = read.ok ? read.data : null;
  // A real answer from the database: nothing answered and no test submitted.
  const nothingYet =
    progress !== null && progress.answersGiven === 0 && progress.testsTaken === 0;

  return (
    <section aria-label={plain('progress.title', mode)} className="flex flex-col gap-3">
      <SectionTitle Icon={TrendingUp} titleKey="progress.title" mode={mode} />

      {progress === null ? (
        <ReadError mode={mode} />
      ) : nothingYet ? (
        <EmptyState
          Icon={TrendingUp}
          text={plain('progress.empty', mode)}
          hint={plain('progress.emptyHint', mode)}
          action={{ href: '/practice', label: plain('sui.noSavedAction', mode) }}
        />
      ) : (
        <div className={`${CARD} flex flex-col gap-4 p-4`}>
          <div className="flex items-start gap-3">
            <Stat
              Icon={CalendarCheck}
              labelKey="progress.tests"
              value={String(progress.testsTaken)}
              mode={mode}
              testId="progress-tests"
            />
            <Stat
              Icon={Percent}
              labelKey="progress.accuracy"
              value={`${progress.accuracyPercent}%`}
              mode={mode}
              testId="progress-accuracy"
            />
            <Stat
              Icon={Flame}
              labelKey="progress.streak"
              value={String(progress.currentStreak)}
              mode={mode}
              testId="progress-streak"
            />
          </div>
          <ActivityStrip days={progress.activity} mode={mode} />
        </div>
      )}
    </section>
  );
}
