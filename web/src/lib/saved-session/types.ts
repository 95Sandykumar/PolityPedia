/**
 * The saved-session contract (issue 73-practise-saved-session).
 *
 * "Practise these" on the Saved tab starts ONE practice sitting made of the
 * student's own saved questions of one tag. The sitting is an `attempts` row
 * with `source = 'saved'` (migration 0052); its questions are the
 * `attempt_answers` rows `start_saved_session()` seeded.
 *
 * Supabase sits behind the interfaces below, so tests fake them (web/CLAUDE.md):
 *
 *  * `SavedSessionClient`        -- server side, carries the student's own access
 *                                   token, so Postgres decides what is readable.
 *  * `BrowserSavedSessionClient` -- the Saved tab. Posts to our own route and
 *                                   holds no key.
 */
import type { AttemptAnswer } from '@/lib/attempts/types';
import { isSavedTag, type SavedTag } from '@/lib/saved/types';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Our own route the Start tap posts to. Holds no key. */
export const SAVED_SESSION_PATH = '/api/saved/session';

/** The player page of one saved sitting. */
export function savedSessionPlayPath(attemptId: string): string {
  return `/saved/practise/${attemptId}`;
}

/**
 * The body of the Start tap. Only the tag is read: the owner comes from the
 * session cookie and the question list is picked by Postgres, so a caller
 * cannot name somebody else's questions or their own unsaved ones.
 */
export function readStartBody(body: unknown): { tag: SavedTag } | null {
  if (!body || typeof body !== 'object') return null;
  const tag = (body as Record<string, unknown>).tag;
  return isSavedTag(tag) ? { tag } : null;
}

/** What the player page needs to know about one saved sitting. */
export interface SavedSessionRead {
  attemptId: string;
  /** Null while the sitting is open. */
  submittedAt: string | null;
  /** `[questionId, answer]`: the questions the sitting was seeded with. */
  answers: [string, AttemptAnswer][];
}

export interface SavedSessionClient {
  /** False when the Supabase env vars are missing. */
  isConfigured(): boolean;
  /** The new sitting's id, or null when there is nothing to practise. */
  start(tag: SavedTag): Promise<string | null>;
  /** The caller's own saved sitting, or null (not theirs, not saved, not found). */
  read(attemptId: string): Promise<SavedSessionRead | null>;
}

export interface BrowserSavedSessionClient {
  /** The page to open, or null when there is nothing to practise. */
  start(tag: SavedTag): Promise<string | null>;
}
