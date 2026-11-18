/**
 * Issue 87-alias-teacher-photo-privacy (1117 review M2).
 *
 * Ticket 46 put a teacher photo at the PUBLIC path `avatars/<user_id>/avatar.webp`
 * and `teachers_public` hands out `user_id`. So anyone could build the URL and
 * read an ALIAS teacher's real face, while `teacher-avatar.tsx` promises "the
 * real photo is not even fetchable".
 *
 * Two locks, both proven here:
 *   1. an alias teacher's upload is REFUSED before a byte reaches storage, and
 *      anything already stored for them is scrubbed on that same call;
 *   2. the object name carries a random id, so a past upload cannot be found
 *      from the user id, and the old object is deleted when a photo is replaced.
 *
 * Pure handler + fake fetch. No network, no bucket, no key.
 */
import { describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import { handlePhotoDelete, handlePhotoUpload, type PhotoStore } from '../photo-route';
import { createSupabasePhotoStore } from '../supabase-photo-store';
import { computeSetupProgress, type SetupFacts } from '../progress';
import { parseSetupFacts } from '../supabase-setup';

const SESSION = { accessToken: 'tok', refreshToken: 'r', userId: 'u-1' } as unknown as AuthSession;

/** A minimal lossy WebP (RIFF/WEBP/VP8 ) header of the given size, padded. */
function webp(width = 256, height = 256, total = 400): Uint8Array {
  const b = new Uint8Array(total);
  const put = (at: number, text: string) => [...text].forEach((c, i) => (b[at + i] = c.charCodeAt(0)));
  put(0, 'RIFF');
  new DataView(b.buffer).setUint32(4, total - 8, true);
  put(8, 'WEBP');
  put(12, 'VP8 ');
  new DataView(b.buffer).setUint32(16, total - 20, true);
  b.set([0x10, 0x02, 0x00], 20);
  b.set([0x9d, 0x01, 0x2a], 23);
  new DataView(b.buffer).setUint16(26, width, true);
  new DataView(b.buffer).setUint16(28, height, true);
  return b;
}

const file = (bytes = webp(), type = 'image/webp') => ({ type, size: bytes.byteLength, bytes });

const NEW_URL = 'https://x.supabase.co/storage/v1/object/public/avatars/u-1/7f3c.webp?v=9';
const OLD_URL = 'https://x.supabase.co/storage/v1/object/public/avatars/u-1/0a11.webp?v=1';

function fakeStore(over: Partial<PhotoStore> = {}) {
  return {
    readOwner: vi.fn(async () => ({ identityMode: 'public' as const, photoUrl: null })),
    upload: vi.fn(async () => NEW_URL),
    setPhotoUrl: vi.fn(async () => true),
    remove: vi.fn(async () => undefined),
    ...over,
  } as unknown as PhotoStore & Record<keyof PhotoStore, ReturnType<typeof vi.fn>>;
}

describe('an alias teacher cannot put a photo in the public bucket', () => {
  it('refuses the upload before any byte reaches storage', async () => {
    const store = fakeStore({
      readOwner: vi.fn(async () => ({ identityMode: 'alias' as const, photoUrl: null })) as never,
    });
    const reply = await handlePhotoUpload({ session: SESSION, file: file(), store });

    expect(reply.status).toBe(403);
    expect(store.upload).not.toHaveBeenCalled();
    expect(store.setPhotoUrl).not.toHaveBeenCalled();
    // A machine-readable reason, so the screen can show the Hindi line too.
    expect(reply.body).toMatchObject({ code: 'alias' });
    expect(JSON.stringify(reply.body)).not.toContain('avatars');
  });

  it('scrubs a photo stored before this rule existed, on that same refusal', async () => {
    const store = fakeStore({
      readOwner: vi.fn(async () => ({ identityMode: 'alias' as const, photoUrl: OLD_URL })) as never,
    });
    const reply = await handlePhotoUpload({ session: SESSION, file: file(), store });

    expect(reply.status).toBe(403);
    expect(store.setPhotoUrl).toHaveBeenCalledWith(null);
    expect(store.remove).toHaveBeenCalledWith(OLD_URL);
    expect(store.upload).not.toHaveBeenCalled();
  });

  it('still lets a public-name teacher through', async () => {
    const store = fakeStore();
    const reply = await handlePhotoUpload({ session: SESSION, file: file(), store });
    expect(reply.status).toBe(200);
    expect(store.upload).toHaveBeenCalledTimes(1);
  });

  it('answers 403 for someone with no teacher row, and uploads nothing', async () => {
    const store = fakeStore({ readOwner: vi.fn(async () => null) as never });
    const reply = await handlePhotoUpload({ session: SESSION, file: file(), store });
    expect(reply.status).toBe(403);
    expect(store.upload).not.toHaveBeenCalled();
  });
});

describe('the stored object name cannot be guessed from the user id', () => {
  it('deletes the previous object when a photo is replaced', async () => {
    const store = fakeStore({
      readOwner: vi.fn(async () => ({ identityMode: 'public' as const, photoUrl: OLD_URL })) as never,
    });
    const reply = await handlePhotoUpload({ session: SESSION, file: file(), store });

    expect(reply.status).toBe(200);
    expect(store.setPhotoUrl).toHaveBeenCalledWith(NEW_URL);
    expect(store.remove).toHaveBeenCalledWith(OLD_URL);
    expect(store.remove).not.toHaveBeenCalledWith(NEW_URL);
  });

  it('removes the stored object on DELETE, by its stored name', async () => {
    const store = fakeStore({
      readOwner: vi.fn(async () => ({ identityMode: 'public' as const, photoUrl: OLD_URL })) as never,
    });
    const reply = await handlePhotoDelete({ session: SESSION, store });
    expect(reply.status).toBe(200);
    expect(store.setPhotoUrl).toHaveBeenCalledWith(null);
    expect(store.remove).toHaveBeenCalledWith(OLD_URL);
  });

  const UID = '11111111-1111-4111-8111-111111111111';
  const ENV = { NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' };
  const ids = ['22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'];

  it('names each upload with a random id, never from the user id', async () => {
    const f = vi.fn(async () => new Response('', { status: 200 }));
    let n = 0;
    const store = createSupabasePhotoStore({
      accessToken: 'user-token',
      userId: UID,
      env: ENV,
      fetchImpl: f as never,
      now: () => 42,
      randomId: () => ids[n++],
    });

    const first = await store.upload(new Uint8Array([1]));
    const second = await store.upload(new Uint8Array([2]));

    expect(first).not.toBe(second);
    for (const [url, id] of [
      [first, ids[0]],
      [second, ids[1]],
    ] as const) {
      expect(url).toContain(`/avatars/${UID}/${id}.webp`);
      // The 46-era name was derivable from the user id alone. Never again.
      expect(url).not.toContain('avatar.webp');
    }
    const targets = (f.mock.calls as unknown as string[][]).map((c) => String(c[0]));
    expect(targets[0]).toBe(`https://x.supabase.co/storage/v1/object/avatars/${UID}/${ids[0]}.webp`);
  });

  it('refuses a random id that is not a uuid, so the path cannot climb out', async () => {
    const f = vi.fn();
    const store = createSupabasePhotoStore({
      accessToken: 't',
      userId: UID,
      env: ENV,
      fetchImpl: f as never,
      randomId: () => '../../other/avatar',
    });
    await expect(store.upload(new Uint8Array([1]))).rejects.toThrow();
    expect(f).not.toHaveBeenCalled();
  });

  it('reads identity_mode and the stored photo with the caller own token', async () => {
    const f = vi.fn(
      async () =>
        new Response(JSON.stringify([{ identity_mode: 'alias', photo_path: OLD_URL }]), { status: 200 }),
    );
    const store = createSupabasePhotoStore({
      accessToken: 'user-token',
      userId: UID,
      env: ENV,
      fetchImpl: f as never,
    });
    expect(await store.readOwner()).toEqual({ identityMode: 'alias', photoUrl: OLD_URL });

    const [target, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(target).toContain('identity_mode');
    expect(target).toContain(`user_id=eq.${UID}`);
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer user-token');
  });

  it('deletes only inside the caller own avatars folder', async () => {
    const f = vi.fn(async () => new Response('', { status: 200 }));
    const store = createSupabasePhotoStore({
      accessToken: 't',
      userId: UID,
      env: ENV,
      fetchImpl: f as never,
    });

    await store.remove(`https://x.supabase.co/storage/v1/object/public/avatars/${UID}/abc.webp?v=7`);
    const [target] = f.mock.calls[0] as unknown as [string];
    expect(target).toBe(`https://x.supabase.co/storage/v1/object/avatars/${UID}/abc.webp`);

    f.mockClear();
    // Someone else's folder, or a climb out of it: no request at all.
    await store.remove('https://x.supabase.co/storage/v1/object/public/avatars/other-uid/abc.webp');
    await store.remove(`https://x.supabase.co/storage/v1/object/public/avatars/${UID}/../x.webp`);
    await store.remove('https://evil.example.com/avatars/x.webp');
    expect(f).not.toHaveBeenCalled();
  });
});

describe('the setup checklist for an alias teacher', () => {
  const EMPTY: SetupFacts = {
    photoUrl: null,
    bioEn: null,
    bioHi: null,
    examCount: 0,
    youtubeChannelUrl: null,
    instagramHandle: null,
    batchCount: 0,
    setupDoneAt: null,
  };

  it('hides the photo step, so the checklist can still reach "all done"', () => {
    const alias = computeSetupProgress({ ...EMPTY, identityMode: 'alias' });
    expect(alias.steps.map((s) => s.id)).toEqual(['about', 'exams', 'channels', 'batch']);
    expect(alias.total).toBe(4);

    const done = computeSetupProgress({
      ...EMPTY,
      identityMode: 'alias',
      bioEn: 'b',
      examCount: 1,
      instagramHandle: 'h',
      batchCount: 1,
    });
    expect(done.doneCount).toBe(4);
    expect(done.showCard).toBe(false);
  });

  it('keeps all five steps for a public-name teacher', () => {
    expect(computeSetupProgress({ ...EMPTY, identityMode: 'public' }).total).toBe(5);
    expect(computeSetupProgress(EMPTY).total).toBe(5);
  });

  it('takes the mode from the teacher row, and null from a row without it', () => {
    expect(parseSetupFacts({ identity_mode: 'alias' }, 0, 0).identityMode).toBe('alias');
    expect(parseSetupFacts({ identity_mode: 'public' }, 0, 0).identityMode).toBe('public');
    expect(parseSetupFacts({ identity_mode: 'nonsense' }, 0, 0).identityMode).toBeNull();
    expect(parseSetupFacts({}, 0, 0).identityMode).toBeNull();
  });
});
