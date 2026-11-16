/**
 * The browser access reader (issue 60b, review 2026-11-16 finding 1).
 * A stalled read must FAIL on time, so the banner can never hang.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SET_ACCESS_READ_TIMEOUT_MS,
  createBrowserSetAccessReader,
} from '../browser-access-reader';

const SET = '22222222-2222-4222-8222-222222222222';

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createBrowserSetAccessReader', () => {
  it('opens only on a literal true', async () => {
    const yes = createBrowserSetAccessReader(async () => reply(200, { open: true }));
    const odd = createBrowserSetAccessReader(async () => reply(200, { open: 'true' }));
    await expect(yes.isOpen(SET)).resolves.toBe(true);
    await expect(odd.isOpen(SET)).resolves.toBe(false);
  });

  it('throws on a non-ok reply', async () => {
    const reader = createBrowserSetAccessReader(async () => reply(500, {}));
    await expect(reader.isOpen(SET)).rejects.toThrow('status 500');
  });

  it('fails a read that never answers, and aborts the fetch', async () => {
    let signal: AbortSignal | undefined;
    const reader = createBrowserSetAccessReader((async (_url: unknown, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    }) as typeof fetch);

    const read = reader.isOpen(SET);
    const settled = expect(read).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(SET_ACCESS_READ_TIMEOUT_MS);
    await settled;
    expect(signal?.aborted).toBe(true);
  });

  it('leaves no timer behind after a quick answer', async () => {
    const reader = createBrowserSetAccessReader(async () => reply(200, { open: false }));
    await reader.isOpen(SET);
    expect(vi.getTimerCount()).toBe(0);
  });
});
