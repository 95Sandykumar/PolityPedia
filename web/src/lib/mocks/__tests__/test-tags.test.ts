/**
 * Issue 49: the kind / subject / topic / marking tags on one test, and the
 * tag fields of a question edit. Pure validation plus the route handler with
 * a fake client: no network, no key.
 */
import { describe, expect, it, vi } from 'vitest';
import { handleSaveMockTestTags } from '../mocks-route';
import { readTestTags, type MockSetsClient, type MockTest } from '../types';
import { readQuestionEdit } from '@/lib/questions/types';

const SUBJECT = 'a6800002-0000-4000-8000-000000000001';
const TOPIC = 'c0000001-0000-4000-8000-00000000000a';
const TEST = 'd0000001-0000-4000-8000-000000000001';
const PAPER = 'e0000001-0000-4000-8000-000000000001';

describe('readTestTags', () => {
  it('a full test with no tag and no override is valid', () => {
    expect(readTestTags({ kind: 'full' })).toEqual({
      kind: 'full',
      subjectId: null,
      topicId: null,
      marksCorrect: null,
      marksWrong: null,
    });
  });

  it('a subject test takes a subject, a topic test a subject and topic', () => {
    expect(readTestTags({ kind: 'subject', subjectId: SUBJECT })?.subjectId).toBe(SUBJECT);
    const topic = readTestTags({ kind: 'topic', subjectId: SUBJECT, topicId: TOPIC });
    expect(topic?.topicId).toBe(TOPIC);
  });

  it('refuses a tag on a full test and a topic on a subject test', () => {
    expect(readTestTags({ kind: 'full', subjectId: SUBJECT })).toBeNull();
    expect(readTestTags({ kind: 'subject', subjectId: SUBJECT, topicId: TOPIC })).toBeNull();
  });

  it('refuses an unknown kind and a non-uuid id', () => {
    expect(readTestTags({ kind: 'chapter' })).toBeNull();
    expect(readTestTags({ kind: 'subject', subjectId: 'nope' })).toBeNull();
    expect(readTestTags(null)).toBeNull();
  });

  it('marks: right above zero, wrong zero or below, null = exam default', () => {
    expect(readTestTags({ kind: 'full', marksCorrect: 2, marksWrong: -0.5 })).toMatchObject({
      marksCorrect: 2,
      marksWrong: -0.5,
    });
    expect(readTestTags({ kind: 'full', marksWrong: 0 })?.marksWrong).toBe(0);
    expect(readTestTags({ kind: 'full', marksCorrect: 0 })).toBeNull();
    expect(readTestTags({ kind: 'full', marksCorrect: -1 })).toBeNull();
    // Never pay for a wrong answer.
    expect(readTestTags({ kind: 'full', marksWrong: 1 })).toBeNull();
    expect(readTestTags({ kind: 'full', marksCorrect: 'two' })).toBeNull();
  });
});

describe('readQuestionEdit tags', () => {
  const base = {
    id: null,
    paperId: PAPER,
    testId: null,
    number: 1,
    stem: 'Which house?',
    options: ['a', 'b', 'c', 'd'],
    correctIdx: 1,
    lang: 'en',
  };

  it('an edit without tag keys leaves the stored tags alone (keys absent)', () => {
    const edit = readQuestionEdit(base);
    expect(edit).not.toBeNull();
    expect('topicId' in (edit as object)).toBe(false);
    expect('subjectId' in (edit as object)).toBe(false);
  });

  it('carries a topic and subject, and null clears one', () => {
    expect(readQuestionEdit({ ...base, topicId: TOPIC, subjectId: SUBJECT })).toMatchObject({
      topicId: TOPIC,
      subjectId: SUBJECT,
    });
    expect(readQuestionEdit({ ...base, topicId: null })).toMatchObject({ topicId: null });
  });

  it('refuses a tag that is not a uuid', () => {
    expect(readQuestionEdit({ ...base, topicId: 'x' })).toBeNull();
  });
});

describe('handleSaveMockTestTags', () => {
  const session = { accessToken: 't', refreshToken: 'r', userId: 'u', expiresAt: 0 } as never;
  const stored: MockTest = {
    id: TEST,
    setId: 's',
    title: 'T',
    position: 1,
    durationMin: 30,
    isFreeSample: false,
    kind: 'subject',
    subjectId: SUBJECT,
  };

  function client(saveTestTags?: MockSetsClient['saveTestTags']): MockSetsClient {
    return {
      isConfigured: () => true,
      saveTestTags,
    } as unknown as MockSetsClient;
  }

  it('saves valid tags and returns the stored test', async () => {
    const save = vi.fn().mockResolvedValue(stored);
    const reply = await handleSaveMockTestTags({
      testId: TEST,
      body: { kind: 'subject', subjectId: SUBJECT },
      session,
      client: client(save),
    });
    expect(reply.status).toBe(200);
    expect(save).toHaveBeenCalledWith(TEST, expect.objectContaining({ kind: 'subject', subjectId: SUBJECT }));
  });

  it('400 for a bad body or id, and the client is never called', async () => {
    const save = vi.fn();
    const bad = await handleSaveMockTestTags({ testId: TEST, body: { kind: 'x' }, session, client: client(save) });
    const badId = await handleSaveMockTestTags({ testId: 'nope', body: { kind: 'full' }, session, client: client(save) });
    expect(bad.status).toBe(400);
    expect(badId.status).toBe(400);
    expect(save).not.toHaveBeenCalled();
  });

  it('a topic the caller may not use answers 400 with one fixed word', async () => {
    const save = vi.fn().mockRejectedValue(Object.assign(new Error('row-level security'), { name: 'MockTestTagRefused' }));
    const reply = await handleSaveMockTestTags({
      testId: TEST,
      body: { kind: 'topic', topicId: TOPIC },
      session,
      client: client(save),
    });
    expect(reply.status).toBe(400);
    expect(JSON.stringify(reply.body)).not.toMatch(/row-level/);
  });

  it('any other failure answers 502 save failed', async () => {
    const reply = await handleSaveMockTestTags({
      testId: TEST,
      body: { kind: 'full' },
      session,
      client: client(vi.fn().mockRejectedValue(new Error('boom'))),
    });
    expect(reply).toEqual({ status: 502, body: { error: 'save failed' } });
  });
});
