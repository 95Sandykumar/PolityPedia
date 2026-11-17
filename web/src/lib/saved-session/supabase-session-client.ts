/**
 * The server-side SavedSessionClient over Supabase REST (issue 73).
 *
 * Every call carries the SIGNED-IN STUDENT'S own access token, so the policies
 * in Postgres are the gate. `start_saved_session()` picks the questions; this
 * file never sends a question id.
 */
import { readSupabaseEnv, type SupabaseEnv } from '@/lib/auth/env';
import { readAnswerRow } from '@/lib/attempts/supabase-attempts-client';
import type { AttemptAnswer } from '@/lib/attempts/types';
import { isSavedTag } from '@/lib/saved/types';
import {
  UUID_RE,
  type SavedSessionClient,
  type SavedSessionRead,
} from './types';

const START = '/rest/v1/rpc/start_saved_session';
const ATTEMPTS = '/rest/v1/attempts';
const ANSWERS = '/rest/v1/attempt_answers';

/** More than the 50 a sitting is capped at, so a cap change never truncates. */
const MAX_ANSWERS = 200;

export interface SupabaseSavedSessionClientOptions {
  accessToken: string;
  userId: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

export function createSupabaseSavedSessionClient(
  options: SupabaseSavedSessionClientOptions,
): SavedSessionClient {
  const env = () => readSupabaseEnv(options.env ?? process.env);
  const doFetch: typeof fetch = (...args) => (options.fetchImpl ?? fetch)(...args);

  function required(): SupabaseEnv {
    const found = env();
    if (!found) throw new Error('Supabase is not configured');
    return found;
  }

  function headers(): Record<string, string> {
    return {
      apikey: required().anonKey,
      authorization: 'Bearer ' + options.accessToken,
      'content-type': 'application/json',
      accept: 'application/json',
    };
  }

  /**
   * A non-ok reply THROWS (ticket 86, from the 1116 review). It used to answer
   * `[]`, so a 401 or a 500 made `read()` answer null and the practise page
   * said "not available" (the EMPTY state) to a student whose sitting was
   * there. PostgREST answers 200 with `[]` when there is genuinely no row, so
   * an empty list never needs a status to say it. `readSavedSessionPage` turns
   * the throw into `state: 'failed'`, which is the one with Retry on it.
   *
   * NOT configured is still an empty list: that is a build with no environment
   * variables, which `isConfigured()` reports on its own.
   */
  async function rows(table: string, query: string): Promise<unknown[]> {
    const found = env();
    if (!found) return [];
    const res = await doFetch(`${found.url}${table}?${query}`, {
      method: 'GET',
      headers: headers(),
      cache: 'no-store',
    });
    // A fixed message plus the status, never the body: a Postgres message
    // quotes policy and constraint names.
    if (!res.ok) throw new Error('Supabase saved session read failed with status ' + res.status);
    const body = (await res.json()) as unknown;
    return Array.isArray(body) ? body : [];
  }

  return {
    isConfigured() {
      return env() !== null;
    },

    async start(tag) {
      if (!isSavedTag(tag)) throw new Error('tag must be wrong or marked');
      const { url } = required();
      const res = await doFetch(`${url}${START}`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ for_tag: tag }),
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('Supabase saved session start failed with status ' + res.status);

      // A uuid function returns a bare JSON string, or null for "nothing".
      const body = (await res.json()) as unknown;
      return typeof body === 'string' && UUID_RE.test(body) ? body : null;
    },

    async read(attemptId) {
      if (!UUID_RE.test(attemptId) || !UUID_RE.test(options.userId)) return null;

      // `source=eq.saved` and the user filter are belt and braces: RLS already
      // limits `attempts` to the caller's own rows.
      const found = await rows(
        ATTEMPTS,
        'select=id,user_id,submitted_at' +
          `&id=eq.${encodeURIComponent(attemptId)}` +
          '&source=eq.saved' +
          `&user_id=eq.${encodeURIComponent(options.userId)}&limit=1`,
      );
      const attempt = found[0] as Record<string, unknown> | undefined;
      if (!attempt || attempt.id !== attemptId) return null;

      const raw = await rows(
        ANSWERS,
        'select=question_id,chosen_idx,is_correct,marked' +
          `&attempt_id=eq.${encodeURIComponent(attemptId)}&limit=${MAX_ANSWERS}`,
      );
      const answers: [string, AttemptAnswer][] = [];
      for (const one of raw) {
        const read = readAnswerRow(one as Parameters<typeof readAnswerRow>[0]);
        if (read) answers.push(read);
      }

      const read: SavedSessionRead = {
        attemptId,
        submittedAt: typeof attempt.submitted_at === 'string' ? attempt.submitted_at : null,
        answers,
      };
      return read;
    },
  };
}
