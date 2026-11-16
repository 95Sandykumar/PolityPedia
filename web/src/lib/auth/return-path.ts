/**
 * The "return to" path that survives sign-in (issue 65-join-link-survives-sign-in).
 *
 * A teacher's `/join/<code>` link, opened by a signed-out student, goes to
 * sign-in. After sign-in (code or Google) the student must land back on that
 * link, not on Home.
 *
 * The path travels as `?next=` and, for Google, in a short cookie. It is
 * attacker-controlled input and decides where a freshly signed-in browser is
 * sent, so an unchecked value is an open redirect. `safeReturnPath` is the one
 * gate, and every place that reads a return path calls it: the sign-in page,
 * the sign-in form, `/auth/google` and `/auth/callback`.
 *
 * It is an ALLOW-LIST, not a deny-list. A deny-list has to name every trick
 * (`//`, `\`, `%2F`, tabs, `javascript:`); an allow-list names the two shapes we
 * want and rejects everything else, including tricks nobody has thought of:
 *
 *   /join/<code>
 *   /t/<teacherId>[/<segment>...]
 *
 * Segments hold letters, digits, `_` and `-` only. No `.`, so no `..`. No `%`,
 * so no encoded slash, backslash or dot segment. No `?` or `#`. No `\`, space
 * or control character. Because every character is from that set and the path
 * starts with a single `/` followed by a letter, a browser cannot read it as
 * anything but a same-site path.
 */

/** The query parameter name, on `/sign-in` and on `/auth/google`. */
export const RETURN_PARAM = 'next';

/** The cookie that carries the return path through the Google round trip. */
export const RETURN_COOKIE = 'pp_next';

/** Same short life as the PKCE verifier: the user is mid-redirect. */
export const RETURN_MAX_AGE_SECONDS = 600;

/** A real path is well under this. A longer one is not a path we made. */
const MAX_LENGTH = 200;

const SEGMENT = '[A-Za-z0-9_-]+';
const JOIN_PATH = new RegExp('^/join/' + SEGMENT + '$');
const TEACHER_PATH = new RegExp('^/t/' + SEGMENT + '(?:/' + SEGMENT + ')*$');

/** The path when it is a same-site, allow-listed return path. Otherwise null. */
export function safeReturnPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (raw.length === 0 || raw.length > MAX_LENGTH) return null;
  return JOIN_PATH.test(raw) || TEACHER_PATH.test(raw) ? raw : null;
}

const SIGN_IN = '/sign-in';

/** `/sign-in`, with `?next=` added when the return path is safe. */
export function signInPathFor(returnTo: unknown): string {
  const safe = safeReturnPath(returnTo);
  return safe ? SIGN_IN + '?' + RETURN_PARAM + '=' + encodeURIComponent(safe) : SIGN_IN;
}
