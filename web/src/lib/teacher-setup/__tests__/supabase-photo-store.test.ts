/**
 * Issue 46-teacher-setup-checklist: the Supabase photo store.
 * Fake fetch only. Proves the path and owner come from the session user, the
 * caller's own token is used, and a failure carries no response body.
 *
 * The object NAME is random since 87-alias-teacher-photo-privacy, so it is
 * injected here. That ticket's own file proves the randomness and the delete
 * guard.
 */
import { describe, expect, it, vi } from 'vitest';
import { createSupabasePhotoStore } from '../supabase-photo-store';

const UID = '11111111-1111-4111-8111-111111111111';
const OBJ = '22222222-2222-4222-8222-222222222222';
const ENV = { NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' };

function make(fetchImpl: typeof fetch, userId = UID) {
  return createSupabasePhotoStore({
    accessToken: 'user-token',
    userId,
    env: ENV,
    fetchImpl,
    now: () => 42,
    randomId: () => OBJ,
  });
}

describe('supabase photo store', () => {
  it('uploads to the caller folder with the caller token and returns the public url', async () => {
    const f = vi.fn(async () => new Response('', { status: 200 }));
    const url = await make(f as never).upload(new Uint8Array([1, 2, 3]));
    expect(url).toBe(`https://x.supabase.co/storage/v1/object/public/avatars/${UID}/${OBJ}.webp?v=42`);
    const [target, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(target).toBe(`https://x.supabase.co/storage/v1/object/avatars/${UID}/${OBJ}.webp`);
    expect(init.method).toBe('PUT');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer user-token');
  });

  it('throws a fixed message with no response body when the upload fails', async () => {
    const f = vi.fn(async () => new Response('bucket secret', { status: 403 }));
    await expect(make(f as never).upload(new Uint8Array([1]))).rejects.toThrow('Photo upload failed (403)');
  });

  it('setPhotoUrl patches only the caller row and reports whether a row changed', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify([{ user_id: UID }]), { status: 200 }));
    expect(await make(f as never).setPhotoUrl('https://x/y.webp')).toBe(true);
    const [target, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(target).toContain(`user_id=eq.${UID}`);
    expect(JSON.parse(String(init.body))).toEqual({ photo_path: 'https://x/y.webp' });

    const none = vi.fn(async () => new Response('[]', { status: 200 }));
    expect(await make(none as never).setPhotoUrl(null)).toBe(false);
  });

  it('refuses a user id that is not a uuid, so the path cannot climb out', async () => {
    const f = vi.fn();
    await expect(make(f as never, '../other').upload(new Uint8Array([1]))).rejects.toThrow();
    expect(f).not.toHaveBeenCalled();
  });

  it('throws when Supabase is not configured', async () => {
    const store = createSupabasePhotoStore({ accessToken: 't', userId: UID, env: {}, fetchImpl: vi.fn() as never });
    await expect(store.upload(new Uint8Array([1]))).rejects.toThrow('not configured');
  });
});
