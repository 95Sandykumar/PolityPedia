/**
 * The "Your progress" read (issue 70b-progress-in-me, slice 2 of 2 of ticket
 * 70). Walk persona-2 step 12: "There is no progress anywhere: no tests taken,
 * accuracy, streak."
 *
 * Server only, read only, no migration of its own. ONE request with the
 * student's own access token (B8): `public.student_progress()` (0073) counts
 * four numbers and a 14 day strip in a single row, so the Me page cannot turn
 * one section into five round trips.
 *
 * NO ARGUMENT IS SENT. The function answers for the CALLER and takes no user
 * id, so there is no parameter a request could point at another student. The
 * token in the header is the whole of the authorisation: the function is
 * SECURITY INVOKER, RLS applies inside it, and it filters on `auth.uid()` on
 * top of that (70a).
 *
 * A failed read THROWS, and a missing row throws too. The function ALWAYS
 * returns exactly one row, zeros included, so "no row" is a broken read and
 * not a new student (issue 54a: a student with a 12 day streak must never be
 * told "no practice yet" because a column went missing). `readStudentProgress
 * Result` wraps the throw in the shared `ReadResult`, so the page shows the
 * read-error state with Retry instead of a wall of zeros.
 *
 * Supabase and env access is lazy: nothing is read at import time, so the
 * build works with no environment variables (web/CLAUDE.md).
 */
import { readSupabaseEnv } from '@/lib/auth/env';
import type { AuthSession } from '@/lib/auth/types';
import { readOk, readWithProbe, type ReadResult } from '@/lib/read-result';
import type { ProgressDay, StudentProgress } from './types';

const PROGRESS = '/rest/v1/rpc/student_progress';

/**
 * How many days the strip holds. The number lives in `0073_student_progress
 * .sql` as well; this copy is what the screen draws and what the tests count.
 */
export const ACTIVITY_DAYS = 14;

/** Injected in tests only. Production passes nothing and the env is read lazily. */
export interface ProgressOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

/**
 * A whole number, or null.
 *
 * `count(*)` is a bigint, and PostgREST sends a bigint as a JSON STRING once
 * it is bigger than the safe integer range, so a numeric string is accepted
 * the same way `score_attempt`'s reader accepts one. Anything else is null,
 * which makes the whole row unreadable: a missing number must never arrive on
 * the screen as a confident 0.
 */
function wholeNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return Number(value);
  return null;
}

/** One `{ day, answered }` of the jsonb strip, or null for one that cannot be drawn. */
function readDay(value: unknown): ProgressDay | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const answered = wholeNumber(raw.answered);
  if (typeof raw.day !== 'string' || raw.day.length === 0 || answered === null) return null;
  return { day: raw.day, answered };
}

/**
 * Turn the function's one row into the section's numbers, or null.
 *
 * Pure, so the row can come from PostgREST or straight out of Postgres in a
 * database test. ALL OR NOTHING on purpose: one unreadable number or an
 * undrawable strip makes the whole row null, and the caller turns that into a
 * failed read. A half-read row would show a real "4 tests" beside an invented
 * "0% accuracy", which is worse than saying the read broke.
 */
export function mapProgressRow(raw: unknown): StudentProgress | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;

  const testsTaken = wholeNumber(row.tests_taken);
  const answersGiven = wholeNumber(row.answers_given);
  const answersRight = wholeNumber(row.answers_right);
  const accuracyPercent = wholeNumber(row.accuracy_percent);
  const currentStreak = wholeNumber(row.current_streak);
  if (
    testsTaken === null ||
    answersGiven === null ||
    answersRight === null ||
    accuracyPercent === null ||
    currentStreak === null
  ) {
    return null;
  }

  if (!Array.isArray(row.activity)) return null;
  const activity: ProgressDay[] = [];
  for (const one of row.activity) {
    const day = readDay(one);
    // A dropped cell and a zero cell look the same on a strip, so one bad day
    // fails the row rather than shortening it.
    if (!day) return null;
    activity.push(day);
  }

  return { testsTaken, answersGiven, answersRight, accuracyPercent, currentStreak, activity };
}

/**
 * The signed-in student's own progress, or null when nobody is signed in.
 *
 * No session is null and no request: there is no token to read with, and a
 * visitor has no progress. A missing env, any HTTP error and a missing row all
 * THROW.
 */
export async function readStudentProgress(
  session: AuthSession | null,
  options: ProgressOptions = {},
): Promise<StudentProgress | null> {
  if (!session) return null;

  const env = readSupabaseEnv(options.env ?? process.env);
  if (!env) throw new Error('Supabase is not configured');
  const doFetch = options.fetchImpl ?? fetch;

  const res = await doFetch(`${env.url}${PROGRESS}`, {
    method: 'POST',
    headers: {
      apikey: env.anonKey,
      authorization: 'Bearer ' + session.accessToken,
      accept: 'application/json',
      'content-type': 'application/json',
    },
    // No argument. The function has none (70a).
    body: '{}',
    cache: 'no-store',
  });
  // The status, never the body: a message from PostgREST can name a function,
  // a column or a policy.
  if (!res.ok) throw new Error('student progress read failed with status ' + res.status);

  const body = (await res.json()) as unknown;
  // A `returns table` function arrives as an array of rows. One row, always.
  const row = Array.isArray(body) ? body[0] : body;
  const progress = mapProgressRow(row);
  if (!progress) throw new Error('student progress read returned no readable row');
  return progress;
}

/**
 * The same read, as the shared result the student screens use.
 *
 * `{ ok: true, data: null }` is the signed-out visitor: an honest "nothing to
 * show", so the section simply is not there. `{ ok: false }` is a broken read,
 * and the section shows the read-error state with Retry.
 */
export async function readStudentProgressResult(
  session: AuthSession | null,
  options: ProgressOptions = {},
): Promise<ReadResult<StudentProgress | null>> {
  if (!session) return readOk<StudentProgress | null>(null);

  return readWithProbe<StudentProgress | null>(
    (fetchImpl) =>
      readStudentProgress(session, {
        ...(options.env ? { env: options.env } : {}),
        fetchImpl,
      }),
    options.fetchImpl,
  );
}
