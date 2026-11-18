/**
 * The multi-platform video link parser (issue 47a-videos-schema-and-url-parser).
 *
 * design.md section 4 (row `0043_videos_multi_platform`, shipped as 0070)
 * widens Videos from "YouTube ids only" to four YouTube forms plus Instagram
 * reels and posts. This file is that rule, written once:
 *
 *   https://www.youtube.com/watch?v=<id>     platform youtube,   kind video
 *   https://youtu.be/<id>                    platform youtube,   kind video
 *   https://www.youtube.com/shorts/<id>      platform youtube,   kind short
 *   https://www.youtube.com/live/<id>        platform youtube,   kind video
 *   https://www.youtube.com/embed/<id>       platform youtube,   kind video
 *   https://www.instagram.com/reel/<code>/   platform instagram, kind reel
 *   https://www.instagram.com/p/<code>/      platform instagram, kind reel
 *
 * Anything else comes back `{ ok: false, error }` with a message the teacher
 * can act on. Same result shape as `src/lib/teacher-setup/channels.ts`, so a
 * form handles both the same way.
 *
 * PURE. No network, no key, no YouTube Data API, no Instagram Graph API and no
 * scraping (issue scope guard). The teacher page (47c) and the route handler
 * (47b) both call this one function, so they can never disagree about what a
 * valid link is.
 *
 * WHAT IT RETURNS IS WHAT THE DATABASE STORES. `url` is canonical: the host is
 * normalised, the scheme is always https, and every query parameter is
 * dropped, so `?si=`, `?igsh=`, `&list=`, `&t=` and any `utm_*` tail never
 * reach a stored row. The Instagram form it builds matches the url CHECK in
 * `0070_videos_multi_platform.sql`, and every YouTube id it returns matches
 * the `youtube_id` CHECK from 0008. `__tests__/video-url.test.ts` asserts both
 * against the same patterns.
 *
 * SECURITY. The host is compared against a fixed set, never with
 * `endsWith('youtube.com')`, so `youtube.com.evil.test` does not pass. Only
 * http and https get that far, which keeps `javascript:` and `data:` out of
 * the `<a href>` a tile renders. The input is length-capped before any regex
 * runs.
 */
import { YOUTUBE_ID_RE } from './youtube-url';

/** Where the video lives. Matches the `platform` CHECK in 0070. */
export type VideoPlatform = 'youtube' | 'instagram';

/** How it is shaped. Matches the `kind` CHECK in 0070. */
export type VideoKind = 'video' | 'short' | 'reel';

/** One parsed link, ready to become a `teacher_videos` row. */
export interface ParsedVideoUrl {
  platform: VideoPlatform;
  kind: VideoKind;
  /** Canonical https link. Every tracking parameter is already gone. */
  url: string;
  /** The 11-character YouTube id, or null for an Instagram link. */
  youtubeId: string | null;
}

/** Same shape as `ChannelResult` in `src/lib/teacher-setup/channels.ts`. */
export type VideoUrlResult =
  | { ok: true; value: ParsedVideoUrl }
  | { ok: false; error: string };

export const VIDEO_URL_ERROR =
  'Paste a YouTube video, Shorts or live link, or an Instagram reel or post link.';
export const YOUTUBE_NO_ID_ERROR =
  'That YouTube link has no video in it. Paste a watch, youtu.be, Shorts or live link.';
export const INSTAGRAM_NOT_A_REEL_ERROR =
  'That Instagram link is not a reel or a post. Open the reel and copy its link.';

/**
 * Longest paste we even look at. A real link is well under this; anything
 * longer is somebody probing, and a cap keeps every regex below cheap.
 */
const MAX_INPUT = 500;

/** YouTube hosts we accept. Whole-string comparison, never a suffix test. */
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

/** The short-link hosts, where the id is the FIRST path segment. */
const YOUTU_BE_HOSTS = new Set(['youtu.be', 'www.youtu.be']);

const INSTAGRAM_HOSTS = new Set(['instagram.com', 'www.instagram.com', 'm.instagram.com']);

/**
 * YouTube path forms that carry the id in the next segment, and the kind each
 * one means. A Shorts link is the only thing that makes `kind = 'short'`; a
 * live link is an ordinary video once the stream has ended, which is when a
 * teacher posts it.
 */
const YOUTUBE_PATH_KINDS: Record<string, VideoKind> = {
  shorts: 'short',
  live: 'video',
  embed: 'video',
  v: 'video',
};

/**
 * The Instagram shortcode shape. Instagram's own codes are 11 characters of
 * base64url, but the length has changed before, so this stays a range. It is
 * narrower than the `[\w-]+` in the SQL CHECK, which is the last gate.
 */
export const INSTAGRAM_SHORTCODE_RE = /^[A-Za-z0-9_-]{5,30}$/;

/**
 * The same pattern as the `teacher_videos_instagram_url_check` CHECK in
 * `0070_videos_multi_platform.sql`, with the end anchored (the database
 * anchors it too, so a `/../` tail cannot ride along).
 */
export const INSTAGRAM_URL_DB_PATTERN =
  /^https:\/\/(www\.)?instagram\.com\/(reel|p)\/[\w-]+\/?$/;

function fail(error: string): VideoUrlResult {
  return { ok: false, error };
}

function isYouTubeId(value: unknown): value is string {
  return typeof value === 'string' && YOUTUBE_ID_RE.test(value);
}

/** The canonical watch link. What a tile links out to. */
export function canonicalYouTubeUrl(youtubeId: string, kind: VideoKind): string {
  return kind === 'short'
    ? `https://www.youtube.com/shorts/${youtubeId}`
    : `https://www.youtube.com/watch?v=${youtubeId}`;
}

/** The canonical reel or post link, trailing slash included. */
export function canonicalInstagramUrl(path: 'reel' | 'p', shortcode: string): string {
  return `https://www.instagram.com/${path}/${shortcode}/`;
}

function okYouTube(youtubeId: string, kind: VideoKind): VideoUrlResult {
  return {
    ok: true,
    value: {
      platform: 'youtube',
      kind,
      url: canonicalYouTubeUrl(youtubeId, kind),
      youtubeId,
    },
  };
}

function parseYouTube(url: URL, segments: string[], isShortHost: boolean): VideoUrlResult {
  // `?v=` wins when it is there: that is the canonical watch link, and
  // YouTube itself ignores the path when `v` is present.
  const v = url.searchParams.get('v');
  if (isYouTubeId(v)) return okYouTube(v, 'video');

  // `youtu.be/<id>` carries the id first. Only on the short hosts: a bare
  // first segment on youtube.com is a channel name, not a video.
  if (isShortHost && segments.length === 1 && isYouTubeId(segments[0])) {
    return okYouTube(segments[0], 'video');
  }

  // `/shorts/<id>`, `/live/<id>`, `/embed/<id>` carry it second.
  if (segments.length === 2) {
    const kind = YOUTUBE_PATH_KINDS[segments[0].toLowerCase()];
    if (kind && isYouTubeId(segments[1])) return okYouTube(segments[1], kind);
  }

  // Right host, no video in it: a channel, a playlist, a mistyped id.
  return fail(YOUTUBE_NO_ID_ERROR);
}

function parseInstagram(segments: string[]): VideoUrlResult {
  if (segments.length !== 2) return fail(INSTAGRAM_NOT_A_REEL_ERROR);

  const first = segments[0].toLowerCase();
  // `/reels/<code>/` is the plural path the app sometimes hands out. Both
  // forms store as `/reel/<code>/`, so the unique index sees one video once.
  const path = first === 'reel' || first === 'reels' ? 'reel' : first === 'p' ? 'p' : null;
  if (path === null) return fail(INSTAGRAM_NOT_A_REEL_ERROR);

  const shortcode = segments[1];
  if (!INSTAGRAM_SHORTCODE_RE.test(shortcode)) return fail(INSTAGRAM_NOT_A_REEL_ERROR);

  return {
    ok: true,
    value: {
      platform: 'instagram',
      kind: 'reel',
      url: canonicalInstagramUrl(path, shortcode),
      // A reel has no 11-character id, which is why 0070 makes `youtube_id`
      // nullable and asks an Instagram row for `url` instead.
      youtubeId: null,
    },
  };
}

/**
 * Parse one pasted link. Never throws: a teacher pastes anything, and anything
 * is an `{ ok: false }` here.
 */
export function parseVideoUrl(input: string): VideoUrlResult {
  if (typeof input !== 'string') return fail(VIDEO_URL_ERROR);

  const raw = input.trim();
  if (raw.length === 0 || raw.length > MAX_INPUT) return fail(VIDEO_URL_ERROR);

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    // Not a URL at all. The form asks for a link, so a bare id is a no too:
    // taking loose text would make the error message a lie.
    return fail(VIDEO_URL_ERROR);
  }

  // http and https only. Blocks javascript: and data: before anything else.
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return fail(VIDEO_URL_ERROR);

  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split('/').filter((part) => part.length > 0);

  if (YOUTU_BE_HOSTS.has(host)) return parseYouTube(url, segments, true);
  if (YOUTUBE_HOSTS.has(host)) return parseYouTube(url, segments, false);
  if (INSTAGRAM_HOSTS.has(host)) return parseInstagram(segments);

  return fail(VIDEO_URL_ERROR);
}
