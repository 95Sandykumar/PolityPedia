/**
 * Issue 46-teacher-setup-checklist: POST /api/teacher/setup.
 * Three actions: channels, about, done. Fake client, no network.
 */
import { describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import { handleTeacherSetup, type SetupClient } from '../setup-route';

const SESSION = { accessToken: 't', refreshToken: 'r', userId: 'u-1' } as unknown as AuthSession;
const NOW = '2026-11-17T10:00:00.000Z';

function client(updated = true) {
  return { updateOwn: vi.fn(async () => updated) } as SetupClient & { updateOwn: ReturnType<typeof vi.fn> };
}
const run = (body: unknown, c: SetupClient, session: AuthSession | null = SESSION) =>
  handleTeacherSetup({ body, session, client: c, now: () => NOW });

describe('channels', () => {
  it('normalises and saves both fields', async () => {
    const c = client();
    const reply = await run(
      { action: 'channels', youtube: 'youtube.com/@polityguru/', instagram: '@Polity.Guru' },
      c,
    );
    expect(reply.status).toBe(200);
    expect(c.updateOwn).toHaveBeenCalledWith({
      youtube_channel_url: 'https://youtube.com/@polityguru',
      instagram_handle: 'polity.guru',
    });
    expect(reply.body).toMatchObject({ ok: true, youtube: 'https://youtube.com/@polityguru', instagram: 'polity.guru' });
  });

  it('blank clears a field', async () => {
    const c = client();
    await run({ action: 'channels', youtube: '', instagram: '' }, c);
    expect(c.updateOwn).toHaveBeenCalledWith({ youtube_channel_url: null, instagram_handle: null });
  });

  it('a bad YouTube link is a 400 naming the field, and nothing is saved', async () => {
    const c = client();
    const reply = await run({ action: 'channels', youtube: 'https://example.com/x', instagram: '' }, c);
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ field: 'youtube' });
    expect(c.updateOwn).not.toHaveBeenCalled();
  });

  it('a bad Instagram handle is a 400 naming the field', async () => {
    const c = client();
    const reply = await run({ action: 'channels', youtube: '', instagram: 'no spaces allowed' }, c);
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ field: 'instagram' });
  });

  it('a non-string value is a 400', async () => {
    const c = client();
    expect((await run({ action: 'channels', youtube: 5, instagram: '' }, c)).status).toBe(400);
  });
});

describe('about', () => {
  it('saves trimmed bios', async () => {
    const c = client();
    const reply = await run({ action: 'about', bioEn: '  I teach polity  ', bioHi: '' }, c);
    expect(reply.status).toBe(200);
    expect(c.updateOwn).toHaveBeenCalledWith({ bio_en: 'I teach polity', bio_hi: null });
  });

  it('refuses a bio over 500 characters', async () => {
    const c = client();
    const reply = await run({ action: 'about', bioEn: 'x'.repeat(501), bioHi: '' }, c);
    expect(reply.status).toBe(400);
    expect(c.updateOwn).not.toHaveBeenCalled();
  });
});

describe('done', () => {
  it('sets setup_done_at to now', async () => {
    const c = client();
    const reply = await run({ action: 'done' }, c);
    expect(reply.status).toBe(200);
    expect(c.updateOwn).toHaveBeenCalledWith({ setup_done_at: NOW });
  });
});

describe('guards', () => {
  it('401 with no session', async () => {
    expect((await run({ action: 'done' }, client(), null)).status).toBe(401);
  });
  it('400 for an unknown action or a missing body', async () => {
    expect((await run({ action: 'drop table' }, client())).status).toBe(400);
    expect((await run(null, client())).status).toBe(400);
  });
  it('403 when the caller has no teacher row', async () => {
    expect((await run({ action: 'done' }, client(false))).status).toBe(403);
  });
  it('502 with a fixed message when the database call throws', async () => {
    const c = { updateOwn: vi.fn(async () => { throw new Error('pg: relation secret'); }) };
    const reply = await run({ action: 'done' }, c as never);
    expect(reply.status).toBe(502);
    expect(JSON.stringify(reply.body)).not.toContain('secret');
  });
  it('never takes the owner from the body', async () => {
    const c = client();
    await run({ action: 'done', user_id: 'someone-else', userId: 'x' }, c);
    expect(c.updateOwn).toHaveBeenCalledWith({ setup_done_at: NOW });
  });
});
