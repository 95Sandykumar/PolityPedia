/**
 * The decision logic behind POST and DELETE /api/teacher/photo
 * (issue 46-teacher-setup-checklist, privacy hardened by
 * 87-alias-teacher-photo-privacy).
 *
 * `sharp` is not a dependency and this ticket may not edit package.json, so the
 * resize happens in the browser (a canvas crop to 256x256 webp, see
 * `crop-photo.ts`). The server does not trust that: it checks the size, the
 * declared type, the RIFF/WEBP bytes and the pixel size read from the header.
 * Anything else is refused before a byte reaches storage.
 *
 * WHO the photo belongs to is never in the request. The storage path and the
 * `teachers` row both come from the session (see `supabase-photo-store.ts`),
 * and the bucket policy (storage-setup.sql) only lets a user write under their
 * own uid folder.
 *
 * PRIVACY (87): the `avatars` bucket is PUBLIC, so a stored face is readable by
 * anyone who can build its URL. Two rules keep an alias teacher's real face out
 * of it:
 *   1. only a teacher whose `identity_mode` is `public` may upload at all. An
 *      alias teacher is refused here, and anything already stored for them is
 *      cleared and deleted on that same call (rows written before this rule).
 *   2. the object name is random per upload (`supabase-photo-store.ts`), so a
 *      past upload cannot be found from the `user_id` that `teachers_public`
 *      hands out. The previous object is deleted when a photo is replaced.
 *
 * Replies carry fixed messages, so a bucket or policy name never reaches the
 * browser. The alias refusal adds `code: 'alias'`, the one machine-readable
 * field, so the screen can show its own English AND Hindi line. Nothing here
 * logs: the cookie holds tokens.
 */
import type { AuthSession } from '@/lib/auth/types';
import type { IdentityMode } from '@/lib/teachers/types';

/** The most a stored avatar may weigh. Storage enforces the same cap. */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
export const PHOTO_SIZE_PX = 256;

/** Who is asking, read from their own `teachers` row. */
export interface PhotoOwner {
  identityMode: IdentityMode;
  /** What `teachers.photo_path` holds right now, so the old object can go. */
  photoUrl: string | null;
}

export interface PhotoStore {
  /**
   * The caller's own identity mode and stored photo. Null = no teacher row of
   * theirs. Throws only when the read itself failed.
   */
  readOwner(): Promise<PhotoOwner | null>;
  /** Write `<uid>/<random>.webp`. Returns the public URL (with a cache-buster). */
  upload(bytes: Uint8Array): Promise<string>;
  /** Save (or clear, with null) teachers.photo_path. False = no teacher row of theirs. */
  setPhotoUrl(url: string | null): Promise<boolean>;
  /** Delete one stored object by the URL that was saved for it. Best effort. */
  remove(target: string): Promise<void>;
}

export interface PhotoFile {
  /** The type the browser declared. A claim, checked again below. */
  type: string;
  size: number;
  bytes: Uint8Array;
}

export interface PhotoReply {
  status: number;
  body: { ok: true; photoUrl?: string | null } | { error: string; code?: 'alias' };
}

function fail(status: number, error: string, code?: 'alias'): PhotoReply {
  return { status, body: code ? { error, code } : { error } };
}

function ascii(b: Uint8Array, at: number, text: string): boolean {
  if (b.length < at + text.length) return false;
  for (let i = 0; i < text.length; i += 1) if (b[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

/** Pixel size from a WebP header (lossy, lossless or extended). Null when unreadable. */
export function readWebpSize(b: Uint8Array): { width: number; height: number } | null {
  if (!ascii(b, 0, 'RIFF') || !ascii(b, 8, 'WEBP') || b.length < 30) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);

  if (ascii(b, 12, 'VP8 ')) {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  }
  if (ascii(b, 12, 'VP8L')) {
    if (b[20] !== 0x2f) return null;
    const bits = view.getUint32(21, true);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (ascii(b, 12, 'VP8X')) {
    const w = b[24] | (b[25] << 8) | (b[26] << 16);
    const h = b[27] | (b[28] << 8) | (b[29] << 16);
    return { width: w + 1, height: h + 1 };
  }
  return null;
}

/** Best effort: a failed cleanup must never change the reply the caller gets. */
async function forget(store: PhotoStore, target: string | null): Promise<void> {
  if (target === null) return;
  await store.remove(target).catch(() => undefined);
}

export async function handlePhotoUpload(input: {
  session: AuthSession | null;
  file: PhotoFile | null;
  store: PhotoStore;
}): Promise<PhotoReply> {
  const { session, file, store } = input;
  if (!session) return fail(401, 'Sign in first.');
  if (!file) return fail(400, 'Choose a photo first.');

  if (file.size > MAX_PHOTO_BYTES || file.bytes.byteLength > MAX_PHOTO_BYTES) {
    return fail(413, 'That photo is over 2 MB. Pick a smaller one.');
  }
  if (file.type !== 'image/webp') {
    return fail(415, 'The photo must be a WebP image.');
  }
  const size = readWebpSize(file.bytes);
  if (!size) return fail(400, 'That file is not a valid WebP image.');
  if (size.width !== PHOTO_SIZE_PX || size.height !== PHOTO_SIZE_PX) {
    return fail(400, `The photo must be ${PHOTO_SIZE_PX} by ${PHOTO_SIZE_PX} pixels.`);
  }

  // The identity gate comes BEFORE the upload: a refused face never lands in a
  // public bucket, not even for the moment it takes to roll back.
  let owner: PhotoOwner | null;
  try {
    owner = await store.readOwner();
  } catch {
    return fail(502, 'Could not save the photo. Try again.');
  }
  if (!owner) return fail(403, 'Only a teacher can set a photo.');

  if (owner.identityMode !== 'public') {
    // A row written before this rule: take the face out of the public bucket now.
    if (owner.photoUrl !== null) {
      await store.setPhotoUrl(null).catch(() => false);
      await forget(store, owner.photoUrl);
    }
    return fail(403, 'Your page shows your alias, so a photo cannot be saved.', 'alias');
  }

  let url: string;
  try {
    url = await store.upload(file.bytes);
  } catch {
    return fail(502, 'Could not save the photo. Try again.');
  }

  let saved: boolean;
  try {
    saved = await store.setPhotoUrl(url);
  } catch {
    await forget(store, url);
    return fail(502, 'Could not save the photo. Try again.');
  }
  if (!saved) {
    // Not a teacher: do not leave a file behind that nothing points at.
    await forget(store, url);
    return fail(403, 'Only a teacher can set a photo.');
  }
  // The row points at the new object, so the old one is now unreachable: delete it.
  if (owner.photoUrl !== null && owner.photoUrl !== url) await forget(store, owner.photoUrl);
  return { status: 200, body: { ok: true, photoUrl: url } };
}

export async function handlePhotoDelete(input: {
  session: AuthSession | null;
  store: PhotoStore;
}): Promise<PhotoReply> {
  const { session, store } = input;
  if (!session) return fail(401, 'Sign in first.');
  // Soft: a failed read still lets the row be cleared, which is the part that
  // matters. The object name is only needed to delete the file.
  const owner = await store.readOwner().catch(() => null);
  try {
    const saved = await store.setPhotoUrl(null);
    if (!saved) return fail(403, 'Only a teacher can change a photo.');
    await forget(store, owner?.photoUrl ?? null);
  } catch {
    return fail(502, 'Could not remove the photo. Try again.');
  }
  return { status: 200, body: { ok: true, photoUrl: null } };
}
