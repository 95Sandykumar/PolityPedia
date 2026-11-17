/**
 * Server-side PhotoStore over the Supabase Storage and REST APIs
 * (issue 46-teacher-setup-checklist).
 *
 * Plain `fetch`, injectable in tests. Env is read lazily inside each call, so
 * importing this file never breaks a build with no environment variables.
 *
 * Every call carries the SIGNED-IN USER'S own access token, never a service
 * key: the `avatars_*_own_folder` storage policies and `teachers_update_own`
 * are the real gate. The object path and the row owner come from `userId`
 * (the session cookie), never from a request body.
 *
 * Security: tokens are secrets. No console call here, and thrown errors carry
 * a fixed message plus the HTTP status, never a response body.
 */
import { readSupabaseEnv } from '@/lib/auth/env';
import type { PhotoStore } from './photo-route';

export interface SupabasePhotoStoreOptions {
  accessToken: string;
  userId: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** Cache-buster for the public URL. Injectable so tests are exact. */
  now?: () => number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const objectPath = () => `avatars/${options.userId}/avatar.webp`;

  return {
    async upload(bytes) {
      const env = required();
      const res = await doFetch(`${env.url}/storage/v1/object/${objectPath()}`, {
        method: 'PUT',
        headers: headers(env.anonKey, { 'content-type': 'image/webp', 'x-upsert': 'true' }),
        body: bytes as unknown as BodyInit,
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`Photo upload failed (${res.status})`);
      const stamp = (options.now ?? Date.now)();
      return `${env.url}/storage/v1/object/public/${objectPath()}?v=${stamp}`;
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

    async remove() {
      const env = required();
      await doFetch(`${env.url}/storage/v1/object/${objectPath()}`, {
        method: 'DELETE',
        headers: headers(env.anonKey),
        cache: 'no-store',
      });
    },
  };
}
