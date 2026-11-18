/**
 * The newest OPEN sitting, for the Home "Continue" card (issue 69-continue-card).
 *
 * THE GAP THIS CLOSES. The server already RESUMES an open sitting when the
 * player is opened again (`openOrStartForPaper`, 0013), but nothing ever told
 * the student one was waiting. The demo student had two open sittings and Home
 * showed neither (persona-2 step 1, gap 6): the only way back in was to
 * remember which teacher, which set and which test, and tap through to it.
 *
 * Server only, READ ONLY. One request (B8), the student's own access token, and
 * `attempts_select_own` (0013) decides the row, so there is no `user_id` filter
 * here on purpose: a filter would be a second, weaker copy of that policy.
 *
 * THE PARENTS RIDE ALONG. `papers` and `mock_tests` are embedded, so the card
 * has the name without a second round trip, and `mock_sets` under the test
 * because the player's URL needs the teacher id. An embed RLS did not hand over
 * arrives as null, and a sitting whose parent we cannot name draws no card:
 * a "Continue" with a blank title would be worse than none.
 *
 * THE QUESTION NUMBER. `attempt_answers` is embedded too and the ANSWERED rows
 * are counted, so the card can say which question the student is on. A saved
 * sitting (0052) writes one unanswered row per question when it starts, which
 * is why `chosen_idx` decides and not the row count.
 *
 * EXPIRY IS NOT A FILTER. An exam sitting past its deadline is still open in
 * the database, and it is the one sitting a student most needs to get back
 * into: the card says "Submit your finished paper" instead of Resume. Practice
 * carries no deadline at all (`attempts_practice_no_deadline_check`, 0017), so
 * practice can never be expired.
 *
 * A broken read is `{ ok: false }`, never a quiet "nothing open": Home hides
 * the card either way, but the failure is filed for the admin alerts (54a).
 */
import type { AuthSession } from '@/lib/auth/types';
import { readSupabaseEnv } from '@/lib/auth/env';
import { readOk, readWithProbe, type ReadResult } from '@/lib/read-result';
import { savedSessionPlayPath } from '@/lib/saved-session/types';
import { mockPlayerPath } from '@/lib/set-access/types';
import { isAttemptMode, playerPath, type AttemptMode } from './types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A column list, never `select=*`. The three embeds are the parents and the answers. */
const SELECT = [
  'id',
  'mode',
  'source',
  'paper_id',
  'test_id',
  'deadline_at',
  'papers(label,teacher_id)',
  'mock_tests(title,mock_sets(teacher_id))',
  'attempt_answers(chosen_idx)',
].join(',');

/** Which kind of sitting this is. `saved` has no parent at all (0052). */
export type OpenAttemptKind = 'paper' | 'test' | 'saved';

/** Everything the Continue card needs for one open sitting. */
export interface OpenAttempt {
  attemptId: string;
  kind: OpenAttemptKind;
  mode: AttemptMode;
  /** The paper label or the test title. Null for a saved sitting: it has no name. */
  title: string | null;
  /** One tap back in. The player's own URL, so Back works. */
  href: string;
  /** The question the student is on, one-based. A fresh sitting is 1. */
  questionNumber: number;
  /** An EXAM sitting whose deadline has passed. The card then offers Submit. */
  expired: boolean;
}

/** Injected in tests only. Production passes nothing and the env is read lazily. */
export interface OpenAttemptOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** Milliseconds. Injected so the deadline test is not a clock race. */
  now?: number;
}

function answeredCount(raw: unknown): number {
  if (!Array.isArray(raw)) return 0;
  let total = 0;
  for (const one of raw as { chosen_idx?: unknown }[]) {
    if (typeof one?.chosen_idx === 'number') total += 1;
  }
  return total;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function uuid(value: unknown): string | null {
  return typeof value === 'string' && UUID_RE.test(value) ? value : null;
}

/**
 * The first usable row of the answer, or null. Pure, so it is easy to test.
 *
 * "First" is "newest": the query orders by `started_at` descending, so several
 * open sittings resolve to the one the student was last in.
 */
export function mapOpenAttemptRows(body: unknown, now: number): OpenAttempt | null {
  if (!Array.isArray(body)) return null;

  for (const raw of body as Record<string, unknown>[]) {
    const attemptId = uuid(raw?.id);
    if (!attemptId) continue;
    if (!isAttemptMode(raw?.mode)) continue;
    const mode = raw.mode;

    const paperId = uuid(raw?.paper_id);
    const testId = uuid(raw?.test_id);
    const paper = raw?.papers as { label?: unknown; teacher_id?: unknown } | null | undefined;
    const test = raw?.mock_tests as
      | { title?: unknown; mock_sets?: { teacher_id?: unknown } | null }
      | null
      | undefined;

    let kind: OpenAttemptKind;
    let title: string | null;
    let href: string;

    if (paperId) {
      const teacherId = uuid(paper?.teacher_id);
      const label = text(paper?.label);
      // RLS hid the paper, so we cannot name it. No card beats a blank one.
      if (!teacherId || !label) continue;
      kind = 'paper';
      title = label;
      href = playerPath(teacherId, paperId);
    } else if (testId) {
      const teacherId = uuid(test?.mock_sets?.teacher_id);
      const label = text(test?.title);
      if (!teacherId || !label) continue;
      kind = 'test';
      title = label;
      // The mode is part of the URL: resuming an exam must not drop the timer.
      href = mockPlayerPath(teacherId, testId, { mode });
    } else if (raw?.source === 'saved') {
      kind = 'saved';
      title = null;
      href = savedSessionPlayPath(attemptId);
    } else {
      // A `set` sitting with neither parent cannot exist (`attempts_parent_check`).
      continue;
    }

    // Practice never has a deadline, so `expired` can only ever be an exam.
    const deadline = text(raw?.deadline_at);
    const deadlineMs = deadline === null ? Number.NaN : Date.parse(deadline);
    const expired = mode === 'exam' && Number.isFinite(deadlineMs) && deadlineMs <= now;

    return {
      attemptId,
      kind,
      mode,
      title,
      href,
      questionNumber: answeredCount(raw?.attempt_answers) + 1,
      expired,
    };
  }

  return null;
}

export async function readOpenAttempt(
  session: AuthSession | null,
  options: OpenAttemptOptions = {},
): Promise<ReadResult<OpenAttempt | null>> {
  // Signed out is not a failure, and it reads nothing at all.
  if (!session) return readOk<OpenAttempt | null>(null);

  const now = options.now ?? Date.now();

  return readWithProbe(async (fetchImpl) => {
    const env = readSupabaseEnv(options.env ?? process.env);
    if (!env) throw new Error('Supabase is not configured');

    const query = [
      `select=${SELECT}`,
      'submitted_at=is.null',
      'order=started_at.desc',
      'limit=1',
    ].join('&');

    const res = await fetchImpl(`${env.url}/rest/v1/attempts?${query}`, {
      method: 'GET',
      headers: {
        apikey: env.anonKey,
        authorization: 'Bearer ' + session.accessToken,
        accept: 'application/json',
      },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error('open attempt read failed');
    return mapOpenAttemptRows((await res.json()) as unknown, now);
  }, options.fetchImpl);
}
