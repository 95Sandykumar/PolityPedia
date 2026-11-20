/**
 * The due list behind the Home "Today" card (issue 75-today-card).
 *
 * Server only, READ ONLY. Ticket 74 gave every saved WRONG question a review
 * date; the Saved tab shows a badge for it, but a student only opens Saved
 * when they already remember it exists (walk persona-2 opportunity 2, gap 6).
 * This reader is what lets HOME say it first: "N questions due", one tap.
 *
 * OWN ROWS, AND NOT BY A FILTER. The read goes through
 * `readSavedQuestionsResult`, which carries the student's own access token out
 * of the httpOnly session cookie, so Postgres decides the rows
 * (`saved_questions_select_own`, 0014). There is no `user_id` argument here to
 * get wrong, and no service-role key anywhere near it.
 *
 * NO QUERY OF ITS OWN (B8). It reuses the Saved tab's one request, due dates
 * and all, and does the "is it due" judgement in the same pure functions the
 * Saved badge uses (`isDue`, `sortDueFirst` in `schedule.ts`). So the rule for
 * "due today" still lives in exactly one place, and Home and Saved can never
 * disagree about the number.
 *
 * AT MOST TEN. The card promises a session a student can finish before the bus
 * comes, not a backlog. 25 due reads as "10 questions due" and the other 15
 * wait for tomorrow, which is also what the Saved tab is for.
 *
 * A FAILED READ IS NOT "CAUGHT UP" (54a). The result keeps `ok` and `data`
 * apart, so a Supabase hiccup gives `{ ok: false }` and the page draws NO
 * card. Telling a student with 12 due questions that they are all caught up
 * would be the read-error bug in its most expensive form: they would stop
 * revising.
 */
import type { AuthSession } from '@/lib/auth/types';
import { tilePath } from '@/lib/follows/types';
import { readFailed, readOk, type ReadResult } from '@/lib/read-result';
import { isDue, sortDueFirst } from './schedule';
import { readSavedQuestionsResult, type SavedReadOptions } from './student-page';
import type { SavedItem } from './types';

/** The most the card ever offers in one go. The issue says 10, so 10. */
export const DUE_CAP = 10;

export interface DueToday {
  /** How many are offered: `items.length`, so never more than `DUE_CAP`. */
  count: number;
  /** The due questions, longest overdue first, capped at `DUE_CAP`. */
  items: SavedItem[];
}

const NOTHING: DueToday = { count: 0, items: [] };

/** Injected in tests only. Production passes nothing: real env, real clock. */
export interface DueTodayOptions extends SavedReadOptions {
  /** The instant "due" is judged against. Defaults to now. */
  now?: Date;
}

/**
 * The due part of a saved list, longest overdue first, capped at `DUE_CAP`.
 *
 * Pure: no clock, no network. Only WRONG rows carry a schedule (0069), and a
 * row with no due date is never due, so a Marked row cannot reach the card.
 */
export function dueToday(items: readonly SavedItem[], now: Date): DueToday {
  const due = items.filter((one) => one.tag === 'wrong' && isDue(one.dueAt, now));
  const capped = sortDueFirst(due, now).slice(0, DUE_CAP);
  return { count: capped.length, items: capped };
}

/** The caller's own questions due today, or `{ ok: false }` if the read broke. */
export async function readDueTodayResult(
  session: AuthSession | null,
  options: DueTodayOptions = {},
): Promise<ReadResult<DueToday>> {
  // Signed out is not broken: there is nothing of theirs to read, and nothing
  // is fetched. The page draws no card for a visitor anyway.
  if (!session) return readOk(NOTHING);

  const read = await readSavedQuestionsResult(session, options);
  if (!read.ok) return readFailed<DueToday>();
  return readOk(dueToday(read.data, options.now ?? new Date()));
}

/**
 * Where "nothing due" sends a student: the teacher's mock tests.
 *
 * One followed teacher is the common case and gets their own mocks page. With
 * several, the Practice hub is the honest answer: it lists every followed
 * teacher's mocks, so the app does not pick a favourite. With NONE, there is
 * no teacher to link to at all, and sending them to an empty hub would be a
 * dead end, so they go to Teachers to find one first.
 */
export function caughtUpHref(teachers: readonly { userId: string }[]): string {
  const only = teachers.length === 1 ? teachers[0] : null;
  if (only) return tilePath(only.userId, 'mocks');
  return teachers.length === 0 ? '/teachers' : '/practice';
}
