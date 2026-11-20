/**
 * Supabase reads and writes behind the setup checklist
 * (issue 46-teacher-setup-checklist).
 *
 * Plain `fetch`, injectable. Env is read lazily inside each call. Every call
 * carries the SIGNED-IN USER'S own token, so `teachers_update_own`,
 * `teachers_select_own` and the 0067 CHECKs decide, never a service key.
 *
 * EVERY READ FAILS SOFT. The columns arrive with migration 0067. Until it is
 * applied, PostgREST answers 400 for them: Home then simply shows no card and
 * the student page shows no channel buttons, instead of a broken screen. These
 * reads are deliberately NOT folded into the shared teacher readers
 * (`PUBLIC_COLUMNS`), because a 400 there would blank the whole Teachers list.
 *
 * Security: tokens are secrets. No console call here.
 */
import type { AuthSession } from '@/lib/auth/types';
import { isIdentityMode } from '@/lib/teachers/types';
import { readSupabaseEnv } from '@/lib/auth/env';
import { selectList } from '@/lib/schema/required-columns';
import { readMyBatches } from '@/lib/batches/teacher-page';
import { readMyExams } from '@/lib/teacher-exams/teacher-page';
import type { SetupFacts } from './progress';
import type { SetupClient } from './setup-route';

type EnvBag = Record<string, string | undefined>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

export function createSupabaseSetupClient(options: {
  accessToken: string;
  userId: string;
  env?: EnvBag;
  fetchImpl?: typeof fetch;
}): SetupClient {
  return {
    async updateOwn(fields) {
      const env = readSupabaseEnv(options.env ?? process.env);
      if (!env) throw new Error('Supabase is not configured');
      if (!UUID_RE.test(options.userId)) throw new Error('Invalid user');
      const res = await (options.fetchImpl ?? fetch)(
        `${env.url}/rest/v1/teachers?user_id=eq.${encodeURIComponent(options.userId)}&select=user_id`,
        {
          method: 'PATCH',
          headers: {
            apikey: env.anonKey,
            authorization: 'Bearer ' + options.accessToken,
            'content-type': 'application/json',
            prefer: 'return=representation',
          },
          body: JSON.stringify(fields),
          cache: 'no-store',
        },
      );
      if (!res.ok) throw new Error(`Teacher update failed (${res.status})`);
      const rows = (await res.json()) as unknown;
      return Array.isArray(rows) && rows.length > 0;
    },
  };
}

/** Turn the teacher's own row plus two counts into the facts progress needs. */
export function parseSetupFacts(row: unknown, examCount: number, batchCount: number): SetupFacts {
  const r = (row ?? {}) as Record<string, unknown>;
  return {
    photoUrl: text(r.photo_path),
    bioEn: text(r.bio_en),
    bioHi: text(r.bio_hi),
    examCount,
    youtubeChannelUrl: text(r.youtube_channel_url),
    instagramHandle: text(r.instagram_handle),
    batchCount,
    setupDoneAt: text(r.setup_done_at),
    // 87-alias-teacher-photo-privacy: the photo step is for a real-name page
    // only. An unreadable value stays null, which hides nothing.
    identityMode: isIdentityMode(r.identity_mode) ? r.identity_mode : null,
  };
}

/**
 * The facts for the checklist, or null when they cannot be read (no session,
 * no keys, 0067 not applied, any failure). Null means: show nothing, redirect
 * nowhere.
 */
export async function readSetupFacts(
  session: AuthSession | null,
  fetchImpl: typeof fetch = fetch,
  env: EnvBag = process.env,
): Promise<SetupFacts | null> {
  const found = readSupabaseEnv(env);
  if (!found || !session) return null;
  try {
    const res = await fetchImpl(
      `${found.url}/rest/v1/teachers?select=${selectList('teachers')}&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: found.anonKey,
          authorization: 'Bearer ' + session.accessToken,
          accept: 'application/json',
        },
        cache: 'no-store',
      },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as unknown;
    if (!Array.isArray(body) || body.length === 0) return null;

    const [exams, batches] = await Promise.all([
      readMyExams(session).catch(() => []),
      readMyBatches(session).catch(() => []),
    ]);
    return parseSetupFacts(
      body[0],
      exams.length,
      batches.filter((one) => !one.archivedAt).length,
    );
  } catch {
    return null;
  }
}

export interface PublicChannels {
  youtubeChannelUrl: string | null;
  instagramHandle: string | null;
}

const NO_CHANNELS: PublicChannels = { youtubeChannelUrl: null, instagramHandle: null };

/** Channel fields of one APPROVED teacher (the view hides everyone else). Soft. */
export async function readPublicChannels(
  teacherId: string,
  fetchImpl: typeof fetch = fetch,
  env: EnvBag = process.env,
): Promise<PublicChannels> {
  const found = readSupabaseEnv(env);
  if (!found || !UUID_RE.test(teacherId)) return NO_CHANNELS;
  try {
    const res = await fetchImpl(
      `${found.url}/rest/v1/teachers_public?select=${selectList('teachers_public')}&user_id=eq.${teacherId}&limit=1`,
      {
        method: 'GET',
        headers: { apikey: found.anonKey, authorization: 'Bearer ' + found.anonKey, accept: 'application/json' },
        cache: 'no-store',
      },
    );
    if (!res.ok) return NO_CHANNELS;
    const body = (await res.json()) as unknown;
    if (!Array.isArray(body) || body.length === 0) return NO_CHANNELS;
    const row = body[0] as Record<string, unknown>;
    const yt = text(row.youtube_channel_url);
    const ig = text(row.instagram_handle);
    return {
      // Re-checked on read: a stored value is rendered as an href.
      youtubeChannelUrl: yt !== null && /^https:\/\//.test(yt) ? yt : null,
      instagramHandle: ig !== null && /^[a-z0-9._]{1,30}$/.test(ig) ? ig : null,
    };
  } catch {
    return NO_CHANNELS;
  }
}
