/**
 * The one write the read-failure alert needs (issue 55).
 *
 * A dedicated, tiny, SERVER-ONLY writer. It can do exactly one thing: insert
 * one `reconcile_alerts` row of kind `bad_event` whose subject starts
 * `read_failed:`. It is NOT the ledger store: `src/lib/ledger/` is LAPTOP ONLY
 * (D1/D2) and must never be imported under `src/app`.
 *
 * (The repo has no `server-only` package. Like `src/lib/ai/service-env.ts`,
 * this stays safe by construction: `SUPABASE_SERVICE_ROLE_KEY` has no
 * `NEXT_PUBLIC_` prefix so Next cannot inline it into a browser bundle, it is
 * read lazily inside a function, and nothing under a client component imports
 * this file.)
 *
 *  * The key is never logged, never put in a body and never in an error.
 *  * The body is `{ kind, subject }` and nothing else: no token, no email.
 *  * `on_conflict=kind,subject` + `ignore-duplicates` makes a repeat a no-op in
 *    the database, which is the cross-instance half of the throttle.
 *  * 2 second timeout, so a hung write cannot hold anything open.
 *  * A missing key is a quiet "off" with ONE console.warn that names the
 *    variable and nothing secret.
 */
import { READ_ALERT_KIND, READ_ALERT_PREFIX } from './read-alert-subject';

const TABLE = '/rest/v1/reconcile_alerts?on_conflict=kind,subject';
const TIMEOUT_MS = 2000;

export interface ReadAlertInput {
  kind: typeof READ_ALERT_KIND;
  subject: string;
}

export interface ReadAlertStore {
  /** TRUE = new row, FALSE = this exact (kind, subject) was already there. */
  recordAlert(input: ReadAlertInput): Promise<boolean>;
}

let warned = false;

/** The writer, or null (with one warning per process) when no service key is set. */
export function readAlertWriter(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): ReadAlertStore | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, '');
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) {
    if (!warned) {
      warned = true;
      console.warn(
        'Read-failure alerts are off: NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set.',
      );
    }
    return null;
  }

  return {
    async recordAlert({ kind, subject }) {
      // Belt and braces: this writer only ever files read failures.
      if (kind !== READ_ALERT_KIND || !subject.startsWith(READ_ALERT_PREFIX)) {
        throw new Error('this writer only files read-failure alerts');
      }
      const res = await fetchImpl(url + TABLE, {
        method: 'POST',
        headers: {
          apikey: key,
          authorization: 'Bearer ' + key,
          'content-type': 'application/json',
          prefer: 'resolution=ignore-duplicates,return=representation',
        },
        body: JSON.stringify({ kind, subject }),
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      // Status only. A PostgREST body can quote constraint names.
      if (!res.ok) throw new Error('alert write failed with status ' + res.status);
      const rows = (await res.json()) as unknown;
      return Array.isArray(rows) && rows.length > 0;
    },
  };
}
