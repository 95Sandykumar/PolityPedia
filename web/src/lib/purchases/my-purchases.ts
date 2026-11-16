/**
 * The student's own receipt list (issue 62-prepay-card-and-my-purchases).
 *
 * Server only. Every request carries the student's own access token out of the
 * httpOnly session cookie, so RLS decides the rows (`purchases_select_own`,
 * 0026) and the browser never holds a key. Supabase and env are read lazily
 * inside the function, so the build works with no environment variables
 * (web/CLAUDE.md).
 *
 * OWN ROWS TWICE OVER. RLS already limits a student to their own purchases,
 * but `purchases_admin_all` lets an ADMIN read every row, so an admin opening
 * this page with a bare `select` would see everybody's receipts. Both reads
 * therefore also filter `user_id=eq.<me>`, with the id taken from the session
 * cookie and never from a request.
 *
 * WHAT IT LISTS. `paid` and `refunded` only. A `created` row is a checkout the
 * student opened and did not finish: not a purchase, and not a receipt.
 *
 * WHAT IT NEVER CLAIMS. The status is the one our database holds, after the
 * Razorpay webhook has moved it. "Access until" is read off the student's own
 * `set_access` row and is shown for a `paid` purchase only: a refunded set
 * says nothing about access here.
 *
 * A FAILED READ IS NOT AN EMPTY ONE (issue 54a). Any non-ok status, or a
 * thrown request, is `{ ok: false }`, so "You have not bought a mock set yet"
 * is never shown to a student whose receipts simply did not load.
 */
import { readSupabaseEnv } from '@/lib/auth/env';
import type { AuthSession } from '@/lib/auth/types';
import { readFailed, readOk, type ReadResult } from '@/lib/read-result';
import { isUuid } from '@/lib/set-access/types';

/** Newest first, and bounded: a receipt list is not a ledger. */
const MAX_PURCHASES = 50;

/** The two states a receipt can be in. `created` is not a receipt. */
export type ReceiptStatus = 'paid' | 'refunded';

export interface PurchaseRow {
  id: string;
  /** Null when the set has since left the list (archived, or its teacher is not approved). */
  setTitle: string | null;
  amountInr: number;
  status: ReceiptStatus;
  /** When the order was made, as the database wrote it. */
  createdAt: string;
  /**
   * The student's own access end for a PAID purchase: an ISO string, or
   * `infinity` for a set that never closes. Null when there is no row, and
   * always null for a refunded purchase.
   */
  accessUntil: string | null;
}

export interface MyPurchasesOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

interface PurchaseDbRow {
  id?: unknown;
  set_id?: unknown;
  amount_inr?: unknown;
  status?: unknown;
  created_at?: unknown;
}
interface SetDbRow {
  id?: unknown;
  title?: unknown;
}
interface AccessDbRow {
  set_id?: unknown;
  valid_until?: unknown;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Postgres `infinity` is later than every date; anything unreadable is earliest. */
function when(value: string): number {
  if (value === 'infinity') return Number.POSITIVE_INFINITY;
  const at = Date.parse(value);
  return Number.isNaN(at) ? Number.NEGATIVE_INFINITY : at;
}

export async function readMyPurchases(
  session: AuthSession | null,
  options: MyPurchasesOptions = {},
): Promise<ReadResult<PurchaseRow[]>> {
  const env = readSupabaseEnv(options.env ?? process.env);
  // Signed out, or no Supabase: there is nothing of this student's to read.
  // The page words "sign in" or "not set up" itself.
  if (!session || !env || !isUuid(session.userId)) return readOk<PurchaseRow[]>([]);

  const doFetch: typeof fetch = (...args) => (options.fetchImpl ?? fetch)(...args);
  const headers = {
    apikey: env.anonKey,
    authorization: 'Bearer ' + session.accessToken,
    'content-type': 'application/json',
  };

  /** A read that THROWS on any non-ok status, so a failure is never an empty list. */
  async function rows<T>(path: string): Promise<T[]> {
    const res = await doFetch(`${env!.url}${path}`, { headers });
    if (!res.ok) throw new Error('read failed');
    const body: unknown = await res.json();
    return Array.isArray(body) ? (body as T[]) : [];
  }

  const me = encodeURIComponent(session.userId);

  try {
    const raw = await rows<PurchaseDbRow>(
      `/rest/v1/purchases?select=id,set_id,amount_inr,status,created_at` +
        `&user_id=eq.${me}&status=in.(paid,refunded)&order=created_at.desc&limit=${MAX_PURCHASES}`,
    );

    const bought = raw.flatMap((row) => {
      const id = text(row.id);
      const setId = text(row.set_id);
      const createdAt = text(row.created_at);
      const amount = typeof row.amount_inr === 'number' ? row.amount_inr : null;
      const status: ReceiptStatus | null =
        row.status === 'paid' || row.status === 'refunded' ? row.status : null;
      // A row with a shape we do not know is DROPPED, not guessed at: a made-up
      // receipt is worse than a missing one.
      return id && setId && isUuid(setId) && createdAt && amount !== null && status
        ? [{ id, setId, createdAt, amount, status }]
        : [];
    });
    if (bought.length === 0) return readOk<PurchaseRow[]>([]);

    const setIds = [...new Set(bought.map((one) => one.setId))];
    const list = `in.(${setIds.join(',')})`;
    const [sets, access] = await Promise.all([
      rows<SetDbRow>(`/rest/v1/mock_sets?select=id,title&id=${list}`),
      rows<AccessDbRow>(
        `/rest/v1/set_access?select=set_id,valid_until&user_id=eq.${me}&source=eq.purchase&set_id=${list}`,
      ),
    ]);

    const titles = new Map<string, string>();
    for (const row of sets) {
      const id = text(row.id);
      const title = text(row.title);
      if (id && title) titles.set(id, title);
    }

    const latest = new Map<string, string>();
    for (const row of access) {
      const setId = text(row.set_id);
      const until = text(row.valid_until);
      if (!setId || !until) continue;
      const seen = latest.get(setId);
      if (seen === undefined || when(until) > when(seen)) latest.set(setId, until);
    }

    return readOk(
      bought
        .sort((a, b) => when(b.createdAt) - when(a.createdAt))
        .map((one) => ({
          id: one.id,
          setTitle: titles.get(one.setId) ?? null,
          amountInr: one.amount,
          status: one.status,
          createdAt: one.createdAt,
          accessUntil: one.status === 'paid' ? (latest.get(one.setId) ?? null) : null,
        })),
    );
  } catch {
    // The reason is deliberately dropped: it is a server-side detail and the
    // screen names no table, column or key.
    return readFailed<PurchaseRow[]>();
  }
}
