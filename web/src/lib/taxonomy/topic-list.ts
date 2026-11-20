/**
 * "Practise by topic": the topics a student may practise, with a count
 * (issue 76a-topic-list-reader, walk persona-1 gap 9, persona-2 gap 5).
 *
 * Server only, read only, no migration of its own. ONE request with the
 * student's own access token, so Postgres decides every row:
 *
 *   * `questions_select_live` (0011) plus the restrictive paywall
 *     `questions_mock_needs_access` (0016): a live question of an approved
 *     teacher, in a test the student bought or that is the free sample.
 *   * `topics_select_visible` (0068): the platform list plus the caller's own.
 *     Another teacher's private topic takes its questions with it.
 *   * `mock_sets_select_live` (0041): a draft set is invisible to a student,
 *     and an archived one only stays visible to a buyer (`keeps_set`).
 *
 * `!inner` on every embed is the exclusion rule: a question whose topic, test
 * or set the caller may not read has no embedded row, so PostgREST drops it.
 * The set's `status` and `archived_at` are then checked HERE too, because the
 * two callers RLS still lets through must not see them either: the teacher who
 * owns the draft set, and the buyer who keeps an archived one. The same two
 * lines `free-sample.ts` and `teacher_cards` (0050) use.
 *
 * The count is worked out in this file, not in Postgres: PostgREST has no
 * GROUP BY and this slice adds no view. `maxRows` is the cap on one answer;
 * past it the counts would be short, so the reader asks for one row more than
 * the cap and throws instead of showing a number that is wrong.
 *
 * A failed read THROWS. A student practising a topic with 40 questions must
 * never be shown "0 questions" because a column went missing (issue 54a); the
 * caller wraps this in `readWithProbe` and shows the error state.
 *
 * Supabase and env access is lazy: nothing is read at import time, so the
 * build works with no environment variables (web/CLAUDE.md).
 */
import { readSupabaseEnv } from '@/lib/auth/env';
import type { AuthSession } from '@/lib/auth/types';
import { readSubjectRow, readTopicRow } from './supabase-taxonomy-client';
import type { Subject, Topic } from './types';

const QUESTIONS = '/rest/v1/questions';
const SUBJECT_COLUMNS = 'id,exam_id,name_en,name_hi,position';
const TOPIC_COLUMNS = 'id,subject_id,teacher_id,name_en,name_hi,position';

/** A column list, never `select=*`. Four embeds, every one of them `!inner`. */
export const TOPIC_LIST_SELECT =
  `topic_id,` +
  `topics!inner(${TOPIC_COLUMNS},subjects!inner(${SUBJECT_COLUMNS})),` +
  `mock_tests!inner(archived_at,mock_sets!inner(status,archived_at))`;

/**
 * How many question rows one read may carry. 200 questions a test (F-D2), so
 * this is 100 tests' worth: more than one student's library, well under
 * PostgREST's own `db-max-rows`.
 */
export const TOPIC_LIST_MAX_ROWS = 20_000;

/** One row of the "practise by topic" list. */
export interface TopicWithCount {
  topic: Topic;
  /** The subject the topic sits in, so the list can be grouped. */
  subject: Subject;
  /** How many questions the student may practise under this topic. */
  questionCount: number;
}

/** Injected in tests only. Production passes nothing and the env is read lazily. */
export interface TopicListOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  maxRows?: number;
}

/** A to-one embed is an object; a null parent is `null`. Nothing else is usable. */
function embedded(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) return (value[0] as Record<string, unknown>) ?? null;
  if (typeof value === 'object' && value !== null) return value as Record<string, unknown>;
  return null;
}

/** True when the question's parent test and set are live and not archived. */
function parentIsPractisable(raw: Record<string, unknown>): boolean {
  const test = embedded(raw.mock_tests);
  if (!test || test.archived_at !== null) return false;
  const set = embedded(test.mock_sets);
  if (!set) return false;
  return set.status === 'live' && set.archived_at === null;
}

/**
 * Turn the answer into one row per topic, with its count. Pure, so the
 * database test can hand it real rows out of Postgres.
 */
export function mapTopicCountRows(body: unknown): TopicWithCount[] {
  if (!Array.isArray(body)) return [];

  const byTopic = new Map<string, TopicWithCount>();
  for (const raw of body as Record<string, unknown>[]) {
    if (!raw || typeof raw !== 'object') continue;
    if (!parentIsPractisable(raw)) continue;

    const topicRaw = embedded(raw.topics);
    const topic = readTopicRow(topicRaw);
    if (!topic) continue;
    const subject = readSubjectRow(embedded(topicRaw?.subjects));
    if (!subject || subject.id !== topic.subjectId) continue;

    const already = byTopic.get(topic.id);
    if (already) already.questionCount += 1;
    else byTopic.set(topic.id, { topic, subject, questionCount: 1 });
  }

  return [...byTopic.values()].sort(
    (a, b) =>
      a.subject.position - b.subject.position ||
      a.subject.nameEn.localeCompare(b.subject.nameEn) ||
      a.topic.position - b.topic.position ||
      a.topic.nameEn.localeCompare(b.topic.nameEn),
  );
}

/**
 * The topics the student may practise, with a question count each.
 *
 * No session is an empty list (there is no token to read with, and nothing to
 * read). A missing env or any HTTP error THROWS.
 */
export async function readTopicList(
  session: AuthSession | null,
  options: TopicListOptions = {},
): Promise<TopicWithCount[]> {
  if (!session) return [];

  const env = readSupabaseEnv(options.env ?? process.env);
  if (!env) throw new Error('Supabase is not configured');
  const doFetch = options.fetchImpl ?? fetch;
  const cap = options.maxRows ?? TOPIC_LIST_MAX_ROWS;

  const query = [
    `select=${TOPIC_LIST_SELECT}`,
    'status=eq.live',
    'topic_id=not.is.null',
    // One row over the cap, so a truncated answer is a thrown error and never
    // a count that is quietly too low.
    `limit=${cap + 1}`,
  ].join('&');

  const res = await doFetch(`${env.url}${QUESTIONS}?${query}`, {
    method: 'GET',
    headers: {
      apikey: env.anonKey,
      authorization: 'Bearer ' + session.accessToken,
      accept: 'application/json',
    },
    cache: 'no-store',
  });
  // The status, never the body: a message from PostgREST can name a column.
  if (!res.ok) throw new Error('topic list read failed with status ' + res.status);

  const body = (await res.json()) as unknown;
  if (Array.isArray(body) && body.length > cap) {
    throw new Error('topic list read hit the row cap of ' + cap);
  }
  return mapTopicCountRows(body);
}
