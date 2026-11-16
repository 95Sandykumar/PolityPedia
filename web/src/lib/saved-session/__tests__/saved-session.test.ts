/**
 * The saved-session service layer (issue 73-practise-saved-session).
 *
 * Fakes only: no network call and no key (web/CLAUDE.md). The real gate is
 * Postgres (`test/saved-session.test.ts`); these prove the route never looks
 * at a body before it knows who is asking, never quotes Postgres, and that the
 * clients speak the shape the migration defines.
 */
import { describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import { handleStartSavedSession } from '../session-route';
import { createSupabaseSavedSessionClient } from '../supabase-session-client';
import { createBrowserSavedSessionClient } from '../browser-session-client';
import { readStartBody, savedSessionPlayPath, type SavedSessionClient } from '../types';

const ATTEMPT = '66666666-6666-4666-8666-666666666666';
const STUDENT = '11111111-1111-4111-8111-111111111111';
const Q1 = '22222222-2222-4222-8222-222222222221';

const SESSION: AuthSession = {
  userId: STUDENT,
  accessToken: 'student-token',
  refreshToken: 'student-refresh',
  role: 'student',
};

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://proj.supabase.test/',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
};

function client(overrides: Partial<SavedSessionClient> = {}): SavedSessionClient {
  return {
    isConfigured: () => true,
    start: vi.fn(async () => ATTEMPT),
    read: vi.fn(async () => null),
    ...overrides,
  };
}

describe('readStartBody', () => {
  it('takes only the tag, and only one of the two', () => {
    expect(readStartBody({ tag: 'wrong' })).toEqual({ tag: 'wrong' });
    expect(readStartBody({ tag: 'marked', userId: 'x', questionIds: [Q1] })).toEqual({
      tag: 'marked',
    });
    expect(readStartBody({ tag: 'all' })).toBeNull();
    expect(readStartBody({})).toBeNull();
    expect(readStartBody(null)).toBeNull();
    expect(readStartBody('wrong')).toBeNull();
  });
});

describe('savedSessionPlayPath', () => {
  it('is the page the Start tap opens', () => {
    expect(savedSessionPlayPath(ATTEMPT)).toBe(`/saved/practise/${ATTEMPT}`);
  });
});

describe('handleStartSavedSession', () => {
  it('turns away a caller who is not signed in, before the body', async () => {
    const start = vi.fn(async () => ATTEMPT);
    const reply = await handleStartSavedSession({
      body: { tag: 'wrong' },
      session: null,
      client: client({ start }),
    });
    expect(reply.status).toBe(401);
    expect(start).not.toHaveBeenCalled();
  });

  it('says so when Supabase is not set up', async () => {
    const reply = await handleStartSavedSession({
      body: { tag: 'wrong' },
      session: SESSION,
      client: client({ isConfigured: () => false }),
    });
    expect(reply.status).toBe(503);
  });

  it('refuses a body that is not a tag', async () => {
    const start = vi.fn(async () => ATTEMPT);
    const reply = await handleStartSavedSession({
      body: { tag: 'everything' },
      session: SESSION,
      client: client({ start }),
    });
    expect(reply.status).toBe(400);
    expect(start).not.toHaveBeenCalled();
  });

  it('starts the sitting and hands back its id and its page', async () => {
    const start = vi.fn(async () => ATTEMPT);
    const reply = await handleStartSavedSession({
      body: { tag: 'marked' },
      session: SESSION,
      client: client({ start }),
    });
    expect(start).toHaveBeenCalledWith('marked');
    expect(reply).toEqual({
      status: 200,
      body: { attemptId: ATTEMPT, href: `/saved/practise/${ATTEMPT}` },
    });
  });

  it('answers 409 when there is nothing to practise', async () => {
    const reply = await handleStartSavedSession({
      body: { tag: 'wrong' },
      session: SESSION,
      client: client({ start: vi.fn(async () => null) }),
    });
    expect(reply).toEqual({ status: 409, body: { error: 'nothing to practise' } });
  });

  it('never quotes Postgres when the call throws', async () => {
    const reply = await handleStartSavedSession({
      body: { tag: 'wrong' },
      session: SESSION,
      client: client({
        start: vi.fn(async () => {
          throw new Error('permission denied for policy attempts_insert_own');
        }),
      }),
    });
    expect(reply).toEqual({ status: 502, body: { error: 'start failed' } });
  });
});

describe('createSupabaseSavedSessionClient', () => {
  function fakeFetch(replies: { status?: number; body?: unknown }[]) {
    const calls: { url: string; init: RequestInit }[] = [];
    const queue = [...replies];
    const fn = vi.fn(async (url: string | URL, init: RequestInit = {}) => {
      calls.push({ url: String(url), init });
      const next = queue.shift() ?? { status: 200, body: null };
      return new Response(JSON.stringify(next.body ?? null), {
        status: next.status ?? 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    return { fn: fn as unknown as typeof fetch, calls };
  }

  function make(replies: { status?: number; body?: unknown }[]) {
    const f = fakeFetch(replies);
    return {
      calls: f.calls,
      client: createSupabaseSavedSessionClient({
        accessToken: 'caller.access.token',
        userId: STUDENT,
        env: ENV,
        fetchImpl: f.fn,
      }),
    };
  }

  it('calls start_saved_session with the caller s token and only the tag', async () => {
    const { client: c, calls } = make([{ body: ATTEMPT }]);
    expect(await c.start('wrong')).toBe(ATTEMPT);

    expect(calls[0].url).toBe('https://proj.supabase.test/rest/v1/rpc/start_saved_session');
    expect(calls[0].init.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ for_tag: 'wrong' });
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer caller.access.token');
    expect(headers.apikey).toBe('test-anon-key');
  });

  it('returns null when Postgres says there is nothing to practise', async () => {
    const { client: c } = make([{ body: null }]);
    expect(await c.start('wrong')).toBeNull();
  });

  it('throws when the call fails, so the route can say so', async () => {
    const { client: c } = make([{ status: 403, body: { message: 'x' } }]);
    await expect(c.start('wrong')).rejects.toThrow();
  });

  it('reads a sitting of source saved with its answers', async () => {
    const { client: c, calls } = make([
      { body: [{ id: ATTEMPT, user_id: STUDENT, submitted_at: null }] },
      {
        body: [
          { question_id: Q1, chosen_idx: 2, is_correct: true, marked: false },
          { question_id: '22222222-2222-4222-8222-222222222222', chosen_idx: null, is_correct: null, marked: false },
        ],
      },
    ]);
    const read = await c.read(ATTEMPT);

    expect(calls[0].url).toContain('/rest/v1/attempts?');
    expect(calls[0].url).toContain('source=eq.saved');
    expect(calls[0].url).toContain(`user_id=eq.${STUDENT}`);
    expect(calls[1].url).toContain(`attempt_id=eq.${ATTEMPT}`);
    expect(read).toEqual({
      attemptId: ATTEMPT,
      submittedAt: null,
      answers: [
        [Q1, { chosenIdx: 2, isCorrect: true, marked: false }],
        [
          '22222222-2222-4222-8222-222222222222',
          { chosenIdx: null, isCorrect: null, marked: false },
        ],
      ],
    });
  });

  it('reads nothing for a sitting that is not the caller s saved one', async () => {
    const { client: c, calls } = make([{ body: [] }]);
    expect(await c.read(ATTEMPT)).toBeNull();
    expect(calls).toHaveLength(1); // no answers read for a sitting that is not ours
  });

  it('reads nothing for an id that is not a uuid, without a request', async () => {
    const { client: c, calls } = make([]);
    expect(await c.read('not-a-uuid')).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe('createBrowserSavedSessionClient', () => {
  it('posts the tag to our own route and returns the page to open', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ attemptId: ATTEMPT, href: `/saved/practise/${ATTEMPT}` }), { status: 200 }),
    ) as unknown as typeof fetch;
    const out = await createBrowserSavedSessionClient(fetchImpl).start('wrong');

    expect(out).toBe(`/saved/practise/${ATTEMPT}`);
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/saved/session');
    expect(JSON.parse(String(init.body))).toEqual({ tag: 'wrong' });
  });

  it('returns null on 409, so the button can say there is nothing to practise', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ error: 'nothing to practise' }), { status: 409 }),
    ) as unknown as typeof fetch;
    expect(await createBrowserSavedSessionClient(fetchImpl).start('wrong')).toBeNull();
  });

  it('throws on any other failure', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 502 })) as unknown as typeof fetch;
    await expect(createBrowserSavedSessionClient(fetchImpl).start('wrong')).rejects.toThrow();
  });
});
