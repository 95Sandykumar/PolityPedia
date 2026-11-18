/**
 * The topic list reader over Supabase REST (issue 76a-topic-list-reader).
 *
 * `fetch` is injected, so nothing here touches the network and no real key
 * exists in the suite (web/CLAUDE.md). The rows this file feeds in have the
 * exact shape PGlite produces in `test/topic-list-reader.test.ts`.
 */
import { describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import { mapTopicCountRows, readTopicList } from '../topic-list';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
};

const SESSION = { userId: 'u', accessToken: 'student.token' } as AuthSession;

const SUBJECT = '11111111-1111-4111-8111-111111111111';
const EXAM = '22222222-2222-4222-8222-222222222222';
const TOPIC_A = '33333333-3333-4333-8333-333333333333';
const TOPIC_B = '44444444-4444-4444-8444-444444444444';

function subject(position = 1) {
  return { id: SUBJECT, exam_id: EXAM, name_en: 'Political Theory', name_hi: null, position };
}

function row(
  topicId: string,
  nameEn: string,
  options: {
    setStatus?: string;
    setArchived?: string | null;
    testArchived?: string | null;
    subjectPosition?: number;
    topicPosition?: number;
  } = {},
) {
  return {
    topic_id: topicId,
    topics: {
      id: topicId,
      subject_id: SUBJECT,
      teacher_id: null,
      name_en: nameEn,
      name_hi: null,
      position: options.topicPosition ?? 1,
      subjects: subject(options.subjectPosition ?? 1),
    },
    mock_tests: {
      archived_at: options.testArchived ?? null,
      mock_sets: {
        status: options.setStatus ?? 'live',
        archived_at: options.setArchived ?? null,
      },
    },
  };
}

function answers(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

describe('mapTopicCountRows', () => {
  it('counts one row per question and keeps the topic with its subject', () => {
    const list = mapTopicCountRows([
      row(TOPIC_A, 'Parliament'),
      row(TOPIC_A, 'Parliament'),
      row(TOPIC_B, 'Fundamental Rights'),
    ]);

    expect(list).toEqual([
      {
        topic: {
          id: TOPIC_B,
          subjectId: SUBJECT,
          teacherId: null,
          nameEn: 'Fundamental Rights',
          nameHi: null,
          position: 1,
        },
        subject: {
          id: SUBJECT,
          examId: EXAM,
          nameEn: 'Political Theory',
          nameHi: null,
          position: 1,
        },
        questionCount: 1,
      },
      {
        topic: {
          id: TOPIC_A,
          subjectId: SUBJECT,
          teacherId: null,
          nameEn: 'Parliament',
          nameHi: null,
          position: 1,
        },
        subject: {
          id: SUBJECT,
          examId: EXAM,
          nameEn: 'Political Theory',
          nameHi: null,
          position: 1,
        },
        questionCount: 2,
      },
    ]);
  });

  it('drops a draft set, an archived set and an archived test', () => {
    expect(mapTopicCountRows([row(TOPIC_A, 'Parliament', { setStatus: 'draft' })])).toEqual([]);
    expect(
      mapTopicCountRows([row(TOPIC_A, 'Parliament', { setArchived: '2026-01-01T00:00:00Z' })]),
    ).toEqual([]);
    expect(
      mapTopicCountRows([row(TOPIC_A, 'Parliament', { testArchived: '2026-01-01T00:00:00Z' })]),
    ).toEqual([]);
  });

  it('skips a row with no topic, no subject or no parent, and anything that is not a list', () => {
    expect(mapTopicCountRows([{ topic_id: TOPIC_A, topics: null, mock_tests: null }])).toEqual([]);
    expect(mapTopicCountRows([{ ...row(TOPIC_A, 'x'), mock_tests: null }])).toEqual([]);
    const noSubject = row(TOPIC_A, 'x');
    expect(
      mapTopicCountRows([{ ...noSubject, topics: { ...noSubject.topics, subjects: null } }]),
    ).toEqual([]);
    expect(mapTopicCountRows('nope')).toEqual([]);
    expect(mapTopicCountRows([])).toEqual([]);
  });

  it('sorts by subject position, then topic position, then name', () => {
    const list = mapTopicCountRows([
      row(TOPIC_A, 'Zebra', { subjectPosition: 2, topicPosition: 1 }),
      row(TOPIC_B, 'Alpha', { subjectPosition: 1, topicPosition: 9 }),
    ]);
    expect(list.map((one) => one.topic.nameEn)).toEqual(['Alpha', 'Zebra']);
  });
});

describe('readTopicList', () => {
  it('reads with the student own token and asks for the embedded topic, subject, test and set', async () => {
    const fetchImpl = answers([row(TOPIC_A, 'Parliament')]);

    const list = await readTopicList(SESSION, { env: ENV, fetchImpl });

    expect(list).toHaveLength(1);
    expect(list[0].questionCount).toBe(1);

    const call = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    const url = String(call[0]);
    expect(url).toContain('https://project.supabase.co/rest/v1/questions?');
    // `!inner` is the whole exclusion rule: an unreadable topic, test or set
    // takes its question with it.
    expect(url).toContain('topics!inner');
    expect(url).toContain('subjects!inner');
    expect(url).toContain('mock_tests!inner');
    expect(url).toContain('mock_sets!inner');
    expect(url).toContain('status=eq.live');
    expect(url).toContain('topic_id=not.is.null');
    expect(url).not.toContain('select=*');

    const headers = (call[1] as RequestInit).headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer student.token');
    expect(headers.apikey).toBe('anon-key');
  });

  it('is an empty list with no session, and never calls fetch', async () => {
    const fetchImpl = answers([]);
    expect(await readTopicList(null, { env: ENV, fetchImpl })).toEqual([]);
    expect(fetchImpl as unknown as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it('is an empty list when the student has nothing to practise', async () => {
    expect(await readTopicList(SESSION, { env: ENV, fetchImpl: answers([]) })).toEqual([]);
  });

  it('THROWS on an HTTP error, so a broken read is never shown as an empty list', async () => {
    await expect(
      readTopicList(SESSION, { env: ENV, fetchImpl: answers({ message: 'boom' }, 500) }),
    ).rejects.toThrow(/500/);
  });

  it('throws when Supabase is not configured', async () => {
    await expect(readTopicList(SESSION, { env: {}, fetchImpl: answers([]) })).rejects.toThrow(
      /not configured/,
    );
  });
});
