/**
 * Channel normalisers (issue 46-teacher-setup-checklist).
 *
 * The app-side gate in front of the CHECK constraints in
 * 0067_teacher_setup.sql. Whatever these return satisfies the same patterns,
 * so the database never has to refuse something the form accepted. Pure string
 * work: no network, no import-from-YouTube (that is "Upcoming").
 *
 * `null` or an empty string means "clear the field" and is a valid answer.
 */

export type ChannelResult =
  | { ok: true; value: string | null }
  | { ok: false; error: string };

export const YOUTUBE_ERROR =
  'Enter a YouTube channel link like youtube.com/@yourname or youtube.com/channel/UC...';
export const INSTAGRAM_ERROR =
  'Enter your Instagram name like @yourname, or your profile link like instagram.com/yourname.';

/** The same patterns as the CHECKs in 0067. */
export const YOUTUBE_DB_PATTERN =
  /^https:\/\/(www\.)?youtube\.com\/(@[\w.-]{3,30}|channel\/UC[\w-]{22})$/;
export const INSTAGRAM_DB_PATTERN = /^[a-z0-9._]{1,30}$/;

const MAX_INPUT = 300;

function isBlank(input: string | null | undefined): boolean {
  return input === null || input === undefined || input.trim() === '';
}

/** Parse "host/path" with or without a scheme. Null when it is not a URL. */
function parseLoose(raw: string): URL | null {
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : 'https://' + raw;
  try {
    const url = new URL(withScheme);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

export function normalizeYouTubeChannelUrl(
  input: string | null | undefined,
): ChannelResult {
  if (input === null || input === undefined || input.trim() === '') {
    return { ok: true, value: null };
  }
  const raw = input.trim();
  if (raw.length > MAX_INPUT) return { ok: false, error: YOUTUBE_ERROR };

  const url = parseLoose(raw);
  if (!url) return { ok: false, error: YOUTUBE_ERROR };

  const host = url.hostname.toLowerCase();
  if (host !== 'youtube.com' && host !== 'www.youtube.com' && host !== 'm.youtube.com') {
    return { ok: false, error: YOUTUBE_ERROR };
  }
  const canonicalHost = host === 'm.youtube.com' ? 'www.youtube.com' : host;
  const path = url.pathname.replace(/\/+$/, '');
  const value = 'https://' + canonicalHost + path;

  return YOUTUBE_DB_PATTERN.test(value)
    ? { ok: true, value }
    : { ok: false, error: YOUTUBE_ERROR };
}

export function normalizeInstagramHandle(
  input: string | null | undefined,
): ChannelResult {
  if (isBlank(input)) return { ok: true, value: null };
  const raw = (input as string).trim();
  if (raw.length > MAX_INPUT) return { ok: false, error: INSTAGRAM_ERROR };

  let handle = raw;
  if (raw.includes('/') || /^https?:/i.test(raw)) {
    const url = parseLoose(raw);
    if (!url) return { ok: false, error: INSTAGRAM_ERROR };
    const host = url.hostname.toLowerCase();
    if (host !== 'instagram.com' && host !== 'www.instagram.com') {
      return { ok: false, error: INSTAGRAM_ERROR };
    }
    const parts = url.pathname.split('/').filter(Boolean);
    // A reel or post link has two parts; only a bare profile link is a handle.
    if (parts.length !== 1) return { ok: false, error: INSTAGRAM_ERROR };
    handle = parts[0];
  }

  handle = handle.replace(/^@/, '').toLowerCase();
  return INSTAGRAM_DB_PATTERN.test(handle)
    ? { ok: true, value: handle }
    : { ok: false, error: INSTAGRAM_ERROR };
}
