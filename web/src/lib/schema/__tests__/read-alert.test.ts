import { describe, expect, it, vi } from 'vitest';
import {
  READ_ALERT_PREFIX,
  READ_ALERT_WINDOW_MS,
  createReadAlertReporter,
  hasMalformedIdFilter,
  isAlertableStatus,
  readFailureRoute,
} from '../read-alert';

function fakeStore(answer = true) {
  const calls: { kind: string; subject: string }[] = [];
  return {
    calls,
    recordAlert: vi.fn(async (input: { kind: string; subject: string }) => {
      calls.push(input);
      return answer;
    }),
  };
}

describe('which failures alert', () => {
  it('400 and every 5xx alert; auth, not-found and ok do not', () => {
    expect(isAlertableStatus(400)).toBe(true);
    expect(isAlertableStatus(500)).toBe(true);
    expect(isAlertableStatus(503)).toBe(true);
    for (const code of [200, 401, 403, 404, 409]) expect(isAlertableStatus(code)).toBe(false);
  });
});

describe('readFailureRoute (no personal data)', () => {
  it('keeps the path to the table and drops the query string', () => {
    expect(
      readFailureRoute('https://x.supabase.co/rest/v1/papers?select=id&teacher_id=eq.abc-123'),
    ).toBe('/rest/v1/papers');
  });

  it('keeps only three path segments, so an id deeper in the path never leaks', () => {
    expect(readFailureRoute('https://x.supabase.co/storage/v1/object/student-uuid/file.pdf')).toBe(
      '/storage/v1/object',
    );
  });

  it('gives "unknown" for something that is not a URL', () => {
    expect(readFailureRoute('not a url')).toBe('unknown');
  });
});

describe('the throttled alert writer', () => {
  it('writes one admin alert naming the route and the code', async () => {
    const store = fakeStore();
    const report = createReadAlertReporter({ store, now: () => 1_000_000 });
    expect(await report({ route: '/rest/v1/papers', code: 400 })).toBe('written');
    expect(store.calls).toHaveLength(1);
    expect(store.calls[0].kind).toBe('bad_event');
    expect(store.calls[0].subject.startsWith(READ_ALERT_PREFIX)).toBe(true);
    expect(store.calls[0].subject).toContain('/rest/v1/papers');
    expect(store.calls[0].subject).toContain('400');
  });

  it('two failures inside 10 minutes make ONE alert', async () => {
    const store = fakeStore();
    let t = 5_000_000;
    const report = createReadAlertReporter({ store, now: () => t });
    expect(await report({ route: '/rest/v1/papers', code: 400 })).toBe('written');
    t += READ_ALERT_WINDOW_MS - 1_000;
    expect(await report({ route: '/rest/v1/papers', code: 500 })).toBe('throttled');
    expect(store.calls).toHaveLength(1);
  });

  it('after the window the same route can alert again', async () => {
    const store = fakeStore();
    let t = 5_000_000;
    const report = createReadAlertReporter({ store, now: () => t });
    await report({ route: '/rest/v1/papers', code: 400 });
    t += READ_ALERT_WINDOW_MS + 1;
    expect(await report({ route: '/rest/v1/papers', code: 400 })).toBe('written');
    expect(store.calls).toHaveLength(2);
  });

  it('a different route is not throttled by the first', async () => {
    const store = fakeStore();
    const report = createReadAlertReporter({ store, now: () => 1 });
    await report({ route: '/rest/v1/papers', code: 400 });
    expect(await report({ route: '/rest/v1/batches', code: 400 })).toBe('written');
  });

  it('two failures at the same moment, in flight together, still write once', async () => {
    const store = fakeStore();
    const report = createReadAlertReporter({ store, now: () => 1 });
    const results = await Promise.all([
      report({ route: '/rest/v1/papers', code: 400 }),
      report({ route: '/rest/v1/papers', code: 400 }),
    ]);
    expect(results.sort()).toEqual(['throttled', 'written']);
    expect(store.calls).toHaveLength(1);
  });

  it('an unalertable status writes nothing', async () => {
    const store = fakeStore();
    const report = createReadAlertReporter({ store, now: () => 1 });
    expect(await report({ route: '/rest/v1/papers', code: 404 })).toBe('skipped');
    expect(store.calls).toHaveLength(0);
  });

  it('no store configured is a quiet skip, never a throw', async () => {
    const report = createReadAlertReporter({ store: null, now: () => 1 });
    expect(await report({ route: '/rest/v1/papers', code: 500 })).toBe('skipped');
  });

  it('a store that throws is swallowed, and the throttle holds (no storm on an outage)', async () => {
    const store = { recordAlert: vi.fn(async () => { throw new Error('down'); }) };
    const report = createReadAlertReporter({ store, now: () => 1 });
    expect(await report({ route: '/rest/v1/papers', code: 500 })).toBe('failed');
    expect(await report({ route: '/rest/v1/papers', code: 500 })).toBe('throttled');
    expect(store.recordAlert).toHaveBeenCalledTimes(1);
  });

  it('the database de-dupe answering "already known" still counts as written-or-known', async () => {
    const store = fakeStore(false);
    const report = createReadAlertReporter({ store, now: () => 1 });
    expect(await report({ route: '/rest/v1/papers', code: 400 })).toBe('known');
  });
});

describe('a student-caused 400 is not an alert (bad id in the URL)', () => {
  const GOOD = '44444444-4444-4444-8444-444444444444';

  it('flags an id filter that is not a UUID', () => {
    expect(hasMalformedIdFilter('https://x.test/rest/v1/papers?teacher_id=eq.garbage')).toBe(true);
    expect(hasMalformedIdFilter('https://x.test/rest/v1/papers?id=eq.1%3B%20drop')).toBe(true);
    expect(hasMalformedIdFilter(`https://x.test/rest/v1/papers?set_id=in.(${GOOD},nope)`)).toBe(true);
  });

  it('accepts UUID filters and ignores non-id filters', () => {
    expect(hasMalformedIdFilter(`https://x.test/rest/v1/papers?teacher_id=eq.${GOOD}&status=eq.live`)).toBe(false);
    expect(hasMalformedIdFilter(`https://x.test/rest/v1/papers?batch_id=in.(${GOOD},${GOOD})`)).toBe(false);
    expect(hasMalformedIdFilter('https://x.test/rest/v1/papers?select=id,archived_at')).toBe(false);
    expect(hasMalformedIdFilter('https://x.test/rest/v1/papers?lang=eq.hi')).toBe(false);
  });

  it('an unparseable URL is not "malformed id" (it still alerts)', () => {
    expect(hasMalformedIdFilter('not a url')).toBe(false);
  });
});
