/**
 * Issue 49-subjects-and-topics: migration 0068.
 *
 * Subjects and topics tag every mock test and question. A teacher's own topic
 * is private to that teacher, a question or test cannot point at another
 * teacher's private topic (trigger), and `score_attempt()` marks with the
 * test's own marks when set, else the exam default.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './db';

let db: TestDb;
let teacherA: string;
let teacherB: string;
let student: string;

const CUET = 'a4000001-0000-4000-8000-000000000002';
const UGC = 'a4000001-0000-4000-8000-000000000001';
const OPTIONS = JSON.stringify(['Lok Sabha', 'Rajya Sabha', 'Both', 'Neither']);
const KEY = 2;

let cuetSubject: string; // a CUET PG subject
let otherSubject: string; // a second CUET PG subject
let platformTopic: string;
let privateTopicA: string;
let setA: string;
let setB: string;
let testA: string;
let testB: string;

beforeAll(async () => {
  db = await createTestDb();
  teacherA = await db.createUser();
  teacherB = await db.createUser();
  student = await db.createUser();
  for (const [id, alias] of [
    [teacherA, 'Guru A'],
    [teacherB, 'Guru B'],
  ]) {
    await db.admin.query(
      `insert into public.teachers (user_id, identity_mode, alias, status)
       values ($1, 'alias', $2, 'approved')`,
      [id, alias],
    );
  }
  const subjects = await db.admin.query<{ id: string }>(
    'select id from public.subjects where exam_id = $1 order by position limit 2',
    [CUET],
  );
  cuetSubject = subjects.rows[0].id;
  otherSubject = subjects.rows[1].id;
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.admin.query('delete from public.attempts');
  await db.admin.query('delete from public.set_access');
  await db.admin.query('delete from public.questions');
  await db.admin.query('delete from public.mock_tests');
  await db.admin.query('delete from public.mock_sets');
  await db.admin.query('delete from public.topics');

  platformTopic = (
    await db.admin.query<{ id: string }>(
      `insert into public.topics (subject_id, teacher_id, name_en) values ($1, null, 'Parliament') returning id`,
      [cuetSubject],
    )
  ).rows[0].id;
  privateTopicA = (
    await db.admin.query<{ id: string }>(
      `insert into public.topics (subject_id, teacher_id, name_en) values ($1, $2, 'My notes topic') returning id`,
      [cuetSubject, teacherA],
    )
  ).rows[0].id;

  const mk = async (teacher: string, title: string) => {
    const set = await db.admin.query<{ id: string }>(
      `insert into public.mock_sets (teacher_id, exam_id, title, price_inr, status)
       values ($1, $2, $3, 299, 'live') returning id`,
      [teacher, CUET, title],
    );
    const test = await db.admin.query<{ id: string }>(
      `insert into public.mock_tests (set_id, title, position, duration_min, is_free_sample)
       values ($1, 'Test 1', 1, 90, true) returning id`,
      [set.rows[0].id],
    );
    return { set: set.rows[0].id, test: test.rows[0].id };
  };
  const a = await mk(teacherA, 'Set A');
  const b = await mk(teacherB, 'Set B');
  setA = a.set;
  testA = a.test;
  setB = b.set;
  testB = b.test;
});

async function addQuestionAs(
  teacher: string,
  test: string,
  number: number,
  topic: string | null,
  subject: string | null = null,
): Promise<string> {
  return db.asUser(teacher, async (sql) => {
    const res = await sql.query<{ id: string }>(
      `insert into public.questions
         (teacher_id, test_id, number, stem, options, correct_idx, checked, status, topic_id, subject_id)
       values ($1, $2, $3, 'Which house?', $4::jsonb, $5, true, 'live', $6, $7)
       returning id`,
      [teacher, test, number, OPTIONS, KEY, topic, subject],
    );
    return res.rows[0].id;
  });
}

describe('subjects and topics visibility', () => {
  it('seeds the UGC NET units and a CUET PG list', async () => {
    const ugc = await db.admin.query('select 1 from public.subjects where exam_id = $1', [UGC]);
    const cuet = await db.admin.query('select 1 from public.subjects where exam_id = $1', [CUET]);
    expect(ugc.rows).toHaveLength(10);
    expect(cuet.rows.length).toBeGreaterThan(0);
  });

  it('every signed-in user reads subjects and platform topics', async () => {
    const seen = await db.asUser(student, async (sql) => {
      const s = await sql.query('select 1 from public.subjects');
      const t = await sql.query<{ id: string }>('select id from public.topics');
      return { subjects: s.rows.length, topics: t.rows.map((r) => r.id) };
    });
    expect(seen.subjects).toBeGreaterThan(0);
    expect(seen.topics).toContain(platformTopic);
  });

  it('a teacher topic is invisible to other teachers and students, visible to its owner', async () => {
    const idsFor = (u: string) =>
      db.asUser(u, async (sql) => {
        const r = await sql.query<{ id: string }>('select id from public.topics');
        return r.rows.map((x) => x.id);
      });
    expect(await idsFor(teacherA)).toContain(privateTopicA);
    expect(await idsFor(teacherB)).not.toContain(privateTopicA);
    expect(await idsFor(student)).not.toContain(privateTopicA);
  });

  it('a teacher adds their own topic but cannot add to the platform list or as another teacher', async () => {
    await db.asUser(teacherB, async (sql) => {
      await sql.query(
        `insert into public.topics (subject_id, teacher_id, name_en) values ($1, $2, 'B topic')`,
        [cuetSubject, teacherB],
      );
    });
    await expect(
      db.asUser(teacherB, (sql) =>
        sql.query(`insert into public.topics (subject_id, teacher_id, name_en) values ($1, null, 'Sneaky')`, [
          cuetSubject,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      db.asUser(teacherB, (sql) =>
        sql.query(`insert into public.topics (subject_id, teacher_id, name_en) values ($1, $2, 'As A')`, [
          cuetSubject,
          teacherA,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('a student cannot add a topic and nobody edits the platform list', async () => {
    await expect(
      db.asUser(student, (sql) =>
        sql.query(`insert into public.topics (subject_id, teacher_id, name_en) values ($1, $2, 'X')`, [
          cuetSubject,
          student,
        ]),
      ),
    ).rejects.toThrow();
    const res = await db.asUser(teacherA, (sql) =>
      sql.query(`update public.topics set name_en = 'Hacked' where id = $1`, [platformTopic]),
    );
    expect(res.affectedRows).toBe(0);
  });
});

describe('the tag guard (trigger)', () => {
  it('a question takes a platform topic and the topic fills in the subject', async () => {
    const id = await addQuestionAs(teacherA, testA, 1, platformTopic);
    const row = await db.admin.query<{ subject_id: string }>('select subject_id from public.questions where id = $1', [id]);
    expect(row.rows[0].subject_id).toBe(cuetSubject);
  });

  it('a question takes its own teacher private topic', async () => {
    await expect(addQuestionAs(teacherA, testA, 1, privateTopicA)).resolves.toBeTruthy();
  });

  it('a question cannot point at another teacher private topic', async () => {
    await expect(addQuestionAs(teacherB, testB, 1, privateTopicA)).rejects.toThrow(/another teacher/);
  });

  it('an update cannot move a question onto another teacher private topic', async () => {
    const id = await addQuestionAs(teacherB, testB, 1, platformTopic);
    await expect(
      db.asUser(teacherB, (sql) => sql.query('update public.questions set topic_id = $1 where id = $2', [privateTopicA, id])),
    ).rejects.toThrow(/another teacher/);
  });

  it('a subject that does not match the topic is refused', async () => {
    await expect(addQuestionAs(teacherA, testA, 1, platformTopic, otherSubject)).rejects.toThrow(/not in that subject/);
  });

  it('a subject alone (no topic) is fine', async () => {
    await expect(addQuestionAs(teacherA, testA, 1, null, otherSubject)).resolves.toBeTruthy();
  });

  it('a mock test cannot be tagged with another teacher private topic', async () => {
    await expect(
      db.admin.query(`update public.mock_tests set kind = 'topic', topic_id = $1 where id = $2`, [privateTopicA, testB]),
    ).rejects.toThrow(/another teacher/);
    await expect(
      db.admin.query(`update public.mock_tests set kind = 'topic', topic_id = $1 where id = $2`, [privateTopicA, testA]),
    ).resolves.toBeTruthy();
  });

  it('a full test carries no tag, and kind is one of three values', async () => {
    await expect(
      db.admin.query(`update public.mock_tests set kind = 'full', subject_id = $1 where id = $2`, [cuetSubject, testA]),
    ).rejects.toThrow();
    await expect(db.admin.query(`update public.mock_tests set kind = 'chapter' where id = $1`, [testA])).rejects.toThrow();
    await expect(
      db.admin.query(`update public.mock_tests set kind = 'subject', subject_id = $1 where id = $2`, [cuetSubject, testA]),
    ).resolves.toBeTruthy();
  });

  it('deleting a topic clears the tags that pointed at it', async () => {
    const id = await addQuestionAs(teacherA, testA, 1, privateTopicA);
    await db.admin.query(`update public.mock_tests set kind = 'topic', topic_id = $1 where id = $2`, [privateTopicA, testA]);
    await db.asUser(teacherA, (sql) => sql.query('delete from public.topics where id = $1', [privateTopicA]));
    const q = await db.admin.query<{ topic_id: string | null }>('select topic_id from public.questions where id = $1', [id]);
    const t = await db.admin.query<{ topic_id: string | null; kind: string }>(
      'select topic_id, kind from public.mock_tests where id = $1',
      [testA],
    );
    expect(q.rows[0].topic_id).toBeNull();
    expect(t.rows[0].topic_id).toBeNull();
    expect(t.rows[0].kind).toBe('topic');
  });

  it('marking overrides must be sane: right above zero, wrong zero or below', async () => {
    await expect(db.admin.query('update public.mock_tests set marks_correct = 0 where id = $1', [testA])).rejects.toThrow();
    await expect(db.admin.query('update public.mock_tests set marks_wrong = 1 where id = $1', [testA])).rejects.toThrow();
    await expect(
      db.admin.query('update public.mock_tests set marks_correct = 1, marks_wrong = 0 where id = $1', [testA]),
    ).resolves.toBeTruthy();
  });
});

describe('score_attempt uses the test override, else the exam default', () => {
  // CUET PG default: +4 right, -1 wrong (0004_exams.sql). One right, one wrong.
  async function sit(): Promise<number> {
    const q1 = await addQuestionAs(teacherA, testA, 1, null);
    const q2 = await addQuestionAs(teacherA, testA, 2, null);
    const attempt = await db.asUser(student, async (sql) => {
      const r = await sql.query<{ id: string }>(
        `insert into public.attempts (user_id, paper_id, test_id, mode, deadline_at)
         values ($1, null, $2, 'exam', now() + interval '90 minutes') returning id`,
        [student, testA],
      );
      return r.rows[0].id;
    });
    await db.asUser(student, async (sql) => {
      await sql.query(`insert into public.attempt_answers (attempt_id, question_id, chosen_idx) values ($1, $2, $3), ($1, $4, $5)`, [
        attempt,
        q1,
        KEY,
        q2,
        0,
      ]);
    });
    return db.asUser(student, async (sql) => {
      const r = await sql.query<{ s: number }>('select public.score_attempt($1) as s', [attempt]);
      return r.rows[0].s;
    });
  }

  async function setOverride(right: number | null, wrong: number | null) {
    await db.admin.query('update public.mock_tests set marks_correct = $1, marks_wrong = $2 where id = $3', [
      right,
      wrong,
      testA,
    ]);
  }

  it('null override: the exam default (+4, -1) applies', async () => {
    await setOverride(null, null);
    expect(await sit()).toBe(3);
  });

  it('a test override replaces both marks', async () => {
    await setOverride(3, -0.5);
    // 3 - 0.5 = 2.5, rounded half away from zero by round(numeric)
    expect(await sit()).toBe(3);
  });

  it('an override of right 2, wrong -1 scores 1', async () => {
    await setOverride(2, -1);
    expect(await sit()).toBe(1);
  });

  it('wrong override of 0 switches negative marking off, right stays the exam default', async () => {
    await setOverride(null, 0);
    expect(await sit()).toBe(4);
  });

  it('right override alone keeps the exam wrong mark', async () => {
    await setOverride(1, null);
    expect(await sit()).toBe(0); // +1 - 1
  });
});
