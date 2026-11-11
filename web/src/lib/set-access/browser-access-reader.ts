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

export function createBrowserSetAccessReader(fetchImpl?: typeof fetch): SetAccessReader {
  const doFetch: typeof fetch = (...args) => (fetchImpl ?? fetch)(...args);

  return {
    async isOpen(setId: string): Promise<boolean> {
      const res = await doFetch(
        `${MY_SET_ACCESS_PATH}?set_id=${encodeURIComponent(setId)}`,
        { method: 'GET', headers: { accept: 'application/json' }, cache: 'no-store' },
      );
      if (!res.ok) throw new Error('Set access read failed with status ' + res.status);

      const body = (await res.json()) as { open?: unknown };
      // Only a literal `true` opens a set. An unreadable reply fails CLOSED:
      // a locked set a student owns is a support ticket, an open set they do
      // not own is the product given away.
      return body?.open === true;
    },
  };
}
