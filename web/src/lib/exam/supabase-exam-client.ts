/**
 * Server-side `ExamClient` over the Supabase REST API (issue 18-exam-mode).
 *
 * Plain `fetch`, so there is no SDK to ship to the browser and `fetch` can be
 * injected in tests. The env is read lazily inside every call, so importing
 * this file can never break a build with no environment variables
 * (web/CLAUDE.md).
 *
 * Authorisation: every call carries the SIGNED-IN STUDENT'S own access token.
 * There is no service-role key here, so RLS decides everything: the
 * `attempts_*` policies from 0013, `attempts_mock_needs_access` from 0017, and
 * `attempt_answers_insert_open` / `_update_open` from 0018.
 *
 * TWO THINGS THIS FILE DOES THAT THE PRACTICE CLIENT DOES NOT:
 *
 *  1. IT STARTS A CLOCK. The DEADLINE ITSELF IS NOT SENT (issue
 *     31-attempt-score-guard): `attempts_server_owns_score` in
 *     `0031_attempt_score_guard.sql` sets it to `now + mock_tests.duration_min`
 *     and refuses to let anybody move it, so a student cannot ask for a sitting
 *     that ends in the year 2100. This client reads the stored value back out
 *     of the insert and hands it to the browser, which only ever subtracts.
 *  2. IT NEVER SENDS A VERDICT. `is_correct` goes out as an explicit null,
 *     because the phone was never given `correct_idx` (F-E5). The marking
 *     happens in `score_attempt()`, which is the only write to
 *     `attempts.score` for a timed sitting.
 *
 * Security: tokens are secrets. No console call lives in this file, and the
 * errors it throws carry a fixed message plus the HTTP status, never a
 * response body (a Postgres message quotes policy and constraint names).
 */
import { readSupabaseEnv, type SupabaseEnv } from '@/lib/auth/env';
import { readAttemptRow } from '@/lib/attempts/supabase-attempts-client';
import type { ExamAnswer, ExamClient } from './types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ATTEMPTS = '/rest/v1/attempts';
const ANSWERS = '/rest/v1/attempt_answers';
const SCORE = '/rest/v1/rpc/score_attempt';

/** Never `select=*`, so a column added later cannot leak by accident. */
const ATTEMPT_COLUMNS =
  'id,user_id,paper_id,test_id,mode,topic_id,deadline_at,submitted_at,score';

export interface SupabaseExamClientOptions {
  /** The caller's Supabase access token, from the session cookie. */
  accessToken: string;
  /** The caller's own user id, from the session cookie. Never from a body. */
  userId: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** Injected so a test can pin the clock the deadline is built from. */
  now?: () => number;
}

export function createSupabaseExamClient(
  options: SupabaseExamClientOptions,
): ExamClient {
  const env = () => readSupabaseEnv(options.env ?? process.env);
  const doFetch: typeof fetch = (...args) => (options.fetchImpl ?? fetch)(...args);
  const now = () => (options.now ?? Date.now)();

  function required(): SupabaseEnv {
    const found = env();
    if (!found) throw new Error('Supabase is not configured');
    return found;
  }

  function headers(extra: Record<string, string> = {}): Record<string, string> {
    const { anonKey } = required();
    return {
      apikey: anonKey,
      authorization: 'Bearer ' + options.accessToken,
      'content-type': 'application/json',
      ...extra,
    };
  }

  /**
   * A non-ok reply THROWS (ticket 86, from the 1116 review). It used to answer
   * `[]`, which the callers could not tell from "nothing open", so an expired
   * token showed a student with an open timed sitting the Start button: a tap
   * `attempts_one_open_per_test_idx` would then refuse. PostgREST answers 200
   * with `[]` when there is genuinely no row, so an empty list never needs a
   * status to say it. `readExamIntro` turns the throw into `state: 'error'`.
   *
   * NOT configured is still an empty list: that is a build with no environment
   * variables, which `isConfigured()` reports on its own.
   */
  async function rows<T>(table: string, query: string): Promise<T[]> {
    const found = env();
    if (!found) return [];

    const res = await doFetch(`${found.url}${table}?${query}`, {
      method: 'GET',
      headers: headers({ accept: 'application/json' }),
      cache: 'no-store',
    });
    // A fixed message plus the status, never the body: a Postgres message
    // quotes policy and constraint names.
    if (!res.ok) throw new Error('Supabase exam read failed with status ' + res.status);

    const body = (await res.json()) as unknown;
    return Array.isArray(body) ? (body as T[]) : [];
  }

  /** The open timed sitting of this test and topic, or null. READ ONLY. */
  async function findOpen(testId: string, topicId: string | null) {
    const open = await rows<Record<string, unknown>>(
      ATTEMPTS,
      `select=${ATTEMPT_COLUMNS}` +
        `&test_id=eq.${encodeURIComponent(testId)}` +
        '&mode=eq.exam' +
        (topicId === null
          ? '&topic_id=is.null'
          : `&topic_id=eq.${encodeURIComponent(topicId)}`) +
        '&submitted_at=is.null&order=started_at.desc&limit=1',
    );
    return readAttemptRow(open[0]);
  }

  /**
   * The open sitting, else the most recently SUBMITTED one. READ ONLY: this is
   * what the load route reads, so a load after submit finds the closed sitting
   * (and the key review can open) instead of inserting a fresh one.
   */
  async function findLatest(testId: string, topicId: string | null) {
    const open = await findOpen(testId, topicId);
    if (open) return open;
    const closed = await rows<Record<string, unknown>>(
      ATTEMPTS,
      `select=${ATTEMPT_COLUMNS}` +
        `&test_id=eq.${encodeURIComponent(testId)}` +
        '&mode=eq.exam' +
        (topicId === null
          ? '&topic_id=is.null'
          : `&topic_id=eq.${encodeURIComponent(topicId)}`) +
        '&submitted_at=not.is.null&order=submitted_at.desc&limit=1',
    );
    return readAttemptRow(closed[0]);
  }

  return {
    isConfigured() {
      return env() !== null;
    },

    async findLatestExam({ testId, topicId }) {
      if (!UUID_RE.test(testId)) throw new Error('test id must be a uuid');
      if (topicId !== null && !UUID_RE.test(topicId)) {
        throw new Error('topic id must be a uuid');
      }
      return findLatest(testId, topicId);
    },

    // Ticket 59: the page view asks THIS, never `openOrStartExam`, so opening a
    // test URL writes no row and starts no clock. Same shape checks as the
    // start, because the ids go into a REST URL.
    async findOpenExam({ testId, topicId }) {
      if (!UUID_RE.test(testId)) throw new Error('test id must be a uuid');
      if (topicId !== null && !UUID_RE.test(topicId)) {
        throw new Error('topic id must be a uuid');
      }
      return findOpen(testId, topicId);
    },

    // `durationMin` is still part of the input, because the load route tells
    // the player what the test is worth; the DEADLINE is read back from the
    // row Postgres wrote, never sent up.
    async openOrStartExam({ testId, topicId }) {
      const { url } = required();
      if (!UUID_RE.test(options.userId)) throw new Error('user id must be a uuid');
      if (!UUID_RE.test(testId)) throw new Error('test id must be a uuid');
      if (topicId !== null && !UUID_RE.test(topicId)) {
        throw new Error('topic id must be a uuid');
      }

      // RESUME FIRST, and this matters more here than in practice mode: a new
      // row would mean a new `deadline_at`, so a student who closed the tab
      // would be handed another full hour, and a student who refreshed at
      // 02:00 left would be handed back 90 minutes. The clock has to be the
      // one the sitting started with.
      const resumed = await findOpen(testId, topicId);
      if (resumed) return resumed;

      const res = await doFetch(`${url}${ATTEMPTS}?select=${ATTEMPT_COLUMNS}`, {
        method: 'POST',
        headers: headers({ accept: 'application/json', prefer: 'return=representation' }),
        body: JSON.stringify({
          // The owner comes from the session, never from an argument of the
          // page. `attempts_insert_own` checks it again inside Postgres, and
          // `attempts_mock_needs_access` (0017) checks the paywall there too.
          user_id: options.userId,
          // The parent that is NOT set is sent as an explicit null, so the
          // XOR in `attempts_one_parent_check` holds whatever the defaults do.
          paper_id: null,
          test_id: testId,
          mode: 'exam',
          topic_id: topicId,
          // NO `deadline_at`. The clock is the server's: Postgres works it out
          // from `mock_tests.duration_min` and sends it back in the
          // representation below, so there is one value and the phone never
          // gets a vote on it.
        }),
        cache: 'no-store',
      });
      if (!res.ok) {
        // TWO TABS RACING Start (ticket 59): the other one inserted first and
        // `attempts_one_open_per_test_idx` refused this insert. The sitting
        // exists, so resume IT instead of reporting a failure the screen would
        // read as "locked". Any other refusal (a locked or archived test) finds
        // nothing open and keeps throwing.
        const winner = await findOpen(testId, topicId).catch(() => null);
        if (winner) return winner;
        throw new Error('Supabase exam start failed with status ' + res.status);
      }

      const body = (await res.json()) as unknown;
      const first = Array.isArray(body) ? body[0] : body;
      const started = readAttemptRow(first as Record<string, unknown>);
      if (!started) throw new Error('Supabase exam start returned no row');
      return started;
    },

    async saveExamAnswer(answer: ExamAnswer) {
      const { url } = required();
      if (!UUID_RE.test(answer.attemptId)) throw new Error('attempt id must be a uuid');
      if (!UUID_RE.test(answer.questionId)) throw new Error('question id must be a uuid');

      // A1: the upsert. `merge-duplicates` turns the key clash into an update,
      // so sending the same answer twice rewrites one row instead of failing.
      const res = await doFetch(`${url}${ANSWERS}?on_conflict=attempt_id,question_id`, {
        method: 'POST',
        headers: headers({
          accept: 'application/json',
          prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify({
          attempt_id: answer.attemptId,
          question_id: answer.questionId,
          chosen_idx: answer.chosenIdx,
          // AN EXPLICIT NULL, not an omitted field: "answered, nobody has
          // marked it yet" is the state exam mode runs in, and sending it out
          // loud is what stops a stale verdict surviving a changed answer.
          is_correct: null,
          marked: answer.marked,
          answered_at: new Date(now()).toISOString(),
        }),
        cache: 'no-store',
      });

      // Includes the normal case of an answer that arrived after the deadline.
      // The caller turns this into one short word; the clock on screen has
      // already told the student why.
      if (!res.ok) throw new Error('Supabase exam answer failed with status ' + res.status);
    },

    async scoreAttempt(attemptId: string) {
      const { url } = required();
      if (!UUID_RE.test(attemptId)) throw new Error('attempt id must be a uuid');

      const res = await doFetch(`${url}${SCORE}`, {
        method: 'POST',
        headers: headers({ accept: 'application/json' }),
        body: JSON.stringify({ attempt_id: attemptId }),
        cache: 'no-store',
      });

      if (!res.ok) {
        // Never swallowed into a zero: a student must not be shown a score of
        // 0 for a paper the server never managed to mark.
        throw new Error('Supabase exam submit failed with status ' + res.status);
      }

      // The function returns a plain integer, which PostgREST sends as a bare
      // JSON number. A numeric string is accepted too, the way bigints arrive.
      const body = (await res.json()) as unknown;
      if (typeof body === 'number' && Number.isInteger(body)) return body;
      if (typeof body === 'string' && /^-?\d+$/.test(body)) return Number(body);
      return null;
    },
  };
}
