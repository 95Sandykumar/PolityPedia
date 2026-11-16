/**
 * The Saved tab's way to start a sitting (issue 73). Posts to our own route;
 * the cookie is httpOnly and same-origin, so nothing is attached here.
 */
import {
  SAVED_SESSION_PATH,
  type BrowserSavedSessionClient,
} from './types';
import type { SavedTag } from '@/lib/saved/types';

export function createBrowserSavedSessionClient(
  fetchImpl?: typeof fetch,
): BrowserSavedSessionClient {
  const doFetch: typeof fetch = (...args) => (fetchImpl ?? fetch)(...args);

  return {
    async start(tag: SavedTag) {
      const res = await doFetch(SAVED_SESSION_PATH, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tag }),
      });
      // 409 is an answer, not a failure: nothing to practise.
      if (res.status === 409) return null;
      if (!res.ok) throw new Error('Request failed with status ' + res.status);

      const body = (await res.json()) as { href?: unknown };
      if (typeof body.href !== 'string' || !body.href.startsWith('/saved/practise/')) {
        throw new Error('Start returned no page');
      }
      return body.href;
    },
  };
}
