/**
 * The decision logic behind POST /api/teacher/setup
 * (issue 46-teacher-setup-checklist).
 *
 * Three actions on one route, because they are one screen:
 *   { action: 'channels', youtube: string, instagram: string }  blank clears
 *   { action: 'about',    bioEn: string,   bioHi: string }
 *   { action: 'done' }                                           "Done for now"
 *
 * The photo has its own route (it is a file). Exams and batches are NOT here:
 * the setup page links to the screens and APIs that already own them.
 *
 * WHO the row belongs to is never in the body. The client updates the row of
 * the session user, so there is no field a caller could set to write another
 * teacher's channels. The gate is `teachers_update_own` plus the CHECKs of
 * 0067; this is defence in depth. The `teachers_block_admin_fields` trigger
 * still blocks status and revenue share, and this route never sends them.
 */
import type { AuthSession } from '@/lib/auth/types';
import { normalizeInstagramHandle, normalizeYouTubeChannelUrl } from './channels';

export const MAX_BIO_LENGTH = 500;

export interface SetupClient {
  /** Update the signed-in teacher's own row. False = they have no teacher row. */
  updateOwn(fields: Record<string, string | null>): Promise<boolean>;
}

export interface SetupReply {
  status: number;
  body:
    | { ok: true; youtube?: string | null; instagram?: string | null }
    | { error: string; field?: string };
}

function fail(status: number, error: string, field?: string): SetupReply {
  return { status, body: field ? { error, field } : { error } };
}

function bio(value: unknown): { ok: true; value: string | null } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false };
  const trimmed = value.trim();
  if (trimmed.length > MAX_BIO_LENGTH) return { ok: false };
  return { ok: true, value: trimmed === '' ? null : trimmed };
}

export async function handleTeacherSetup(input: {
  body: unknown;
  session: AuthSession | null;
  client: SetupClient;
  now?: () => string;
}): Promise<SetupReply> {
  const { body, session, client } = input;
  if (!session) return fail(401, 'Sign in first.');
  if (typeof body !== 'object' || body === null) return fail(400, 'Bad request.');
  const b = body as Record<string, unknown>;

  let fields: Record<string, string | null>;
  let reply: SetupReply['body'] = { ok: true };

  if (b.action === 'channels') {
    if (typeof b.youtube !== 'string' || typeof b.instagram !== 'string') {
      return fail(400, 'Bad request.');
    }
    const youtube = normalizeYouTubeChannelUrl(b.youtube);
    if (!youtube.ok) return fail(400, youtube.error, 'youtube');
    const instagram = normalizeInstagramHandle(b.instagram);
    if (!instagram.ok) return fail(400, instagram.error, 'instagram');
    fields = { youtube_channel_url: youtube.value, instagram_handle: instagram.value };
    reply = { ok: true, youtube: youtube.value, instagram: instagram.value };
  } else if (b.action === 'about') {
    const en = bio(b.bioEn);
    const hi = bio(b.bioHi);
    if (!en.ok || !hi.ok) return fail(400, `Keep each bio to ${MAX_BIO_LENGTH} characters or fewer.`);
    fields = { bio_en: en.value, bio_hi: hi.value };
  } else if (b.action === 'done') {
    fields = { setup_done_at: (input.now ?? (() => new Date().toISOString()))() };
  } else {
    return fail(400, 'Bad request.');
  }

  try {
    const saved = await client.updateOwn(fields);
    if (!saved) return fail(403, 'Only a teacher can do this.');
  } catch {
    return fail(502, 'Could not save. Try again.');
  }
  return { status: 200, body: reply };
}
