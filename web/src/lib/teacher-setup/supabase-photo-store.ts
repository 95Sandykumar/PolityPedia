/**
 * Server-side PhotoStore over the Supabase Storage and REST APIs
 * (issue 46-teacher-setup-checklist, privacy hardened by
 * 87-alias-teacher-photo-privacy).
 *
 * Plain `fetch`, injectable in tests. Env is read lazily inside each call, so
 * importing this file never breaks a build with no environment variables.
 *
 * Every call carries the SIGNED-IN USER'S own access token, never a service
 * key: the `avatars_*_own_folder` storage policies and `teachers_update_own`
 * are the real gate. The object path and the row owner come from `userId`
 * (the session cookie), never from a request body.
 *
 * THE OBJECT NAME IS RANDOM (87). Ticket 46 wrote `<uid>/avatar.webp`, and
 * `teachers_public` publishes `user_id`, so anyone could build the URL of a
 * teacher's face in this PUBLIC bucket. The name is now `<uid>/<uuid>.webp`:
 * the only way to the file is the `photo_path` the row hands out, which
 * `teachers_public` returns for a `public` teacher only. The uuid is checked
 * before it is used, so a name can never climb out of the folder, and `remove`
 * refuses any target outside the caller's own folder.
 *
 * Security: tokens are secrets. No console call here, and thrown errors carry
 * a fixed message plus the HTTP status, never a response body.
 */
import { readSupabaseEnv } from '@/lib/auth/env';
import { isIdentityMode } from '@/lib/teachers/types';
import type { PhotoOwner, PhotoStore } from './photo-route';

export interface SupabasePhotoStoreOptions {
  accessToken: string;
  userId: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** Cache-buster for the public URL. Injectable so tests are exact. */
  now?: () => number;
  /** The random object name. Injectable so tests are exact. Must be a uuid. */
  randomId?: () => string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_MARKER = '/object/public/';

export function createSupabasePhotoStore(options: SupabasePhotoStoreOptions): PhotoStore {
  const doFetch: typeof fetch = (...args) => (options.fetchImpl ?? fetch)(...args);

  function required() {
    const found = readSupabaseEnv(options.env ?? process.env);
    if (!found) throw new Error('Supabase is not configured');
    // A path built from anything but a uuid could climb out of the folder.
    if (!UUID_RE.test(options.userId)) throw new Error('Invalid user');
    return found;
  }

  const headers = (anonKey: string, extra: Record<string, string> = {}) => ({
    apikey: anonKey,
    authorization: 'Bearer ' + options.accessToken,
    ...extra,
  });

  const folder = () => `avatars/${options.userId}/`;

  /** A fresh, unguessable object path. Throws rather than trust a bad id. */
  function newObjectPath(): string {
    const id = (options.randomId ?? (() => crypto.randomUUID()))();
    if (!UUID_RE.test(id)) throw new Error('Invalid photo name');
    return `${folder()}${id}.webp`;
  }

  /**
   * The object path inside a stored value, or null when it is not one file in
   * the caller's own avatars folder. Takes the public URL the app stores, or a
   * bare object path (a row written by ticket 46).
   */
  function ownObjectPath(target: string): string | null {
    const noQuery = target.split('?')[0];
    const at = noQuery.indexOf(PUBLIC_MARKER);
    const path = at === -1 ? noQuery : noQuery.slice(at + PUBLIC_MARKER.length);
    if (!path.startsWith(folder())) return null;
    const name = path.slice(folder().length);
    if (name === '' || name.includes('/') || name.includes('..')) return null;
    return path;
  }

  return {
    async readOwner(): Promise<PhotoOwner | null> {
      const env = required();
      const res = await doFetch(
        `${env.url}/rest/v1/teachers?select=identity_mode,photo_path` +
          `&user_id=eq.${encodeURIComponent(options.userId)}&limit=1`,
        {
          method: 'GET',
          headers: headers(env.anonKey, { accept: 'application/json' }),
          cache: 'no-store',
        },
      );
      if (!res.ok) throw new Error(`Photo owner read failed (${res.status})`);
      const rows = (await res.json()) as unknown;
      if (!Array.isArray(rows) || rows.length === 0) return null;
      const row = (rows[0] ?? {}) as Record<string, unknown>;
      // An unreadable mode fails CLOSED: no mode, no upload.
      if (!isIdentityMode(row.identity_mode)) return null;
      const stored = row.photo_path;
      return {
        identityMode: row.identity_mode,
        photoUrl: typeof stored === 'string' && stored.trim() !== '' ? stored : null,
      };
    },

    async upload(bytes) {
      const env = required();
      const objectPath = newObjectPath();
      const res = await doFetch(`${env.url}/storage/v1/object/${objectPath}`, {
        method: 'PUT',
        headers: headers(env.anonKey, { 'content-type': 'image/webp', 'x-upsert': 'true' }),
        body: bytes as unknown as BodyInit,
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`Photo upload failed (${res.status})`);
      const stamp = (options.now ?? Date.now)();
      return `${env.url}/storage/v1/object/public/${objectPath}?v=${stamp}`;
    },

    async setPhotoUrl(url) {
      const env = required();
      const res = await doFetch(
        `${env.url}/rest/v1/teachers?user_id=eq.${encodeURIComponent(options.userId)}&select=user_id`,
        {
          method: 'PATCH',
          headers: headers(env.anonKey, {
            'content-type': 'application/json',
            prefer: 'return=representation',
          }),
          body: JSON.stringify({ photo_path: url }),
          cache: 'no-store',
        },
      );
      if (!res.ok) throw new Error(`Photo save failed (${res.status})`);
      const rows = (await res.json()) as unknown;
      return Array.isArray(rows) && rows.length > 0;
    },

    async remove(target) {
      const env = required();
      const objectPath = ownObjectPath(target);
      // Not ours: send nothing. A stored value is data, not an instruction.
      if (objectPath === null) return;
      await doFetch(`${env.url}/storage/v1/object/${objectPath}`, {
        method: 'DELETE',
        headers: headers(env.anonKey),
        cache: 'no-store',
      });
    },
  };
}
