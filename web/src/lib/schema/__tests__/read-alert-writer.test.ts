/**
 * The default read-failure reporter and its dedicated writer (issue 55).
 * Env and fetch are stubbed: no network, no key.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const URL_ENV = 'https://project.supabase.co';
const KEY = 'service-role-key-never-in-the-body';

async function freshReport() {
  vi.resetModules();
  return (await import('../read-alert')).reportReadFailure;
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', URL_ENV);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('reportReadFailure (the default path)', () => {
  it('env missing: skipped, no request, one console.warn without a secret', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const report = await freshReport();

    expect(await report({ route: '/rest/v1/papers', code: 400 })).toBe('skipped');
    expect(await report({ route: '/rest/v1/batches', code: 400 })).toBe('skipped');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('SUPABASE_SERVICE_ROLE_KEY');
  });

  it('env present: one POST to the alerts table with the right body and nothing personal', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', KEY);
    const fetchMock = vi.fn(async () => new Response('[{"id":"x"}]', { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const report = await freshReport();

    expect(await report({ route: '/rest/v1/papers', code: 400 })).toBe('written');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url.startsWith(URL_ENV + '/rest/v1/reconcile_alerts')).toBe(true);
    expect(init.method).toBe('POST');

    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['kind', 'subject']);
    expect(body.kind).toBe('bad_event');
    expect(String(body.subject)).toMatch(/^read_failed:\/rest\/v1\/papers:400:\d+$/);

    // No token, no email, no query string anywhere in what we send.
    const sent = JSON.stringify(body);
    expect(sent).not.toContain(KEY);
    expect(sent).not.toContain('@');
    expect(sent).not.toContain('?');
    expect(sent).not.toContain('select=');
  });

  it('the duplicate answer (empty list) is "known", not an error', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', KEY);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 201 })));
    const report = await freshReport();
    expect(await report({ route: '/rest/v1/papers', code: 500 })).toBe('known');
  });

  it('a refusal from the database is swallowed as "failed"', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', KEY);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 401 })));
    const report = await freshReport();
    expect(await report({ route: '/rest/v1/papers', code: 500 })).toBe('failed');
  });
});

describe('the ledger store is not used (D1/D2: laptop only)', () => {
  it('read-alert files import nothing from the ledger code', async () => {
    const { readFile } = await import('node:fs/promises');
    for (const file of ['read-alert.ts', 'read-alert-writer.ts']) {
      const text = await readFile(`src/lib/schema/${file}`, 'utf8');
      expect(text).not.toMatch(/from '@\/lib\/ledger/);
    }
  });
});
