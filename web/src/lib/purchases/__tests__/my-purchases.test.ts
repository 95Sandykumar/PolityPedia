/**
 * The student's own receipt list (issue 62-prepay-card-and-my-purchases).
 *
 * `fetch` is injected, so nothing here touches the network and no real key
 * exists in the suite (web/CLAUDE.md). That a student sees ONLY their own rows
 * is proved against a real Postgres in `test/set-facts.test.ts`; this file
 * proves the reader asks for own rows too, because an ADMIN's token passes
 * `purchases_admin_all` and would otherwise get everybody's.
 */
import { describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import { readMyPurchases } from '../my-purchases';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
};

const STUDENT = '11111111-1111-4111-8111-111111111111';
const SET_A = '33333333-3333-4333-8333-333333333333';
const SET_B = '44444444-4444-4444-8444-444444444444';
const SET_GONE = '55555555-5555-4555-8555-555555555555';

const SESSION = { userId: STUDENT, accessToken: 'student.token' } as AuthSession;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

interface Answers {
  purchases?: unknown;
  sets?: unknown;
  access?: unknown;
  status?: Partial<Record<'purchases' | 'sets' | 'access', number>>;
}

function fakeFetch(answers: Answers) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/rest/v1/purchases')) {
      return json(answers.purchases ?? [], answers.status?.purchases ?? 200);
    }
    if (url.includes('/rest/v1/mock_sets')) return json(answers.sets ?? [], answers.status?.sets ?? 200);
    if (url.includes('/rest/v1/set_access')) {
      return json(answers.access ?? [], answers.status?.access ?? 200);
    }
    return json({}, 404);
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const FULL: Answers = {
  purchases: [
    { id: 'p2', set_id: SET_B, amount_inr: 349, status: 'refunded', created_at: '2026-10-02T08:00:00Z' },
    { id: 'p1', set_id: SET_A, amount_inr: 299, status: 'paid', created_at: '2026-11-01T08:00:00Z' },
    { id: 'p0', set_id: SET_GONE, amount_inr: 399, status: 'paid', created_at: '2026-09-01T08:00:00Z' },
  ],
  sets: [
    { id: SET_A, title: 'UGC NET set 1' },
    { id: SET_B, title: 'UGC NET set 2' },
  ],
  access: [
    { set_id: SET_A, valid_until: '2027-03-31T00:00:00+00:00' },
    { set_id: SET_B, valid_until: '2026-12-01T00:00:00+00:00' },
  ],
};

function read(impl: typeof fetch) {
  return readMyPurchases(SESSION, { env: ENV, fetchImpl: impl });
}

describe('readMyPurchases', () => {
  it('returns set name, date, amount, status and access until, newest first', async () => {
    const { impl } = fakeFetch(FULL);
    const result = await read(impl);

    expect(result).toEqual({
      ok: true,
      data: [
        {
          id: 'p1',
          setTitle: 'UGC NET set 1',
          amountInr: 299,
          status: 'paid',
          createdAt: '2026-11-01T08:00:00Z',
          accessUntil: '2027-03-31T00:00:00+00:00',
        },
        {
          id: 'p2',
          setTitle: 'UGC NET set 2',
          amountInr: 349,
          status: 'refunded',
          createdAt: '2026-10-02T08:00:00Z',
          // A refunded purchase shows no access date: this list never claims access.
          accessUntil: null,
        },
        {
          id: 'p0',
          // The set was removed from the list since: the receipt stays, the name is null.
          setTitle: null,
          amountInr: 399,
          status: 'paid',
          createdAt: '2026-09-01T08:00:00Z',
          accessUntil: null,
        },
      ],
    });
  });

  it('asks for the student\'s own rows by id, even though RLS already limits them', async () => {
    const { impl, calls } = fakeFetch(FULL);
    await read(impl);

    const purchases = calls.find((call) => call.url.includes('/rest/v1/purchases'));
    expect(purchases?.url).toContain(`user_id=eq.${STUDENT}`);
    const access = calls.find((call) => call.url.includes('/rest/v1/set_access'));
    expect(access?.url).toContain(`user_id=eq.${STUDENT}`);
  });

  it('lists paid and refunded only, never an abandoned checkout', async () => {
    const { impl, calls } = fakeFetch(FULL);
    await read(impl);
    const purchases = calls.find((call) => call.url.includes('/rest/v1/purchases'));
    expect(decodeURIComponent(purchases?.url ?? '')).toContain('status=in.(paid,refunded)');
  });

  it('carries the student token and never a service key', async () => {
    const { impl, calls } = fakeFetch(FULL);
    await read(impl);
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers.authorization).toBe('Bearer student.token');
      expect(headers.apikey).toBe('anon-key');
    }
  });

  it('keeps an open-ended access row as "infinity" for the screen to word', async () => {
    const { impl } = fakeFetch({
      ...FULL,
      access: [{ set_id: SET_A, valid_until: 'infinity' }],
    });
    const result = await read(impl);
    expect(result.ok && result.data[0].accessUntil).toBe('infinity');
  });

  it('takes the latest access date when a set has more than one row', async () => {
    const { impl } = fakeFetch({
      ...FULL,
      access: [
        { set_id: SET_A, valid_until: '2027-01-01T00:00:00+00:00' },
        { set_id: SET_A, valid_until: '2027-06-01T00:00:00+00:00' },
      ],
    });
    const result = await read(impl);
    expect(result.ok && result.data[0].accessUntil).toBe('2027-06-01T00:00:00+00:00');
  });

  it('is an OK empty list for a student who bought nothing', async () => {
    const { impl } = fakeFetch({ purchases: [] });
    expect(await read(impl)).toEqual({ ok: true, data: [] });
  });

  it('is a FAILED read, never an empty list, when the purchases read fails', async () => {
    const { impl } = fakeFetch({ ...FULL, status: { purchases: 500 } });
    expect(await read(impl)).toEqual({ ok: false });
  });

  it('is a FAILED read when the set names cannot be read', async () => {
    const { impl } = fakeFetch({ ...FULL, status: { sets: 500 } });
    expect(await read(impl)).toEqual({ ok: false });
  });

  it('is a FAILED read when the network throws', async () => {
    const boom = vi.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await read(boom)).toEqual({ ok: false });
  });

  it('drops a row with an unknown status instead of guessing', async () => {
    const { impl } = fakeFetch({
      ...FULL,
      purchases: [
        { id: 'p9', set_id: SET_A, amount_inr: 299, status: 'chargeback', created_at: '2026-11-01T08:00:00Z' },
      ],
    });
    expect(await read(impl)).toEqual({ ok: true, data: [] });
  });

  it('is an OK empty list when signed out', async () => {
    const { impl } = fakeFetch(FULL);
    expect(await readMyPurchases(null, { env: ENV, fetchImpl: impl })).toEqual({ ok: true, data: [] });
    expect(impl).not.toHaveBeenCalled();
  });
});
