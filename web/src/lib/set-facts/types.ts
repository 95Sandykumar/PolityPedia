/**
 * The facts a student reads BEFORE paying for a mock set
 * (issue 62-prepay-card-and-my-purchases).
 *
 * Pure code: no fetch, no env, no Supabase. `reader.ts` does the reading and
 * this file turns what it read into the rows the card draws.
 *
 * TWO RULES THIS FILE KEEPS.
 *
 *  1. The price is the set's own `price_inr`, the same number
 *     `start_set_purchase()` quotes (F-G2). Nothing here computes a price, and
 *     the label says "before any coupon" because a coupon is decided by the
 *     server, after the tap.
 *  2. "Access until" is the date `grant_purchase()` WILL write, so it is a
 *     copy of that rule (X2, 0027 and 0034): the teacher's next exam date plus
 *     30 days, or 12 months from now when no usable date is set. The PGlite
 *     test `test/set-facts.test.ts` runs the real grant and compares the two,
 *     so the copy cannot drift quietly.
 *
 * NO TAX WORDS. The tax rule is unverified (0027 X4), so nothing on this card
 * says the price includes or excludes tax. It says "Price charged".
 */
import { dictionary, plain, type LangMode, type MessageKey } from '@/lib/i18n';
import { markingOf } from '@/lib/practice/types';
import { rupees } from '@/lib/set-access/types';

/** X2: how long after the teacher's exam date a bought set stays open. */
export const ACCESS_DAYS_AFTER_EXAM = 30;

/** X2: how long a bought set stays open when no usable exam date is set. */
export const ACCESS_FALLBACK_MONTHS = 12;

/**
 * Support and refund, ONE key. Ticket H8 supplies the real text; until then
 * the dictionary holds a clearly marked placeholder and every screen reads it
 * from here, so replacing it is one edit.
 */
export const REFUND_SUPPORT_KEY = 'support.refund' satisfies MessageKey;

/**
 * Where the support text links to. NULL until H8 supplies an address, and a
 * null renders as plain text: a made-up link is worse than none.
 */
export const SUPPORT_HREF: string | null = null;

const DAY_MS = 86_400_000;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Midnight UTC of a `YYYY-MM-DD` date, or null when it is not a real date. */
function dayStart(value: string | null | undefined): number | null {
  const found = typeof value === 'string' ? DATE_ONLY.exec(value) : null;
  if (!found) return null;
  const at = Date.UTC(Number(found[1]), Number(found[2]) - 1, Number(found[3]));
  const back = new Date(at);
  // Date.UTC rolls 31 February into March; the round trip catches it.
  return back.toISOString().slice(0, 10) === value ? at : null;
}

/** `now + interval 'N months'` the way Postgres does it: the day clamps to the month's end. */
function addMonthsUtc(from: Date, months: number): Date {
  const out = new Date(from.getTime());
  const day = out.getUTCDate();
  out.setUTCDate(1);
  out.setUTCMonth(out.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0),
  ).getUTCDate();
  out.setUTCDate(Math.min(day, lastDay));
  return out;
}

/**
 * The moment access will end if the student pays now, as an ISO string.
 *
 * Mirrors `open_until` in `grant_purchase()`:
 *
 *   exam_day is not null and (exam_day + 30) > current_date
 *     -> (exam_day + 30)::timestamptz        (midnight UTC)
 *   else now() + interval '12 months'
 *
 * `current_date` is the UTC date, as it is on Supabase.
 */
export function accessUntil(nextExamDate: string | null | undefined, now: Date = new Date()): string {
  const examDay = dayStart(nextExamDate);
  if (examDay !== null) {
    const closes = examDay + ACCESS_DAYS_AFTER_EXAM * DAY_MS;
    const today = dayStart(now.toISOString().slice(0, 10)) ?? now.getTime();
    if (closes > today) return new Date(closes).toISOString();
  }
  return addMonthsUtc(now, ACCESS_FALLBACK_MONTHS).toISOString();
}

/** The two columns of the exam this card needs, plus whether they are confirmed. */
export interface ExamFacts {
  marksCorrect: number | null;
  marksWrong: number | null;
  markingUnverified: boolean;
}

/** Everything the card shows for one set. */
export interface SetFacts {
  setId: string;
  testCount: number;
  /** Null when the count could not be read: never guessed. */
  questionCount: number | null;
  /**
   * True when the count read FAILED. The card then says "Question count
   * unavailable" instead of dropping the row, so a failed read is never
   * mistaken for a set with nothing to count.
   */
  questionCountFailed: boolean;
  /** Null when the set has no tests. */
  minutes: { min: number; max: number } | null;
  /** Null when the exam has no published scheme. We never invent one. */
  marking: { marksCorrect: number; marksWrong: number; unverified: boolean } | null;
  /** ISO string, as `grant_purchase()` will write it. */
  accessUntil: string;
  /** The set's own price, the number the server quotes. */
  priceInr: number;
}

export interface BuildSetFactsInput {
  setId: string;
  priceInr: number;
  /** One `duration_min` per test of the set. */
  durations: readonly number[];
  questionCount: number | null;
  /** Defaults to false. */
  questionCountFailed?: boolean;
  exam: ExamFacts | null;
  nextExamDate: string | null;
  now?: Date;
}

export function buildSetFacts(input: BuildSetFactsInput): SetFacts {
  // STAYS THE EXAM's marking, on purpose (issue 88). A set holds many tests and
  // each one may carry its own `marks_correct` / `marks_wrong` (0068), so there
  // is no single per-test number to print on a set card. `markingOfTest` is for
  // a screen that sits ONE test; this fact answers "what does this exam mark
  // like?" before the student has picked a test at all.
  const { durations, exam } = input;
  const known = exam !== null && exam.marksCorrect !== null && exam.marksWrong !== null;
  const marking = known
    ? { ...markingOf(exam), unverified: exam.markingUnverified }
    : null;

  return {
    setId: input.setId,
    testCount: durations.length,
    questionCount: input.questionCount,
    questionCountFailed: input.questionCountFailed ?? false,
    minutes:
      durations.length === 0
        ? null
        : { min: Math.min(...durations), max: Math.max(...durations) },
    marking,
    accessUntil: accessUntil(input.nextExamDate, input.now ?? new Date()),
    priceInr: input.priceInr,
  };
}

/** `en-IN` for both languages: numbers stay in Latin digits (DESIGN.md section 1). */
export function formatDate(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return at.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
}

/** "+4 marks", "-1 mark", "0 marks". A mark of exactly one is singular in English. */
function marksText(value: number, lang: 'en' | 'hi'): string {
  const shown = `${value > 0 ? '+' : ''}${Number(value.toFixed(2))}`;
  if (lang === 'hi') return `${shown} अंक`;
  return `${shown} ${Math.abs(value) === 1 ? 'mark' : 'marks'}`;
}

export interface FactRow {
  id: 'tests' | 'questions' | 'minutes' | 'marking' | 'until' | 'price';
  label: string;
  value: string;
}

/**
 * The rows of the card, one string per row. In `both` mode label and value
 * carry English then Hindi, joined by " / ", the same shape `plain()` gives.
 */
export function factRows(facts: SetFacts, mode: LangMode): FactRow[] {
  const langs: ('en' | 'hi')[] = mode === 'both' ? ['en', 'hi'] : [mode];
  const each = (make: (lang: 'en' | 'hi') => string): string => {
    const lines = langs.map(make);
    return lines.every((line) => line === lines[0]) ? lines[0] : lines.join(' / ');
  };
  const say = (key: MessageKey, lang: 'en' | 'hi'): string => dictionary[lang][key];

  const rows: FactRow[] = [];
  const row = (id: FactRow['id'], labelKey: MessageKey, value: string) =>
    rows.push({ id, label: plain(labelKey, mode), value });

  row('tests', 'setFacts.tests', String(facts.testCount));
  if (facts.questionCount !== null) {
    row('questions', 'setFacts.questions', String(facts.questionCount));
  } else if (facts.questionCountFailed) {
    row(
      'questions',
      'setFacts.questions',
      each((lang) => say('setFacts.countUnavailable', lang)),
    );
  }
  if (facts.minutes) {
    const { min, max } = facts.minutes;
    row(
      'minutes',
      'setFacts.minutes',
      min === max
        ? String(min)
        : each((lang) => fill(say('setFacts.range', lang), { min: String(min), max: String(max) })),
    );
  }
  row(
    'marking',
    'setFacts.marking',
    facts.marking
      ? each((lang) => {
          const base = fill(say('setFacts.markingValue', lang), {
            right: marksText(facts.marking!.marksCorrect, lang),
            wrong: marksText(facts.marking!.marksWrong, lang),
          });
          return facts.marking!.unverified ? `${base} ${say('setFacts.markingUnverified', lang)}` : base;
        })
      : each((lang) => say('setFacts.markingUnknown', lang)),
  );
  row('until', 'setFacts.until', formatDate(facts.accessUntil));
  rows.push(priceRow(facts.priceInr, mode));
  return rows;
}

/**
 * The price row on its own, so the card can still show it when the other
 * facts could not be read. One place, so both routes say it the same way.
 */
export function priceRow(priceInr: number, mode: LangMode): FactRow {
  const langs: ('en' | 'hi')[] = mode === 'both' ? ['en', 'hi'] : [mode];
  const lines = langs.map((lang) => rupees(priceInr, lang));
  return {
    id: 'price',
    label: plain('setFacts.price', mode),
    value: lines.every((line) => line === lines[0]) ? lines[0] : lines.join(' / '),
  };
}
