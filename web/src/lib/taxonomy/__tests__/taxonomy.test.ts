/**
 * Issue 49: subject and topic helpers, the add-topic route handler and the
 * Supabase client with a fake fetch. No network, no key.
 */
import { describe, expect, it, vi } from 'vitest';
import { createSupabaseTaxonomyClient } from '../supabase-taxonomy-client';
import { handleAddTopic } from '../topics-route';
import { nameOf, readTopicDraft, topicsFor, type TaxonomyClient, type Topic } from '../types';

const SUBJECT = 'a6800002-0000-4000-8000-000000000001';
const USER = 'f0000001-0000-4000-8000-000000000001';
const ENV = { NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' };

const topics: Topic[] = [
  { id: '1', subjectId: SUBJECT, teacherId: USER, nameEn: 'Alpha mine', nameHi: null, position: 1 },
  { id: '2', subjectId: SUBJECT, teacherId: null, nameEn: 'Zeta', nameHi: 'ज़ेटा', position: 2 },
  { id: '3', subjectId: SUBJECT, teacherId: null, nameEn: 'Beta', nameHi: null, position: 1 },
  { id: '4', subjectId: 'other', teacherId: null, nameEn: 'Elsewhere', nameHi: null, position: 1 },
];

describe('helpers', () => {
  it('topicsFor lists one subject, platform topics first, and searches both languages', () => {
    expect(topicsFor(topics, SUBJECT).map((t) => t.id)).toEqual(['3', '2', '1']);
    expect(topicsFor(topics, SUBJECT, 'ज़े').map((t) => t.id)).toEqual(['2']);
    expect(topicsFor(topics, null)).toEqual([]);
  });

  it('nameOf falls back to English when there is no Hindi name', () => {
    expect(nameOf(topics[2], 'hi')).toBe('Beta');
    expect(nameOf(topics[1], 'hi')).toBe('ज़ेटा');
    expect(nameOf(topics[1], 'both')).toBe('Zeta / ज़ेटा');
  });

  it('readTopicDraft trims, collapses spaces and refuses junk', () => {
    expect(readTopicDraft({ subjectId: SUBJECT, nameEn: '  My   topic ' })).toEqual({ subjectId: SUBJECT, nameEn: 'My topic' });
    expect(readTopicDraft({ subjectId: SUBJECT, nameEn: '   ' })).toBeNull();
    expect(readTopicDraft({ subjectId: 'x', nameEn: 'a' })).toBeNull();
    expect(readTopicDraft({ subjectId: SUBJECT, nameEn: 'a'.repeat(121) })).toBeNull();
  });
});

describe('handleAddTopic', () => {
  const session = { accessToken: 't', refreshToken: 'r', userId: USER, expiresAt: 0, role: 'teacher' } as never;
  const stored = topics[0];
  const client = (addTopic: TaxonomyClient['addTopic']): TaxonomyClient =>
    ({ isConfigured: () => true, addTopic }) as unknown as TaxonomyClient;

  it('adds a topic', async () => {
    const reply = await handleAddTopic({ body: { subjectId: SUBJECT, nameEn: 'Alpha mine' }, session, client: client(vi.fn().mockResolvedValue(stored)) });
    expect(reply.status).toBe(200);
  });

  it('401 without a session, 403 for a student, 400 for a bad body', async () => {
    const add = vi.fn();
    expect((await handleAddTopic({ body: {}, session: null, client: client(add) })).status).toBe(401);
    const student = { ...(session as object), role: 'student' } as never;
    expect((await handleAddTopic({ body: { subjectId: SUBJECT, nameEn: 'a' }, session: student, client: client(add) })).status).toBe(403);
    expect((await handleAddTopic({ body: { nameEn: 'a' }, session, client: client(add) })).status).toBe(400);
    expect(add).not.toHaveBeenCalled();
  });

  it('409 for a repeat name, 502 with a fixed message otherwise', async () => {
    const dup = vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'TopicConflict' }));
    expect((await handleAddTopic({ body: { subjectId: SUBJECT, nameEn: 'a' }, session, client: client(dup) })).status).toBe(409);
    const boom = await handleAddTopic({ body: { subjectId: SUBJECT, nameEn: 'a' }, session, client: client(vi.fn().mockRejectedValue(new Error('row-level security'))) });
    expect(boom).toEqual({ status: 502, body: { error: 'save failed' } });
  });
});

describe('createSupabaseTaxonomyClient', () => {
  function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }

  it('lists topics with the caller token and never select=*', async () => {
    const fetchImpl = vi.fn(async () =>
      json([{ id: '2', subject_id: SUBJECT, teacher_id: null, name_en: 'Zeta', name_hi: null, position: 2 }]),
    );
    const client = createSupabaseTaxonomyClient({ accessToken: 'tok', userId: USER, env: ENV, fetchImpl: fetchImpl as unknown as typeof fetch });
    const rows = await client.listTopics([SUBJECT, 'not-a-uuid']);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain('select=*');
    expect(url).toContain(`subject_id=in.(${SUBJECT})`);
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok');
    expect(rows).toHaveLength(1);
  });

  it('a failed read is an empty list, never a crash', async () => {
    const client = createSupabaseTaxonomyClient({ accessToken: 'tok', userId: USER, env: ENV, fetchImpl: (async () => json({}, 500)) as typeof fetch });
    expect(await client.listSubjects(SUBJECT)).toEqual([]);
  });

  it('addTopic sends the owner from the session, not from the draft', async () => {
    const fetchImpl = vi.fn(async () =>
      json([{ id: '1', subject_id: SUBJECT, teacher_id: USER, name_en: 'Mine', name_hi: null, position: 1 }], 201),
    );
    const client = createSupabaseTaxonomyClient({ accessToken: 'tok', userId: USER, env: ENV, fetchImpl: fetchImpl as unknown as typeof fetch });
    const topic = await client.addTopic({ subjectId: SUBJECT, nameEn: 'Mine' });
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(init.body as string)).toEqual({ subject_id: SUBJECT, teacher_id: USER, name_en: 'Mine' });
    expect(topic.teacherId).toBe(USER);
  });

  it('a 409 is a TopicConflict', async () => {
    const client = createSupabaseTaxonomyClient({ accessToken: 'tok', userId: USER, env: ENV, fetchImpl: (async () => json({}, 409)) as typeof fetch });
    await expect(client.addTopic({ subjectId: SUBJECT, nameEn: 'Mine' })).rejects.toMatchObject({ name: 'TopicConflict' });
  });
});
