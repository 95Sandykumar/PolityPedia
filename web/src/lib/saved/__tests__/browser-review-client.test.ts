import { describe, expect, it, vi } from 'vitest';
import { createBrowserReviewClient } from '../browser-review-client';

const Q1 = '22222222-2222-4222-8222-222222222221';

describe('createBrowserReviewClient', () => {
  it('posts the question id and the verdict to our own route, nothing else', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    await createBrowserReviewClient(fetchImpl as unknown as typeof fetch).recordAnswer(Q1, true);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/saved/review');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ questionId: Q1, correct: true });
  });

  it('throws the status only on a refusal', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"error":"review failed"}', { status: 502 }));
    await expect(
      createBrowserReviewClient(fetchImpl as unknown as typeof fetch).recordAnswer(Q1, true),
    ).rejects.toThrow('Request failed with status 502');
  });
});
