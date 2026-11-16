/**
 * The browser half of "is my set open yet?" (issue 60-after-pay-screen).
 *
 * One GET, one boolean. The page holds no Supabase key and no token: the route
 * reads the student's access token out of the httpOnly session cookie and lets
 * RLS decide which `set_access` rows exist.
 *
 * GET AND NOTHING ELSE. The banner this feeds is shown right after a payment,
 * and the one thing it must never be able to do is start another one.
 *
 * `cache: 'no-store'`, because the whole point is that the answer changes
 * while the student is looking at it.
 *
 * A read that failed THROWS. The poll above counts it as a read that found
 * nothing, and never as a payment that failed: those are different sentences.
 */
import { MY_SET_ACCESS_PATH, type SetAccessReader } from './types';

/**
 * A read that has not answered in this long is a FAILED read. Without it a
 * stalled network (a phone on a train) leaves the banner on "Checking your
 * payment..." for ever with no button (review 2026-11-16, finding 1).
 */
export const SET_ACCESS_READ_TIMEOUT_MS = 10_000;

export function createBrowserSetAccessReader(
  fetchImpl?: typeof fetch,
  timeoutMs: number = SET_ACCESS_READ_TIMEOUT_MS,
): SetAccessReader {
  const doFetch: typeof fetch = (...args) => (fetchImpl ?? fetch)(...args);

  return {
    async isOpen(setId: string): Promise<boolean> {
      const abort = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          abort.abort();
          reject(new Error('Set access read timed out'));
        }, timeoutMs);
      });

      try {
        // The race, and not the abort alone, is what ends the wait: a fetch
        // that ignores its signal must still count as failed on time.
        return await Promise.race([
          (async () => {
            const res = await doFetch(
              `${MY_SET_ACCESS_PATH}?set_id=${encodeURIComponent(setId)}`,
              {
                method: 'GET',
                headers: { accept: 'application/json' },
                cache: 'no-store',
                signal: abort.signal,
              },
            );
            if (!res.ok) throw new Error('Set access read failed with status ' + res.status);
            const body = (await res.json()) as { open?: unknown };
            // Only a literal `true` opens a set. An unreadable reply fails
            // CLOSED: a locked set a student owns is a support ticket, an open
            // set they do not own is the product given away.
            return body?.open === true;
          })(),
          timedOut,
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
