/**
 * Browser-side review client (issue 74-spaced-repetition).
 *
 * The saved practise player posts a right answer to our own route, which reads
 * the access token out of the httpOnly session cookie. No key here. It THROWS
 * on failure with the HTTP status only, so a caller that cares can tell; the
 * player does not care and swallows it (a failed schedule must not stop a
 * sitting).
 */
import { REVIEW_PATH, type BrowserReviewClient } from './types';

export function createBrowserReviewClient(fetchImpl?: typeof fetch): BrowserReviewClient {
  const doFetch: typeof fetch = (...args) => (fetchImpl ?? fetch)(...args);

  return {
    async recordAnswer(questionId: string, correct: boolean) {
      const res = await doFetch(REVIEW_PATH, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ questionId, correct }),
      });
      if (!res.ok) throw new Error('Request failed with status ' + res.status);
    },
  };
}
