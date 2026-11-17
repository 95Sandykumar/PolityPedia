/**
 * A failed student read tells the team (issue 55-schema-guard-and-read-alerts).
 * The reporter is injected, so no env, no network and no key here.
 */
import { describe, expect, it, vi } from 'vitest';
import { readWithProbe } from '../read-result';

const swallow = async (fetchImpl: typeof fetch, url: string) => {
  const res = await fetchImpl(url);
  return res.ok ? ((await res.json()) as unknown[]) : [];
};

describe('readWithProbe reports failures', () => {
  it('a 400 reports the route (no query) and the code, once', async () => {
    const report = vi.fn(async () => 'written' as const);
    const result = await readWithProbe(
      (f) => swallow(f, 'https://db.test/rest/v1/papers?select=id&teacher_id=eq.44444444-4444-4444-8444-444444444444'),
      async () => new Response('{}', { status: 400 }),
      report,
    );
    expect(result.ok).toBe(false);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith({ route: '/rest/v1/papers', code: 400 });
  });

  it('a 500 reports with code 500', async () => {
    const report = vi.fn(async () => 'written' as const);
    await readWithProbe(
      (f) => swallow(f, 'https://db.test/rest/v1/batches'),
      async () => new Response('{}', { status: 500 }),
      report,
    );
    expect(report).toHaveBeenCalledWith({ route: '/rest/v1/batches', code: 500 });
  });

  it('an ok read reports nothing', async () => {
    const report = vi.fn(async () => 'written' as const);
    await readWithProbe(
      (f) => swallow(f, 'https://db.test/rest/v1/papers'),
      async () => new Response('[]', { status: 200 }),
      report,
    );
    expect(report).not.toHaveBeenCalled();
  });

  it('reports the FIRST failing request when several fail', async () => {
    const report = vi.fn(async () => 'written' as const);
    await readWithProbe(
      async (f) => {
        await f('https://db.test/rest/v1/papers');
        await f('https://db.test/rest/v1/batches');
        return [];
      },
      async () => new Response('{}', { status: 400 }),
      report,
    );
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith({ route: '/rest/v1/papers', code: 400 });
  });

  it('a reporter that throws never changes what the student sees', async () => {
    const result = await readWithProbe(
      (f) => swallow(f, 'https://db.test/rest/v1/papers'),
      async () => new Response('{}', { status: 400 }),
      async () => {
        throw new Error('alert store down');
      },
    );
    expect(result).toEqual({ ok: false });
  });

  it('a thrown request (no status) reports nothing', async () => {
    const report = vi.fn(async () => 'written' as const);
    const result = await readWithProbe(
      (f) => swallow(f, 'https://db.test/rest/v1/papers'),
      async () => {
        throw new Error('network');
      },
      report,
    );
    expect(result.ok).toBe(false);
    expect(report).not.toHaveBeenCalled();
  });

  it('returns without waiting for a slow alert (fire and forget)', async () => {
    let release: () => void = () => {};
    const slow = new Promise<'written'>((resolve) => {
      release = () => resolve('written');
    });
    const report = vi.fn(() => slow);

    const result = await readWithProbe(
      (f) => swallow(f, 'https://db.test/rest/v1/papers'),
      async () => new Response('{}', { status: 400 }),
      report,
    );

    expect(result).toEqual({ ok: false });
    expect(report).toHaveBeenCalledTimes(1);
    release();
  });

  it('a slow alert that later rejects does not become an unhandled rejection', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    await readWithProbe(
      (f) => swallow(f, 'https://db.test/rest/v1/papers'),
      async () => new Response('{}', { status: 400 }),
      () => new Promise((_, reject) => setTimeout(() => reject(new Error('late')), 5)),
    );
    await new Promise((r) => setTimeout(r, 30));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});

describe('student-controlled ids cannot forge an alert', () => {
  it('a 400 caused by a garbage teacher id in the URL files no alert, the student still sees the error state', async () => {
    const report = vi.fn(async () => 'written' as const);
    const result = await readWithProbe(
      (f) => swallow(f, 'https://db.test/rest/v1/papers?select=id&teacher_id=eq.not-a-uuid'),
      async () => new Response('{}', { status: 400 }),
      report,
    );
    expect(result.ok).toBe(false);
    expect(report).not.toHaveBeenCalled();
  });

  it('the same 400 with a real UUID still alerts (a missing column)', async () => {
    const report = vi.fn(async () => 'written' as const);
    await readWithProbe(
      (f) => swallow(f, 'https://db.test/rest/v1/papers?teacher_id=eq.44444444-4444-4444-8444-444444444444'),
      async () => new Response('{}', { status: 400 }),
      report,
    );
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('a 500 with a garbage id still alerts: the server failed, not the input', async () => {
    const report = vi.fn(async () => 'written' as const);
    await readWithProbe(
      (f) => swallow(f, 'https://db.test/rest/v1/papers?teacher_id=eq.not-a-uuid'),
      async () => new Response('{}', { status: 500 }),
      report,
    );
    expect(report).toHaveBeenCalledTimes(1);
  });
});
