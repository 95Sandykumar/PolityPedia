/**
 * Issue 65-join-link-survives-sign-in: the Google round trip keeps the join
 * link, and a hostile "next" can never turn it into an open redirect.
 *
 * `/auth/google` parks the (allow-listed) return path in a short cookie, and
 * `/auth/callback` reads it back and checks it AGAIN, because a cookie is
 * client-controlled too. The path is not put on the redirect URL we give
 * Supabase, so the Supabase redirect allow-list needs no change.
 * Supabase is faked: no network, no key.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VERIFIER_COOKIE } from '../pkce';
import { RETURN_COOKIE } from '../return-path';
import { SESSION_COOKIE } from '../session';
import type { AuthSession } from '../types';

const SESSION: AuthSession = {
  userId: '11111111-1111-4111-8111-111111111111',
  accessToken: 'student.access.token',
  refreshToken: 'student.refresh.token',
  expiresAt: 4_000_000_000,
  role: 'student',
};

const state: {
  jar: Record<string, string>;
  exchange: () => Promise<AuthSession>;
  configured: boolean;
} = { jar: {}, exchange: async () => SESSION, configured: true };

vi.mock('../supabase-auth-client', () => ({
  createSupabaseAuthClient: () => ({
    isConfigured: () => state.configured,
    googleAuthorizeUrl: (redirectTo: string, challenge: string) =>
      'https://project.supabase.co/auth/v1/authorize?redirect_to=' +
      encodeURIComponent(redirectTo) +
      '&code_challenge=' +
      challenge,
    exchangeCodeForSession: () => state.exchange(),
  }),
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (name in state.jar ? { name, value: state.jar[name] } : undefined),
  }),
}));

const { GET: startGoogle } = await import('@/app/auth/google/route');
const { GET: callback } = await import('@/app/auth/callback/route');

const ORIGIN = 'http://localhost:3000';

beforeEach(() => {
  state.jar = {};
  state.exchange = async () => SESSION;
  state.configured = true;
});

describe('GET /auth/google?next=', () => {
  it('parks a join link in the return cookie', async () => {
    const res = await startGoogle(new Request(ORIGIN + '/auth/google?next=%2Fjoin%2FABC234'));
    expect(res.cookies.get(RETURN_COOKIE)?.value).toBe('/join/ABC234');
    expect(res.cookies.get(VERIFIER_COOKIE)?.value).toBeTruthy();
  });

  it('keeps the return path off the redirect URL Supabase gets', async () => {
    const res = await startGoogle(new Request(ORIGIN + '/auth/google?next=%2Fjoin%2FABC234'));
    const target = res.headers.get('location') ?? '';
    expect(target).toContain(encodeURIComponent(ORIGIN + '/auth/callback') + '&');
    expect(target).not.toContain('ABC234');
  });

  it.each([
    ['//evil.com'],
    ['https://evil.com'],
    ['javascript:alert(1)'],
    ['/\\evil.com'],
    ['/%2F%2Fevil.com'],
    ['/admin'],
  ])('sets no return cookie for the hostile value %s', async (hostile) => {
    const res = await startGoogle(
      new Request(ORIGIN + '/auth/google?next=' + encodeURIComponent(hostile)),
    );
    expect(res.status).toBe(307);
    const cookie = res.cookies.get(RETURN_COOKIE);
    // Either never set, or set to an empty value that expires at once.
    expect(cookie?.value ?? '').toBe('');
  });

  it('sets no return cookie when ?next= is missing', async () => {
    const res = await startGoogle(new Request(ORIGIN + '/auth/google'));
    expect(res.cookies.get(RETURN_COOKIE)?.value ?? '').toBe('');
  });

  it('makes the return cookie httpOnly, lax and short lived', async () => {
    const res = await startGoogle(new Request(ORIGIN + '/auth/google?next=%2Fjoin%2FABC234'));
    const cookie = res.cookies.get(RETURN_COOKIE);
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/', maxAge: 600 });
  });
});

describe('GET /auth/callback', () => {
  function cb(search = '?code=abc') {
    return callback(new Request(ORIGIN + '/auth/callback' + search));
  }

  it('returns to the join link the student came from', async () => {
    state.jar = { [VERIFIER_COOKIE]: 'verifier', [RETURN_COOKIE]: '/join/ABC234' };
    const res = await cb();
    expect(res.headers.get('location')).toBe(ORIGIN + '/join/ABC234');
    expect(res.cookies.get(SESSION_COOKIE)?.value).toBeTruthy();
  });

  it('clears the return cookie once it is used', async () => {
    state.jar = { [VERIFIER_COOKIE]: 'verifier', [RETURN_COOKIE]: '/join/ABC234' };
    const res = await cb();
    expect(res.cookies.get(RETURN_COOKIE)?.value ?? '').toBe('');
  });

  it('goes Home when there is no return cookie', async () => {
    state.jar = { [VERIFIER_COOKIE]: 'verifier' };
    const res = await cb();
    expect(res.headers.get('location')).toBe(ORIGIN + '/');
  });

  it.each([
    ['//evil.com'],
    ['https://evil.com'],
    ['javascript:alert(1)'],
    ['/\\evil.com'],
    ['/%2F%2Fevil.com'],
    ['/admin'],
  ])('goes Home when the return cookie holds the hostile value %s', async (hostile) => {
    state.jar = { [VERIFIER_COOKIE]: 'verifier', [RETURN_COOKIE]: hostile };
    const res = await cb();
    expect(res.headers.get('location')).toBe(ORIGIN + '/');
  });

  it('keeps the join link when sign-in fails, so Try again still returns to it', async () => {
    state.jar = { [VERIFIER_COOKIE]: 'verifier', [RETURN_COOKIE]: '/join/ABC234' };
    state.exchange = async () => {
      throw new Error('boom');
    };
    const res = await cb();
    expect(res.headers.get('location')).toBe(
      ORIGIN + '/sign-in?error=failed&next=' + encodeURIComponent('/join/ABC234'),
    );
  });

  it('does not put a hostile cookie value on the sign-in error redirect', async () => {
    state.jar = { [RETURN_COOKIE]: '//evil.com' };
    const res = await cb('?error=access_denied');
    expect(res.headers.get('location')).toBe(ORIGIN + '/sign-in?error=denied');
  });
});
