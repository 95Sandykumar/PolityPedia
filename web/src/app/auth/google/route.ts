/**
 * GET /auth/google  (issue 03-sign-in)
 * Starts Google sign-in: make a PKCE pair, park the verifier in a short
 * httpOnly cookie, send the browser to Supabase with the challenge.
 *
 * `?next=` (issue 65-join-link-survives-sign-in) is where the student was
 * going, such as a teacher's join link. It is allow-listed by `safeReturnPath`
 * and parked in a short httpOnly cookie, NOT added to the redirect URL we hand
 * Supabase: that URL is on Supabase's allow-list, and a query on it would need
 * the auth settings changed. `/auth/callback` reads the cookie and checks it
 * again.
 *
 * Security: the verifier is a secret and is never logged or put in a URL.
 */
import { NextResponse } from 'next/server';
import { VERIFIER_COOKIE, VERIFIER_MAX_AGE_SECONDS, challengeFor, createVerifier } from '@/lib/auth/pkce';
import { createSupabaseAuthClient } from '@/lib/auth/supabase-auth-client';
import { SIGN_IN_PATH } from '@/lib/auth/guard';
import {
  RETURN_COOKIE,
  RETURN_MAX_AGE_SECONDS,
  RETURN_PARAM,
  safeReturnPath,
} from '@/lib/auth/return-path';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = url.origin;
  const returnTo = safeReturnPath(url.searchParams.get(RETURN_PARAM));
  const client = createSupabaseAuthClient();

  if (!client.isConfigured()) {
    return NextResponse.redirect(new URL(SIGN_IN_PATH + '?error=not_configured', origin));
  }

  const verifier = createVerifier();
  const challenge = await challengeFor(verifier);
  const target = client.googleAuthorizeUrl(origin + '/auth/callback', challenge);

  const response = NextResponse.redirect(target);
  response.cookies.set(VERIFIER_COOKIE, verifier, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production',
    maxAge: VERIFIER_MAX_AGE_SECONDS,
  });
  if (returnTo) {
    response.cookies.set(RETURN_COOKIE, returnTo, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: RETURN_MAX_AGE_SECONDS,
    });
  } else {
    // A new sign-in with nothing to return to must not inherit an old target.
    response.cookies.delete(RETURN_COOKIE);
  }
  return response;
}
