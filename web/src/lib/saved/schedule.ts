/**
 * The spaced repetition rule for saved wrong questions (issue 74).
 *
 * ONE PURE FUNCTION OWNS THE RULE. `nextSchedule` is the only place that says
 * "1 day, then 3, then 7". The database only stores what it returns (0069
 * checks the values are on the ladder, it does not compute them), and nothing
 * here reads a clock or the network: `now` is always passed in.
 *
 * THE RULE.
 *   * Wrong answer, any time: interval 1 day, repetitions 0.
 *   * Right answer: one step up the ladder 1 -> 3 -> 7. At 7 it stays at 7.
 *
 * INDIA TIME. "Due today" is an India calendar day (Asia/Kolkata is UTC+05:30
 * all year, no daylight saving). A due date is therefore the India MIDNIGHT that
 * starts the due day, so a wrong answer at 11:59 pm Monday is due Tuesday
 * 00:00 IST and one at 12:01 am Tuesday is due Wednesday 00:00 IST. A question
 * is due when that midnight has passed.
 */

/** The ladder of review gaps, in days. */
export const INTERVAL_LADDER = [1, 3, 7] as const;

const DAY_MS = 24 * 60 * 60 * 1000;
/** UTC+05:30, with no daylight saving to account for. */
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** What the database stores per saved wrong question. */
export interface ScheduleState {
  intervalDays: number;
  repetitions: number;
}

export interface Schedule extends ScheduleState {
  /** ISO instant: the India midnight that starts the due day. */
  dueAt: string;
}

/** The India midnight that starts the calendar day containing `now`. */
function istDayStart(now: Date): number {
  const shifted = now.getTime() + IST_OFFSET_MS;
  return Math.floor(shifted / DAY_MS) * DAY_MS - IST_OFFSET_MS;
}

function stepUp(intervalDays: number): number {
  // Anything off the ladder (a bad row) counts as the first step, so a right
  // answer still moves it onto the ladder instead of throwing.
  const at = INTERVAL_LADDER.findIndex((step) => step === intervalDays);
  const from = at === -1 ? 0 : at;
  return INTERVAL_LADDER[Math.min(from + 1, INTERVAL_LADDER.length - 1)];
}

/**
 * The state after one answer. `prev` is null for a question with no schedule
 * yet. Never mutates `prev`.
 */
export function nextSchedule(prev: ScheduleState | null, correct: boolean, now: Date): Schedule {
  // No schedule yet counts as the first step, interval 1 and 0 repetitions.
  const from = prev ?? { intervalDays: 1, repetitions: 0 };
  const intervalDays = correct ? stepUp(from.intervalDays) : 1;
  const repetitions = correct ? from.repetitions + 1 : 0;
  return {
    intervalDays,
    repetitions,
    dueAt: new Date(istDayStart(now) + intervalDays * DAY_MS).toISOString(),
  };
}

/** True when the due date has passed. No date, or garbage, is never due. */
export function isDue(dueAt: string | null | undefined, now: Date): boolean {
  if (dueAt === null || dueAt === undefined) return false;
  const due = Date.parse(dueAt);
  return Number.isFinite(due) && due <= now.getTime();
}

interface Schedulable {
  tag: 'wrong' | 'marked';
  dueAt?: string | null;
}

/** How many Wrong rows are due. Marked rows have no schedule. */
export function countDue(rows: readonly Schedulable[], now: Date): number {
  let total = 0;
  for (const row of rows) if (row.tag === 'wrong' && isDue(row.dueAt, now)) total += 1;
  return total;
}

/**
 * Due rows first, the longest overdue at the top. Every other row keeps the
 * order it came in (newest saved first). Returns a new array.
 */
export function sortDueFirst<T extends Schedulable>(rows: readonly T[], now: Date): T[] {
  const due: T[] = [];
  const rest: T[] = [];
  for (const row of rows) (row.tag === 'wrong' && isDue(row.dueAt, now) ? due : rest).push(row);
  due.sort((a, b) => Date.parse(a.dueAt as string) - Date.parse(b.dueAt as string));
  return [...due, ...rest];
}
