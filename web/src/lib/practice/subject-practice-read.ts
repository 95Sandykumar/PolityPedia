/**
 * The topics a student can open from "Practice this subject".
 *
 * Same access rules as the topic list (issue 76a): live questions the student
 * may read, in a live non-archived set. This read also keeps one test and its
 * teacher, because the practice route is `/t/<teacher>/mocks/<test>/play`.
 *
 * A second request reads the caller's own answers so the picker can prefer
 * the topic they missed most recently. Both requests use the student's token.
 * A failed read THROWS; the page catches it and shows the shared error.
 */
import { readSupabaseEnv } from '@/lib/auth/env';
import type { AuthSession } from '@/lib/auth/types';
import { readSubjectRow, readTopicRow } from '@/lib/taxonomy/supabase-taxonomy-client';
import {
  applyAnswerMarks,
  type SubjectPracticeTopic,
  type TopicAnswerMark,
} from '@/lib/practice/subject-practice';

const QUESTIONS = '/rest/v1/questions';
const ANSWERS = '/rest/v1/attempt_answers';

const SUBJECT_COLUMNS = 'id,exam_id,name_en,name_hi,position';
const TOPIC_COLUMNS = 'id,subject_id,teacher_id,name_en,name_hi,position';
const EXAM_COLUMNS = 'id,name_en,name_hi';

export const SUBJECT_PRACTICE_SELECT =
  `topic_id,` +
  `topics!inner(${TOPIC_COLUMNS},subjects!inner(${SUBJECT_COLUMNS},exams!inner(${EXAM_COLUMNS}))),` +
  `mock_tests!inner(id,archived_at,mock_sets!inner(status,archived_at,teacher_id))`;

const ANSWER_SELECT = 'is_correct,answered_at,questions!inner(topic_id)';

export interface SubjectPracticeReadOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

function embedded(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) return (value[0] as Record<string, unknown>) ?? null;
  if (typeof value === 'object' && value !== null) return value as Record<string, unknown>;
  return null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * One row per topic. The first live parent test is the one the sitting opens.
 * Pure, so a test can hand it rows without a network call.
 */
export function mapSubjectPracticeRows(body: unknown): SubjectPracticeTopic[] {
  if (!Array.isArray(body)) return [];
  const byTopic = new Map<string, SubjectPracticeTopic>();

  for (const raw of body as Record<string, unknown>[]) {
    if (!raw || typeof raw !== 'object') continue;
    const test = embedded(raw.mock_tests);
    if (!test || test.archived_at !== null) continue;
    const set = embedded(test.mock_sets);
    if (!set || set.status !== 'live' || set.archived_at !== null) continue;
    const teacherId = text(set.teacher_id);
    const testId = text(test.id);
    if (!teacherId || !testId) continue;

    const topicRaw = embedded(raw.topics);
    const topic = readTopicRow(topicRaw);
    if (!topic) continue;
    const subjectRaw = embedded(topicRaw?.subjects);
    const subject = readSubjectRow(subjectRaw);
    if (!subject || subject.id !== topic.subjectId) continue;
    const exam = embedded(subjectRaw?.exams);
    const examNameEn = text(exam?.name_en);
    if (!exam || !examNameEn) continue;

    const already = byTopic.get(topic.id);
    if (already) {
      already.questionCount += 1;
      continue;
    }
    byTopic.set(topic.id, {
      examId: subject.examId,
      examNameEn,
      examNameHi: text(exam.name_hi),
      subjectId: subject.id,
      subjectNameEn: subject.nameEn,
      subjectNameHi: subject.nameHi,
      subjectPosition: subject.position,
      topicId: topic.id,
      topicNameEn: topic.nameEn,
      topicNameHi: topic.nameHi,
      topicPosition: topic.position,
      questionCount: 1,
      teacherId,
      testId,
      lastMissAt: null,
      touched: false,
    });
  }

  return [...byTopic.values()].sort(
    (a, b) =>
      a.examNameEn.localeCompare(b.examNameEn) ||
      a.subjectPosition - b.subjectPosition ||
      a.subjectNameEn.localeCompare(b.subjectNameEn) ||
      a.topicPosition - b.topicPosition ||
      a.topicNameEn.localeCompare(b.topicNameEn),
  );
}

/** Pure fold of the answers request. A row with no topic is dropped. */
export function mapAnswerMarks(body: unknown): TopicAnswerMark[] {
  if (!Array.isArray(body)) return [];
  const marks: TopicAnswerMark[] = [];
  for (const raw of body as Record<string, unknown>[]) {
    const question = embedded(raw.questions);
    const topicId = text(question?.topic_id);
    const at = text(raw.answered_at);
    if (!topicId || !at || typeof raw.is_correct !== 'boolean') continue;
    marks.push({ topicId, correct: raw.is_correct, at });
  }
  return marks;
}

async function getJson(
  session: AuthSession,
  path: string,
  options: SubjectPracticeReadOptions,
): Promise<unknown> {
  const env = readSupabaseEnv(options.env ?? process.env);
  if (!env) throw new Error('Supabase is not configured');
  const doFetch = options.fetchImpl ?? fetch;
  const res = await doFetch(`${env.url}${path}`, {
    method: 'GET',
    headers: {
      apikey: env.anonKey,
      authorization: 'Bearer ' + session.accessToken,
      accept: 'application/json',
    },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error('subject practice read failed with status ' + res.status);
  return res.json();
}

/** Topics the student may practise, with miss marks. No session is an empty list. */
export async function readSubjectPractice(
  session: AuthSession | null,
  options: SubjectPracticeReadOptions = {},
): Promise<SubjectPracticeTopic[]> {
  if (!session) return [];
  const [questions, answers] = await Promise.all([
    getJson(
      session,
      `${QUESTIONS}?select=${SUBJECT_PRACTICE_SELECT}&status=eq.live&topic_id=not.is.null&limit=20000`,
      options,
    ),
    getJson(
      session,
      `${ANSWERS}?select=${ANSWER_SELECT}&chosen_idx=not.is.null&limit=20000`,
      options,
    ),
  ]);
  return applyAnswerMarks(mapSubjectPracticeRows(questions), mapAnswerMarks(answers));
}
