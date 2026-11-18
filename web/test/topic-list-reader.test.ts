/**
 * Practise by topic, part 1: the topic list reader
 * (issue 76a-topic-list-reader, no migration of its own).
 *
 * The reader asks PostgREST for the student's own readable questions with the
 * topic, its subject and the parent test and set embedded (`!inner`). Postgres
 * decides the rows: `questions_select_live` + the restrictive paywall
 * `questions_mock_needs_access` (0016), `topics_select_visible` (0068) and
 * `mock_sets_select_live` (0041).
 *
 * This file runs the SAME joins and the SAME shape in real Postgres (PGlite),
 * hands the result to the reader's own `mapTopicCountRows`, and checks the
 * counts. The inner joins below are what `!inner` means: a row whose topic,
 * test or set the student may not read is dropped.
 *
 * Seed with `db.admin` (bypasses RLS), assert with `db.asUser` (every policy
 * is evaluated for real). See web/CLAUDE.md "Database tests".
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mapTopicCountRows } from '@/lib/taxonomy/topic-list';
import { createTestDb, type TestDb } from './db';

const CUET = 'a4000001-0000-4000-8000-000000000002';
const OPTIONS = JSON.stringify(['Lok Sabha', 'Rajya Sabha', 'Both', 'Neither']);
const KEY = 2;

/**
 * The reader's query, as SQL. `json_build_object` builds the nested answer
 * PostgREST sends back for
 * `select=topic_id,topics!inner(...,subjects!inner(...)),mock_tests!inner(archived_at,mock_sets!inner(status,archived_at))`,
 * so the mapper under test sees exactly the shape it sees in production.
 */
const READER_SQL = `
  select json_build_object(
    'topic_id', q.topic_id,
    'topics', json_build_object(
      'id', t.id,
      'subject_id', t.subject_id,
      'teacher_id', t.teacher_id,
      'name_en', t.name_en,
      'name_hi', t.name_hi,
      'position', t.position,
      'subjects', json_build_object(
        'id', s.id,
        'exam_id', s.exam_id,
        'name_en', s.name_en,
        'name_hi', s.name_hi,
        'position', s.position
      )
    ),
    'mock_tests', json_build_object(
      'archived_at', mt.archived_at,
      'mock_sets', json_build_object(
        'status', ms.status,
        'archived_at', ms.archived_at
      )
    )
  ) as row
  from public.questions q
  join public.topics t      on t.id  = q.topic_id
  join public.subjects s    on s.id  = t.subject_id
  join public.mock_tests mt on mt.id = q.test_id
  join public.mock_sets ms  on ms.id = mt.set_id
  where q.status = 'live'
    and q.topic_id is not null
`;

let db: TestDb;
/** Approved. Owns every set below. */
let teacher: string;
/** NOT approved, so nothing of theirs is readable by a student. */
let pending: string;
let student: string;

let subjectOne: string;
let subjectTwo: string;
let parliament: string; // platform topic, subject one
let rights: string; // platform topic, subject one
let diplomacy: string; // platform topic, subject two
let ownTopic: string; // the teacher's PRIVATE topic, subject one

let liveTest: string; // live set, free sample, not archived
let draftTest: string; // set still a draft
let archivedTest: string; // live set the teacher archived
let pendingTest: string; // live set of the unapproved teacher
let archivedSet: string;

beforeAll(async () => {
  db = await createTestDb();
  teacher = await db.createUser();
  pending = await db.createUser();
  student = await db.createUser();
  await db.admin.query(
    `insert into public.teachers (user_id, identity_mode, alias, status)
     values ($1, 'alias', 'Guru', 'approved')`,
    [teacher],
  );
  await db.admin.query(
    `insert into public.teachers (user_id, identity_mode, alias, status)
     values ($1, 'alias', 'Waiting', 'pending')`,
    [pending],
  );
  const subjects = await db.admin.query<{ id: string }>(
    'select id from public.subjects where exam_id = $1 order by position limit 2',
    [CUET],
  );
  subjectOne = subjects.rows[0].id;
  subjectTwo = subjects.rows[1].id;
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.admin.query('delete from public.questions');
  await db.admin.query('delete from public.set_access');
  await db.admin.query('delete from public.mock_tests');
  await db.admin.query('delete from public.mock_sets');
  await db.admin.query('delete from public.topics');

  const topic = async (subject: string, name: string, owner: string | null) =>
    (
      await db.admin.query<{ id: string }>(
        'insert into public.topics (subject_id, teacher_id, name_en, position) values ($1, $2, $3, 1) returning id',
        [subject, owner, name],
      )
    ).rows[0].id;
  parliament = await topic(subjectOne, 'Parliament', null);
  rights = await topic(subjectOne, 'Fundamental Rights', null);
  diplomacy = await topic(subjectTwo, 'Diplomacy', null);
  ownTopic = await topic(subjectOne, 'My own notes', teacher);

  /** A set plus its one test. `free` decides whether the paywall lets a student in. */
  const mk = async (
    owner: string,
    title: string,
    status: 'draft' | 'live',
    free: boolean,
  ): Promise<{ set: string; test: string }> => {
    const set = (
      await db.admin.query<{ id: string }>(
        `insert into public.mock_sets (teacher_id, exam_id, title, price_inr, status)
         values ($1, $2, $3, 299, $4) returning id`,
        [owner, CUET, title, status],
      )
    ).rows[0].id;
    const test = (
      await db.admin.query<{ id: string }>(
        `insert into public.mock_tests (set_id, title, position, duration_min, is_free_sample)
         values ($1, 'Test 1', 1, 90, $2) returning id`,
        [set, free],
      )
    ).rows[0].id;
    return { set, test };
  };

  liveTest = (await mk(teacher, 'Live set', 'live', true)).test;
  draftTest = (await mk(teacher, 'Draft set', 'draft', true)).test;
  const archived = await mk(teacher, 'Archived set', 'live', true);
  archivedTest = archived.test;
  archivedSet = archived.set;
  // Only the owner, the service role and a migration may move archived_at
  // (`archive_guard`, 0041). `db.admin` is the owner, so this stands in for
  // `remove_mock_set()`.
  await db.admin.query('update public.mock_sets set archived_at = now() where id = $1', [
    archivedSet,
  ]);
  pendingTest = (await mk(pending, 'Pending set', 'live', true)).test;
});

/** One live, checked question, written by its own teacher so RLS is honest. */
async function addQuestion(
  owner: string,
  test: string,
  number: number,
  topic: string | null,
  status: 'draft' | 'live' = 'live',
): Promise<void> {
  await db.asUser(owner, async (sql) => {
    await sql.query(
      `insert into public.questions
         (teacher_id, test_id, number, stem, options, correct_idx, checked, status, topic_id)
       values ($1, $2, $3, 'Which house?', $4::jsonb, $5, true, $6, $7)`,
      [owner, test, number, OPTIONS, KEY, status, topic],
    );
  });
}

/** The rows Postgres hands back, in PostgREST shape. RLS has already run. */
async function rawRows(who: string): Promise<unknown[]> {
  return db.asUser(who, async (sql) => {
    const res = await sql.query<{ row: unknown }>(READER_SQL);
    return res.rows.map((one) => one.row);
  });
}

/** Everything the student may practise by topic, through the reader's mapper. */
async function readAsStudent(who: string = student) {
  return mapTopicCountRows(await rawRows(who));
}

describe('topic list reader (76a)', () => {
  it('counts the questions of each readable topic, newest subject order first', async () => {
    await addQuestion(teacher, liveTest, 1, parliament);
    await addQuestion(teacher, liveTest, 2, parliament);
    await addQuestion(teacher, liveTest, 3, rights);
    await addQuestion(teacher, liveTest, 4, diplomacy);
    // No topic at all: counted nowhere, and it must not crash the mapper.
    await addQuestion(teacher, liveTest, 5, null);
    // A draft question is not practise material.
    await addQuestion(teacher, liveTest, 6, rights, 'draft');

    const list = await readAsStudent();

    expect(
      list.map((one) => [one.subject.nameEn, one.topic.nameEn, one.questionCount]),
    ).toEqual([
      // subject position 1 first, then by topic name inside it.
      [expect.any(String), 'Fundamental Rights', 1],
      [expect.any(String), 'Parliament', 2],
      [expect.any(String), 'Diplomacy', 1],
    ]);
    expect(list[0].subject.id).toBe(subjectOne);
    expect(list[2].subject.id).toBe(subjectTwo);
    expect(list[0].topic.subjectId).toBe(subjectOne);
  });

  it('leaves out a topic whose only questions sit in a DRAFT set', async () => {
    await addQuestion(teacher, draftTest, 1, parliament);
    // The student holds access, so the paywall is not what hides this one:
    // the draft SET is unreadable, so the embedded test is empty.
    await db.admin.query(
      `insert into public.set_access (user_id, set_id, source, valid_until)
       select $1, t.set_id, 'admin', 'infinity' from public.mock_tests t where t.id = $2`,
      [student, draftTest],
    );

    // Postgres itself dropped it: the draft set is not readable, so the
    // embedded test is empty and `!inner` takes the question with it.
    expect(await rawRows(student)).toEqual([]);
    expect(await readAsStudent()).toEqual([]);
  });

  it('leaves out a topic whose only questions sit in an ARCHIVED set, even for a buyer', async () => {
    await addQuestion(teacher, archivedTest, 1, parliament);
    await db.admin.query(
      `insert into public.set_access (user_id, set_id, source, valid_until)
       values ($1, $2, 'admin', 'infinity')`,
      [student, archivedSet],
    );

    // `keeps_set()` keeps the archived set visible to the buyer, so Postgres
    // DOES hand the row over. The reader's own rule is what drops it.
    expect(await rawRows(student)).toHaveLength(1);
    expect(await readAsStudent()).toEqual([]);
  });

  it('leaves out a set the student cannot read at all', async () => {
    // An unapproved teacher: `teachers_public` has no row, so neither the set
    // nor its questions are readable.
    await addQuestion(pending, pendingTest, 1, parliament);

    expect(await readAsStudent()).toEqual([]);
  });

  it('leaves out another teacher private topic and keeps it for its owner', async () => {
    await addQuestion(teacher, liveTest, 1, ownTopic);

    expect(await readAsStudent()).toEqual([]);

    const forOwner = await readAsStudent(teacher);
    expect(forOwner.map((one) => [one.topic.nameEn, one.questionCount])).toEqual([
      ['My own notes', 1],
    ]);
    expect(forOwner[0].topic.teacherId).toBe(teacher);
  });

  it('is an empty list when there is nothing to practise', async () => {
    expect(await readAsStudent()).toEqual([]);
  });
});
