/**
 * Issue 46-teacher-setup-checklist: POST and DELETE /api/teacher/photo.
 *
 * "Route test: photo over 2 MB or wrong type refused." The handler is driven
 * directly with a fake store, so no network and no real bucket. The bytes are
 * real WebP headers built by hand, because the handler reads them: the
 * browser's `type` is a claim, the header is the proof.
 *
 * 87-alias-teacher-photo-privacy added `readOwner` (identity gate + the object
 * to replace) and made `remove` take the object to delete. The privacy rules
 * themselves live in `alias-photo-privacy.test.ts`.
 */
import { describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import { handlePhotoDelete, handlePhotoUpload, type PhotoStore } from '../photo-route';

const SESSION = { accessToken: 'tok', refreshToken: 'r', userId: 'u-1' } as unknown as AuthSession;

/** A minimal lossy WebP (RIFF/WEBP/VP8 ) header with the given size, padded. */
function webp(width: number, height: number, total = 400): Uint8Array {
  const b = new Uint8Array(total);
  const put = (at: number, text: string) => [...text].forEach((c, i) => (b[at + i] = c.charCodeAt(0)));
  put(0, 'RIFF');
  new DataView(b.buffer).setUint32(4, total - 8, true);
  put(8, 'WEBP');
  put(12, 'VP8 ');
  new DataView(b.buffer).setUint32(16, total - 20, true);
  b.set([0x10, 0x02, 0x00], 20); // frame tag
  b.set([0x9d, 0x01, 0x2a], 23); // start code
  new DataView(b.buffer).setUint16(26, width, true);
  new DataView(b.buffer).setUint16(28, height, true);
  return b;
}

const STORED = 'https://x.supabase.co/storage/v1/object/public/avatars/u-1/7f3c.webp';

function fakeStore(over: Partial<PhotoStore> = {}): PhotoStore & {
  readOwner: ReturnType<typeof vi.fn>;
  upload: ReturnType<typeof vi.fn>;
  setPhotoUrl: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
} {
  return {
    readOwner: vi.fn(async () => ({ identityMode: 'public', photoUrl: STORED })),
    upload: vi.fn(async () => STORED),
    setPhotoUrl: vi.fn(async () => true),
    remove: vi.fn(async () => undefined),
    ...over,
  } as never;
}

const file = (bytes: Uint8Array, type = 'image/webp') => ({ type, size: bytes.byteLength, bytes });

describe('POST /api/teacher/photo', () => {
  it('stores a 256x256 webp and saves its URL', async () => {
    const store = fakeStore();
    const reply = await handlePhotoUpload({ session: SESSION, file: file(webp(256, 256)), store });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ ok: true });
    expect(store.upload).toHaveBeenCalledTimes(1);
    expect(store.setPhotoUrl).toHaveBeenCalledTimes(1);
    expect(String(store.setPhotoUrl.mock.calls[0][0])).toMatch(/\/avatars\/u-1\/[^/]+\.webp/);
  });

  it('refuses a photo over 2 MB and stores nothing', async () => {
    const store = fakeStore();
    const big = webp(256, 256, 2 * 1024 * 1024 + 1);
    const reply = await handlePhotoUpload({ session: SESSION, file: file(big), store });
    expect(reply.status).toBe(413);
    expect(store.upload).not.toHaveBeenCalled();
  });

  it('refuses the wrong declared type', async () => {
    const store = fakeStore();
    const reply = await handlePhotoUpload({ session: SESSION, file: file(webp(256, 256), 'image/png'), store });
    expect(reply.status).toBe(415);
    expect(store.upload).not.toHaveBeenCalled();
  });

  it('refuses bytes that are not a webp even when the type says webp', async () => {
    const store = fakeStore();
    const png = new Uint8Array(400);
    png.set([0x89, 0x50, 0x4e, 0x47]);
    const reply = await handlePhotoUpload({ session: SESSION, file: file(png), store });
    expect(reply.status).toBe(400);
    expect(store.upload).not.toHaveBeenCalled();
  });

  it('refuses a webp that is not 256x256', async () => {
    const store = fakeStore();
    for (const [w, h] of [
      [512, 512],
      [256, 255],
      [1, 1],
    ]) {
      const reply = await handlePhotoUpload({ session: SESSION, file: file(webp(w, h)), store });
      expect(reply.status).toBe(400);
    }
    expect(store.upload).not.toHaveBeenCalled();
  });

  it('answers 401 with no session and 400 with no file', async () => {
    const store = fakeStore();
    expect((await handlePhotoUpload({ session: null, file: file(webp(256, 256)), store })).status).toBe(401);
    expect((await handlePhotoUpload({ session: SESSION, file: null, store })).status).toBe(400);
    expect(store.upload).not.toHaveBeenCalled();
  });

  it('answers 403 and removes the file when the caller is not a teacher', async () => {
    const store = fakeStore({ setPhotoUrl: vi.fn(async () => false) as never });
    const reply = await handlePhotoUpload({ session: SESSION, file: file(webp(256, 256)), store });
    expect(reply.status).toBe(403);
    expect(store.remove).toHaveBeenCalledTimes(1);
  });

  it('answers 502 with a fixed message when storage throws', async () => {
    const store = fakeStore({
      upload: vi.fn(async () => {
        throw new Error('secret bucket detail');
      }) as never,
    });
    const reply = await handlePhotoUpload({ session: SESSION, file: file(webp(256, 256)), store });
    expect(reply.status).toBe(502);
    expect(JSON.stringify(reply.body)).not.toContain('secret');
  });
});

describe('DELETE /api/teacher/photo', () => {
  it('clears photo_path and removes the file', async () => {
    const store = fakeStore();
    const reply = await handlePhotoDelete({ session: SESSION, store });
    expect(reply.status).toBe(200);
    expect(store.setPhotoUrl).toHaveBeenCalledWith(null);
    expect(store.remove).toHaveBeenCalledTimes(1);
  });

  it('answers 401 with no session', async () => {
    const store = fakeStore();
    expect((await handlePhotoDelete({ session: null, store })).status).toBe(401);
    expect(store.setPhotoUrl).not.toHaveBeenCalled();
  });
});
