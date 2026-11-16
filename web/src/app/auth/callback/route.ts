/**
 * GET /auth/callback  (issue 03-sign-in)
 * Supabase sends the browser back here with `?code=`. Swap it for a session
 * using the parked PKCE verifier, set the session cookie, go to Home.
 *
 * The profiles row is created by the database, not here: migration
 * 0003_profile_on_signup.sql has a trigger on auth.users, so a first sign-in
 * always has a row with role `student` before this route reads its role.
 *
 * The student goes back to where they were headed (issue 65-join-link-survives-sign-in),
 * read from the `pp_next` cookie `/auth/google` set. A cookie is client-controlled,
 * so the value is run through `safeReturnPath` here AGAIN: anything that is not a
 * `/join/...` or `/t/...` path sends them Home.
 *
 * Security: no code, verifier or token is logged, and none reaches a URL.
 */
import { NextResponse } from 'next/server';
import { HOME_PATH, SIGN_IN_PATH } from '@/lib/auth/guard';
import { VERIFIER_COOKIE } from '@/lib/auth/pkce';
import { RETURN_COOKIE, RETURN_PARAM, safeReturnPath } from '@/lib/auth/return-path';
import { SESSION_COOKIE, encodeSession, sessionCookieOptions } from '@/lib/auth/session';
import { createSupabaseAuthClient } from '@/lib/auth/supabase-auth-client';
import { cookies } from 'next/headers';

/**
 * Back to sign-in with a reason. A safe return path rides along, so the next
 * try (Google or a code) still ends on the join link.
 */
function backToSignIn(origin: string, reason: string, returnTo: string | null) {
  const next = returnTo ? '&' + RETURN_PARAM + '=' + encodeURIComponent(returnTo) : '';
  return NextResponse.redirect(new URL(SIGN_IN_PATH + '?error=' + reason + next, origin));
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = url.origin;
  const jar = await cookies();
  const returnTo = safeReturnPath(jar.get(RETURN_COOKIE)?.value);

  // Supabase reports a refusal here (user cancelled, provider error).
  if (url.searchParams.get('error')) return backToSignIn(origin, 'denied', returnTo);

  const code = url.searchParams.get('code');
  if (!code) return backToSignIn(origin, 'no_code', returnTo);

  const client = createSupabaseAuthClient();
  if (!client.isConfigured()) return backToSignIn(origin, 'not_configured', returnTo);

  const verifier = jar.get(VERIFIER_COOKIE)?.value;
  if (!verifier) return backToSignIn(origin, 'expired', returnTo);

  let session;
  try {
    session = await client.exchangeCodeForSession(code, verifier);
  } catch {
    return backToSignIn(origin, 'failed', returnTo);
  }

  const response = NextResponse.redirect(new URL(returnTo ?? HOME_PATH, origin));
  response.cookies.set(SESSION_COOKIE, encodeSession(session), sessionCookieOptions());
  response.cookies.delete(VERIFIER_COOKIE);
  response.cookies.delete(RETURN_COOKIE);
  return response;
}
