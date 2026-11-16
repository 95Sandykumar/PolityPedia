/**
 * Tell the team when a student read fails (issue 55-schema-guard-and-read-alerts).
 *
 * Ticket 54 shows the student an error. This file makes Boss hear about it: a
 * failed read (400, or any 5xx) writes ONE line on /admin/alerts.
 *
 * REUSES `reconcile_alerts`, no migration. Its `kind` list is a CHECK, so the
 * line is filed as `bad_event` and told apart by its subject, which starts with
 * `read_failed:`. The alerts page reads that prefix to give it its own title.
 * (A dedicated `read_failed` kind is cleaner but needs a migration, which this
 * ticket did not ask for. Swap `READ_ALERT_KIND` and extend the CHECK then.)
 *
 * THROTTLE, at most one alert per route per 10 minutes (B1, no storm):
 *   1. In memory, per route, sliding window. Claimed BEFORE the write, so two
 *      failures in flight together write once. It stays claimed when the write
 *      fails: during a Supabase outage every read fails, and retrying each one
 *      would be the alert storm this is here to prevent.
 *   2. In the database, `(kind, subject)` is UNIQUE and the subject carries the
 *      10-minute bucket, so two server instances cannot both file the same
 *      bucket. Across instances the limit is "one per route, code and bucket".
 *
 * NO PERSONAL DATA: the route is at most three path segments of the failing
 * request with the query string dropped, and the code is a number.
 *
 * Nothing here reads env, fetch or Supabase at import time (web/CLAUDE.md).
 * No Telegram, no email: the alert row is the whole delivery (scope guard).
 */
import {
  createSupabaseReconcileStore,
  readReconcileServiceEnv,
} from '@/lib/ledger/supabase-reconcile-store';
import type { ReconcileAlertInput } from '@/lib/ledger/types';

export const READ_ALERT_WINDOW_MS = 10 * 60 * 1000;
/** Every read-failure subject starts with this. The alerts page keys on it. */
export const READ_ALERT_PREFIX = 'read_failed:';
export const READ_ALERT_KIND = 'bad_event' as const;

/** The slice of the reconcile store this file writes through. */
export interface ReadAlertStore {
  recordAlert(input: ReconcileAlertInput): Promise<boolean>;
}

export interface ReadFailure {
  /** From `readFailureRoute`. Already safe to store. */
  route: string;
  /** The HTTP status. */
  code: number;
}

export type ReadAlertOutcome = 'written' | 'known' | 'throttled' | 'skipped' | 'failed';

/** 400 is a bad query (a missing column), 5xx is the database being down. */
export function isAlertableStatus(code: number): boolean {
  return code === 400 || code >= 500;
}

/** At most three path segments of a URL, no query string. `unknown` if unparseable. */
export function readFailureRoute(url: string): string {
  try {
    const segments = new URL(url).pathname.split('/').filter(Boolean).slice(0, 3);
    return segments.length > 0 ? '/' + segments.join('/') : 'unknown';
  } catch {
    return 'unknown';
  }
}

function subjectFor(failure: ReadFailure, now: number): string {
  const bucket = Math.floor(now / READ_ALERT_WINDOW_MS);
  // The table above caps subjects at 160; a route is at most three short segments.
  return `${READ_ALERT_PREFIX}${failure.route}:${failure.code}:${bucket}`.slice(0, 160);
}

export interface ReadAlertOptions {
  /** `null` = not configured: every report is a quiet skip. */
  store: ReadAlertStore | null;
  now?: () => number;
}

export function createReadAlertReporter(
  options: ReadAlertOptions,
): (failure: ReadFailure) => Promise<ReadAlertOutcome> {
  const now = options.now ?? Date.now;
  const lastClaimed = new Map<string, number>();

  return async (failure) => {
    if (!isAlertableStatus(failure.code)) return 'skipped';
    if (!options.store) return 'skipped';

    const at = now();
    const last = lastClaimed.get(failure.route);
    if (last !== undefined && at - last < READ_ALERT_WINDOW_MS) return 'throttled';
    lastClaimed.set(failure.route, at);

    try {
      const isNew = await options.store.recordAlert({
        kind: READ_ALERT_KIND,
        subject: subjectFor(failure, at),
        orderId: null,
        expectedPaise: null,
        actualPaise: null,
      });
      return isNew ? 'written' : 'known';
    } catch {
      // The reason is a server detail, and the read already failed once.
      return 'failed';
    }
  };
}

let shared: ((failure: ReadFailure) => Promise<ReadAlertOutcome>) | null = null;

/**
 * The reporter the app uses. The store is built per call, so env is read at
 * call time and a build with no env still works. With no service key set it
 * does nothing (tests, local dev without keys).
 */
export function reportReadFailure(failure: ReadFailure): Promise<ReadAlertOutcome> {
  if (!shared) {
    let store: ReadAlertStore | null = null;
    shared = createReadAlertReporter({
      get store() {
        if (!readReconcileServiceEnv()) return null;
        // A hung alert write must not hold the student's error page open.
        return (store ??= createSupabaseReconcileStore({
          fetchImpl: (input, init) =>
            fetch(input, { ...init, signal: AbortSignal.timeout(2000) }),
        }));
      },
    });
  }
  return shared(failure);
}
