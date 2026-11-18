/**
 * The News v2 contract (issue 48a-news-schema-and-link-preview).
 *
 * Decision D2 (H6, Boss 2026-11-06), option A: a news post is written text
 * plus a link preview. A voice note is Upcoming, so there is nothing about
 * audio here.
 *
 * Every number in this file is MIRRORED by a CHECK constraint in
 * `supabase/migrations/0072_news_v2.sql`. The app checks first so a teacher
 * gets a sentence instead of a 400, and Postgres checks last so a hand-made
 * request cannot store what the form would have refused. A change needs both.
 *
 * The post ROW type and the order rule stay in `src/lib/posts/types.ts`, which
 * is where the v1 notice board already lives. This file holds only what v2
 * adds, so the composer slice (48b) and the student page slice (48c) import
 * the same answers.
 */

/** A paragraph, not an essay (design.md section 4). Mirrors the SQL check. */
export const MAX_BODY_LENGTH = 2000;

/**
 * Pins per teacher (design.md section 4). A pin is "read this first", so three
 * is already generous: a board where everything is pinned says nothing.
 * Enforced by the trigger in 0072, not only here.
 */
export const MAX_PINNED_PER_TEACHER = 3;

/** The cached `og:title`, or the `<title>`. Mirrors the SQL check. */
export const MAX_LINK_TITLE_LENGTH = 200;

/** The cached `og:site_name` ("NTA", "The Hindu"). Mirrors the SQL check. */
export const MAX_LINK_SITE_LENGTH = 100;

/** The cached `og:image` URL. Mirrors the SQL check. */
export const MAX_LINK_IMAGE_LENGTH = 500;

/**
 * What our server cached about the pasted link, fetched ONCE at save time
 * (design.md section 7 row B1: one call per post save, never per view).
 *
 * Every field is foreign text from somebody else's web page. It is trimmed and
 * cut here, React escapes it when it is rendered, and `image` is https or null
 * so it can go straight into an `<img src>`.
 */
export interface LinkPreview {
  /** The URL we really ended on, after the redirects we were willing to follow. */
  url: string;
  /** `og:title`, else the `<title>`. Null when the page says nothing. */
  title: string | null;
  /** `og:image`, https only. Null when it was missing, relative or http. */
  image: string | null;
  /** `og:site_name`. Null when it was missing. */
  site: string | null;
}

/**
 * Trim the body, then refuse a blank or an over-long one. Null means "no body",
 * which is allowed: the heading is the required part, exactly as in v1.
 */
export function normalizeBody(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_BODY_LENGTH) return null;
  return trimmed;
}
