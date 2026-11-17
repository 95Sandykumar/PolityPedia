/**
 * The browser's one taxonomy call: add my own topic, through our own route
 * (issue 49). The browser never holds a Supabase key.
 *
 * Failures are a short code, never a server message: `duplicate` for a topic
 * the teacher already has, anything else is a generic failure.
 */
import {
  TEACHER_TOPICS_PATH,
  type BrowserTaxonomyClient,
  type Topic,
  type TopicDraft,
} from './types';

export function createBrowserTaxonomyClient(fetchImpl?: typeof fetch): BrowserTaxonomyClient {
  const doFetch: typeof fetch = (...args) => (fetchImpl ?? fetch)(...args);

  return {
    async addTopic(draft: TopicDraft): Promise<Topic> {
      const res = await doFetch(TEACHER_TOPICS_PATH, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(draft),
      });
      if (res.status === 409) throw new Error('duplicate');
      if (!res.ok) throw new Error('Request failed with status ' + res.status);

      const body = (await res.json()) as { topic?: Topic };
      if (!body?.topic) throw new Error('Request failed with status ' + res.status);
      return body.topic;
    },
  };
}
