/**
 * Issue 46-teacher-setup-checklist: the Supabase reads and the own-row writer.
 * Fake fetch only.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  createSupabaseSetupClient,
  parseSetupFacts,
  readPublicChannels,
} from '../supabase-setup';

const UID = '11111111-1111-4111-8111-111111111111';
const ENV = { NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' };

describe('createSupabaseSetupClient', () => {
  it('patches only the session user row with the caller token', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify([{ user_id: UID }]), { status: 200 }));
    const c = createSupabaseSetupClient({ accessToken: 'tok', userId: UID, env: ENV, fetchImpl: f as never });
    expect(await c.updateOwn({ instagram_handle: 'abc' })).toBe(true);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(`user_id=eq.${UID}`);
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok');
    expect(JSON.parse(String(init.body))).toEqual({ instagram_handle: 'abc' });
  });

  it('false when no row changed, throws a fixed message on HTTP error', async () => {
    const none = vi.fn(async () => new Response('[]', { status: 200 }));
    const c1 = createSupabaseSetupClient({ accessToken: 't', userId: UID, env: ENV, fetchImpl: none as never });
    expect(await c1.updateOwn({ setup_done_at: 'x' })).toBe(false);

    const bad = vi.fn(async () => new Response('violates check constraint teachers_x', { status: 400 }));
    const c2 = createSupabaseSetupClient({ accessToken: 't', userId: UID, env: ENV, fetchImpl: bad as never });
    await expect(c2.updateOwn({ setup_done_at: 'x' })).rejects.toThrow('Teacher update failed (400)');
  });

  it('refuses a user id that is not a uuid', async () => {
    const f = vi.fn();
    const c = createSupabaseSetupClient({ accessToken: 't', userId: 'a&b=c', env: ENV, fetchImpl: f as never });
    await expect(c.updateOwn({ setup_done_at: 'x' })).rejects.toThrow();
    expect(f).not.toHaveBeenCalled();
  });
});

describe('parseSetupFacts', () => {
  it('maps a row and treats blanks as null', () => {
    const facts = parseSetupFacts(
      { photo_path: 'https://x/a.webp', bio_en: '  ', bio_hi: null, youtube_channel_url: null, instagram_handle: 'h', setup_done_at: null },
      2,
      0,
    );
    expect(facts).toMatchObject({ photoUrl: 'https://x/a.webp', bioEn: null, instagramHandle: 'h', examCount: 2, batchCount: 0 });
  });
});

describe('readPublicChannels', () => {
  it('returns the two fields of an approved teacher', async () => {
    const f = vi.fn(
      async () =>
        new Response(JSON.stringify([{ youtube_channel_url: 'https://www.youtube.com/@abc', instagram_handle: 'abc' }]), {
          status: 200,
        }),
    );
    expect(await readPublicChannels(UID, f as never, ENV)).toEqual({
      youtubeChannelUrl: 'https://www.youtube.com/@abc',
      instagramHandle: 'abc',
    });
  });

  it('fails soft: HTTP 400 (0067 not applied), a throw, or a bad id give no channels', async () => {
    const empty = { youtubeChannelUrl: null, instagramHandle: null };
    expect(await readPublicChannels(UID, (async () => new Response('', { status: 400 })) as never, ENV)).toEqual(empty);
    expect(await readPublicChannels(UID, (async () => { throw new Error('net'); }) as never, ENV)).toEqual(empty);
    expect(await readPublicChannels('not-a-uuid', vi.fn() as never, ENV)).toEqual(empty);
  });

  it('drops a stored value that is not https or not a handle', async () => {
    const f = vi.fn(
      async () =>
        new Response(JSON.stringify([{ youtube_channel_url: 'javascript:alert(1)', instagram_handle: 'Bad Handle' }]), {
          status: 200,
        }),
    );
    expect(await readPublicChannels(UID, f as never, ENV)).toEqual({ youtubeChannelUrl: null, instagramHandle: null });
  });
});
