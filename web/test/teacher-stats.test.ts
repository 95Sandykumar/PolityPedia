/**
 * Teacher analytics, slice 1 of 3 (issue 53a-teacher-stats-views, migration
 * 0071_teacher_stats.sql). design.md section 4, row `0048_teacher_stats`:
 *
 *   "Views: `teacher_follower_counts`, `batch_activity_7d`,
 *    `batch_topic_accuracy`, `batch_not_attempted`. Owner-only via
 *    security_barrier + `owns_batch()`."
 *
 * The promise 0013_attempts.sql made, and 0020_batch_reports.sql kept, holds
 * here too: an attempt is the student's score, so a teacher reads a NUMBER
 * ABOUT their own batch through an owner-rights view and never an attempts
 * row. Every view carries its own `= auth.uid()` filter, so "my batch only"
 * is a fact in Postgres and not a filter a route could forget.
 *
 * What this file proves:
 *   1. a teacher cannot read another teacher's batch stats or follower counts,
 *   2. the topic-accuracy math on a fixture that is worked out by hand,
 *   3. the not-attempted list excludes a member who submitted,
 *   4. both 7-day windows at the boundary (inside at 6d 23h, out at 7d 1h).
 *
 * Seed with `db.admin` (bypasses RLS and the 0031 server-owns-score trigger,
 * which returns early for any role that is not `anon` / `authenticated`),
 * assert with `db.asUser` (Postgres evaluates every policy and every view's
 * rights for real).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './db';

let db: TestDb;

/** Approved teacher. Owns batch A, set A and the tests under report. */
let teacherA: string;
/** A second approved teacher, so "my numbers" can be told from "a teacher's". */
let teacherB: string;
/** Two students in batch A. */
let studentOne: string;
let studentTwo: string;
/** A student in teacher B's batch only. */
let outsider: string;

/** UGC NET, from the 0004 seed. */
const NET = 'a4000001-0000-4000-8000-000000000001';
const OPTIONS = JSON.stringify(['Lok Sabha', 'Rajya Sabha', 'Both', 'Neither']);

/** A platform subject of UGC NET, and two platform topics under it. */
let subject: string;
let topicOne: string;
let topicTwo: string;

let setA: string;
let setB: string;
let testA1: string;
let testA2: string;
let testB1: string;

/** Four questions on testA1 tagged topic one, one tagged topic two. */
let qOne: string;
let qTwo: string;
let qThree: string;
let qFour: string;
let qFive: string;
/** One question on teacher B's test, tagged topic one as well. */
let qB: string;

let batchA: string;
let batchB: string;

async function insertSet(teacher: string, title: string): Promise<string> {
  const res = await db.admin.query<{ id: string }>(
    `insert into public.mock_sets (teacher_id, exam_id, title, price_inr, status)
     values ($1, $2, $3, 399, 'live')
     returning id`,
    [teacher, NET, title],
  );
  return res.rows[0].id;
}

async function insertTest(setId: string, title: string, position: number): Promise<string> {
  const res = await db.admin.query<{ id: string }>(
    `insert into public.mock_tests (set_id, title, position, duration_min, is_free_sample)
     values ($1, $2, $3, 90, false)
     returning id`,
    [setId, title, position],
  );
  return res.rows[0].id;
}

async function insertQuestion(
  teacher: string,
  testId: string,
  number: number,
  topicId: string,
): Promise<string> {
  const res = await db.admin.query<{ id: string }>(
    `insert into public.questions
       (teacher_id, test_id, number, stem, options, correct_idx, checked, status, topic_id)
     values ($1, $2, $3, 'Which house?', $4::jsonb, 2, true, 'live', $5)
     returning id`,
    [teacher, testId, number, OPTIONS, topicId],
  );
  return res.rows[0].id;
}

/** A batch, made the way the teacher screen makes one: through RLS. */
function createBatch(teacher: string, name: string): Promise<{ id: string; code: string }> {
  return db.asUser(teacher, async (sql) => {
    const res = await sql.query<{ id: string; join_code: string }>(
      `insert into public.batches (teacher_id, name)
       values ($1, $2)
       returning id, join_code`,
      [teacher, name],
    );
    return { id: res.rows[0].id, code: res.rows[0].join_code };
  });
}

function addSet(teacher: string, batchId: string, setId: string): Promise<void> {
  return db.asUser(teacher, async (sql) => {
    await sql.query('insert into public.batch_sets (batch_id, set_id) values ($1, $2)', [
      batchId,
      setId,
    ]);
  });
}

function join(userId: string, code: string): Promise<string> {
  return db.asUser(userId, async (sql) => {
    const res = await sql.query<{ joined: string }>('select public.join_batch($1) as joined', [
      code,
    ]);
    return res.rows[0].joined;
  });
}

/**
 * One sitting. `startedAt` and `submittedAt` are SQL expressions, not literals,
 * so a test can say `now() - interval '7 days' - interval '1 hour'` and mean
 * it against the same clock the view reads.
 */
async function sit(
  userId: string,
  testId: string,
  options: { score?: number | null; startedAt?: string; submittedAt?: string | null } = {},
): Promise<string> {
  const started = options.startedAt ?? 'now()';
  const submitted = options.submittedAt === undefined ? 'now()' : (options.submittedAt ?? 'null');
  const res = await db.admin.query<{ id: string }>(
    `insert into public.attempts (user_id, paper_id, test_id, mode, started_at, submitted_at, score)
     values ($1, null, $2, 'exam', ${started}, ${submitted}, $3)
     returning id`,
    [userId, testId, options.score ?? null],
  );
  return res.rows[0].id;
}

/** One answer on a sitting. A null `chosenIdx` is marked for later, not answered. */
async function answer(
  attemptId: string,
  questionId: string,
  chosenIdx: number | null,
  isCorrect: boolean | null,
): Promise<void> {
  await db.admin.query(
    `insert into public.attempt_answers (attempt_id, question_id, chosen_idx, is_correct)
     values ($1, $2, $3, $4)`,
    [attemptId, questionId, chosenIdx, isCorrect],
  );
}

/** A follow row with a created_at the test controls, written past RLS. */
async function follow(student: string, teacher: string, createdAt = 'now()'): Promise<void> {
  await db.admin.query(
    `insert into public.follows (user_id, teacher_id, created_at)
     values ($1, $2, ${createdAt})`,
    [student, teacher],
  );
}

interface FollowerRow {
  teacher_id: string;
  followers: number;
  followers_7d_ago: number;
  gained_7d: number;
}

interface ActivityRow {
  batch_id: string;
  members: number;
  active_7d: number;
  attempts_7d: number;
}

interface AccuracyRow {
  batch_id: string;
  topic_id: string;
  subject_id: string;
  topic_name: string;
  answers: number;
  right_answers: number;
  percent_right: number;
}

interface NotAttemptedRow {
  batch_id: string;
  test_id: string;
  user_id: string;
}

function readFollowers(caller: string): Promise<FollowerRow[]> {
  return db.asUser(caller, async (sql) => {
    const res = await sql.query<FollowerRow>('select * from public.teacher_follower_counts');
    return res.rows;
  });
}

function readActivity(caller: string, batchId?: string): Promise<ActivityRow[]> {
  return db.asUser(caller, async (sql) => {
    const res = batchId
      ? await sql.query<ActivityRow>('select * from public.batch_activity_7d where batch_id = $1', [
          batchId,
        ])
      : await sql.query<ActivityRow>('select * from public.batch_activity_7d order by batch_id');
    return res.rows;
  });
}

function readAccuracy(caller: string, batchId?: string): Promise<AccuracyRow[]> {
  return db.asUser(caller, async (sql) => {
    const res = batchId
      ? await sql.query<AccuracyRow>(
          `select * from public.batch_topic_accuracy
           where batch_id = $1
           order by topic_name`,
          [batchId],
        )
      : await sql.query<AccuracyRow>(
          'select * from public.batch_topic_accuracy order by topic_name',
        );
    return res.rows;
  });
}

function readNotAttempted(caller: string, batchId?: string): Promise<NotAttemptedRow[]> {
  return db.asUser(caller, async (sql) => {
    const res = batchId
      ? await sql.query<NotAttemptedRow>(
          `select * from public.batch_not_attempted
           where batch_id = $1
           order by test_id, user_id`,
          [batchId],
        )
      : await sql.query<NotAttemptedRow>('select * from public.batch_not_attempted');
    return res.rows;
  });
}

beforeAll(async () => {
  db = await createTestDb();

  teacherA = await db.createUser();
  teacherB = await db.createUser();
  studentOne = await db.createUser();
  studentTwo = await db.createUser();
  outsider = await db.createUser();

  for (const teacher of [teacherA, teacherB]) {
    await db.admin.query(
      `insert into public.teachers (user_id, identity_mode, alias, status)
       values ($1, 'alias', 'Polity Guru', 'approved')`,
      [teacher],
    );
  }

  subject = (
    await db.admin.query<{ id: string }>(
      'select id from public.subjects where exam_id = $1 order by position limit 1',
      [NET],
    )
  ).rows[0].id;
});

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.admin.query('delete from public.follows');
  await db.admin.query('delete from public.attempts');
  await db.admin.query('delete from public.batches');
  await db.admin.query('delete from public.set_access');
  await db.admin.query('delete from public.questions');
  await db.admin.query('delete from public.mock_tests');
  await db.admin.query('delete from public.mock_sets');
  await db.admin.query('delete from public.topics');

  topicOne = (
    await db.admin.query<{ id: string }>(
      `insert into public.topics (subject_id, teacher_id, name_en, position)
       values ($1, null, 'Parliament', 1) returning id`,
      [subject],
    )
  ).rows[0].id;
  topicTwo = (
    await db.admin.query<{ id: string }>(
      `insert into public.topics (subject_id, teacher_id, name_en, position)
       values ($1, null, 'Zila Panchayat', 2) returning id`,
      [subject],
    )
  ).rows[0].id;

  setA = await insertSet(teacherA, 'Full length set 1');
  setB = await insertSet(teacherB, 'Full length set 1');
  testA1 = await insertTest(setA, 'Test 1', 1);
  testA2 = await insertTest(setA, 'Test 2', 2);
  testB1 = await insertTest(setB, 'Test 1', 1);

  qOne = await insertQuestion(teacherA, testA1, 1, topicOne);
  qTwo = await insertQuestion(teacherA, testA1, 2, topicOne);
  qThree = await insertQuestion(teacherA, testA1, 3, topicOne);
  qFour = await insertQuestion(teacherA, testA1, 4, topicOne);
  qFive = await insertQuestion(teacherA, testA1, 5, topicTwo);
  qB = await insertQuestion(teacherB, testB1, 1, topicOne);

  const a = await createBatch(teacherA, 'Morning batch');
  const b = await createBatch(teacherB, 'Evening batch');
  batchA = a.id;
  batchB = b.id;

  await addSet(teacherA, batchA, setA);
  await addSet(teacherB, batchB, setB);

  await join(studentOne, a.code);
  await join(studentTwo, a.code);
  await join(outsider, b.code);
});

const VIEWS = [
  'teacher_follower_counts',
  'batch_activity_7d',
  'batch_topic_accuracy',
  'batch_not_attempted',
] as const;

describe('0071_teacher_stats.sql', () => {
  it('is applied by the harness', () => {
    expect(db.migrations).toContain('0071_teacher_stats.sql');
  });

  it('leaves every stats view read only, so a join cannot be written through', async () => {
    for (const view of VIEWS) {
      const res = await db.admin.query<{ privilege_type: string }>(
        `select distinct privilege_type
         from information_schema.role_table_grants
         where table_schema = 'public'
           and table_name = $1
           and grantee = 'authenticated'
         order by privilege_type`,
        [view],
      );
      expect(res.rows.map((row) => row.privilege_type)).toEqual(['SELECT']);
    }
  });

  it('refuses a visitor who is not signed in outright', async () => {
    for (const view of VIEWS) {
      await expect(
        db.asAnon(async (sql) => {
          await sql.query(`select * from public.${view}`);
        }),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it('does NOT widen the attempts policies: a teacher still reads no attempt row', async () => {
    await sit(studentOne, testA1, { score: 120 });

    const seen = await db.asUser(teacherA, async (sql) => {
      const res = await sql.query<{ n: number }>('select count(*)::int as n from public.attempts');
      return res.rows[0].n;
    });
    expect(seen).toBe(0);
  });

  it('indexes attempts by (test_id, user_id), the way these views read it', async () => {
    const res = await db.admin.query<{ indexdef: string }>(
      `select indexdef from pg_indexes
       where schemaname = 'public'
         and tablename = 'attempts'
         and indexname = 'attempts_test_user_idx'`,
    );
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].indexdef).toMatch(/\(test_id, user_id\)/);
  });
});

describe('teacher_follower_counts', () => {
  it('counts a teacher own followers and the 7-day gain', async () => {
    await follow(studentOne, teacherA, `now() - interval '2 days'`);
    await follow(studentTwo, teacherA, `now() - interval '40 days'`);
    await follow(outsider, teacherB);

    expect(await readFollowers(teacherA)).toEqual([
      { teacher_id: teacherA, followers: 2, followers_7d_ago: 1, gained_7d: 1 },
    ]);
  });

  it('reports zero for a teacher nobody follows yet', async () => {
    expect(await readFollowers(teacherA)).toEqual([
      { teacher_id: teacherA, followers: 0, followers_7d_ago: 0, gained_7d: 0 },
    ]);
  });

  it('holds the 7-day window at the boundary', async () => {
    await follow(studentOne, teacherA, `now() - interval '6 days' - interval '23 hours'`);
    await follow(studentTwo, teacherA, `now() - interval '7 days' - interval '1 hour'`);

    const rows = await readFollowers(teacherA);
    expect(rows[0].followers).toBe(2);
    expect(rows[0].gained_7d).toBe(1);
    expect(rows[0].followers_7d_ago).toBe(1);
  });

  it('never shows teacher A the count of teacher B', async () => {
    await follow(studentOne, teacherB);
    await follow(studentTwo, teacherB);

    const rows = await readFollowers(teacherA);
    expect(rows.every((row) => row.teacher_id === teacherA)).toBe(true);
    expect(rows[0].followers).toBe(0);

    expect(await readFollowers(teacherB)).toEqual([
      { teacher_id: teacherB, followers: 2, followers_7d_ago: 0, gained_7d: 2 },
    ]);
  });

  it('gives a student no row at all, not even their own follow list', async () => {
    await follow(studentOne, teacherA);
    expect(await readFollowers(studentOne)).toEqual([]);
  });
});

describe('batch_activity_7d', () => {
  it('counts members, members active in 7 days and attempts in 7 days', async () => {
    await sit(studentOne, testA1, { score: 120, startedAt: `now() - interval '1 day'` });
    await sit(studentOne, testA2, { score: 96, startedAt: `now() - interval '2 days'` });
    await sit(studentTwo, testA1, { score: 64, startedAt: `now() - interval '3 days'` });

    expect(await readActivity(teacherA, batchA)).toEqual([
      { batch_id: batchA, members: 2, active_7d: 2, attempts_7d: 3 },
    ]);
  });

  it('counts an open sitting as activity: starting the test is the signal', async () => {
    await sit(studentOne, testA1, { submittedAt: null });

    expect(await readActivity(teacherA, batchA)).toEqual([
      { batch_id: batchA, members: 2, active_7d: 1, attempts_7d: 1 },
    ]);
  });

  it('holds the 7-day window at the boundary', async () => {
    await sit(studentOne, testA1, {
      score: 10,
      startedAt: `now() - interval '6 days' - interval '23 hours'`,
    });
    await sit(studentTwo, testA1, {
      score: 10,
      startedAt: `now() - interval '7 days' - interval '1 hour'`,
    });

    expect(await readActivity(teacherA, batchA)).toEqual([
      { batch_id: batchA, members: 2, active_7d: 1, attempts_7d: 1 },
    ]);
  });

  it('shows an empty batch as zero rather than hiding it', async () => {
    const empty = await createBatch(teacherA, 'Nobody yet');
    expect(await readActivity(teacherA, empty.id)).toEqual([
      { batch_id: empty.id, members: 0, active_7d: 0, attempts_7d: 0 },
    ]);
  });

  it('ignores a member sitting on ANOTHER teacher test', async () => {
    await sit(studentOne, testB1, { score: 180 });

    expect(await readActivity(teacherA, batchA)).toEqual([
      { batch_id: batchA, members: 2, active_7d: 0, attempts_7d: 0 },
    ]);
  });

  it('shows teacher B nothing of batch A', async () => {
    await sit(studentOne, testA1, { score: 120 });

    expect(await readActivity(teacherB, batchA)).toEqual([]);
    const everything = await readActivity(teacherB);
    expect(everything.map((row) => row.batch_id)).toEqual([batchB]);
  });

  it('gives a student no row, not even for their own batch', async () => {
    await sit(studentOne, testA1, { score: 120 });
    expect(await readActivity(studentOne, batchA)).toEqual([]);
    expect(await readActivity(studentOne)).toEqual([]);
  });
});

describe('batch_topic_accuracy', () => {
  /**
   * The fixture, worked out by hand:
   *   topic one ("Parliament")      student one: right, right, wrong, unanswered
   *                                 student two: wrong, right
   *     -> 5 answers, 3 right, 60 percent (the unanswered row is not an answer)
   *   topic two ("Zila Panchayat")  student one: right
   *     -> 1 answer, 1 right, 100 percent
   */
  async function seedAnswers(): Promise<void> {
    const one = await sit(studentOne, testA1, { score: 7 });
    await answer(one, qOne, 2, true);
    await answer(one, qTwo, 2, true);
    await answer(one, qThree, 0, false);
    await answer(one, qFour, null, null);
    await answer(one, qFive, 2, true);

    const two = await sit(studentTwo, testA1, { score: 1 });
    await answer(two, qOne, 1, false);
    await answer(two, qTwo, 2, true);
  }

  it('works out answers, right answers and percent right per topic', async () => {
    await seedAnswers();

    const rows = await readAccuracy(teacherA, batchA);
    expect(
      rows.map((row) => ({
        topic: row.topic_name,
        topic_id: row.topic_id,
        subject_id: row.subject_id,
        answers: row.answers,
        right: row.right_answers,
        percent: row.percent_right,
      })),
    ).toEqual([
      {
        topic: 'Parliament',
        topic_id: topicOne,
        subject_id: subject,
        answers: 5,
        right: 3,
        percent: 60,
      },
      {
        topic: 'Zila Panchayat',
        topic_id: topicTwo,
        subject_id: subject,
        answers: 1,
        right: 1,
        percent: 100,
      },
    ]);
  });

  it('leaves an open sitting out: a score needs a submit', async () => {
    const open = await sit(studentOne, testA1, { submittedAt: null });
    await answer(open, qOne, 0, false);
    await answer(open, qTwo, 0, false);

    expect(await readAccuracy(teacherA, batchA)).toEqual([]);
  });

  it('ignores answers on ANOTHER teacher test, even for a batch A member', async () => {
    const elsewhere = await sit(studentOne, testB1, { score: 4 });
    await answer(elsewhere, qB, 2, true);

    expect(await readAccuracy(teacherA, batchA)).toEqual([]);
  });

  it('loses a removed student answers with the student', async () => {
    await seedAnswers();
    expect(await readAccuracy(teacherA, batchA)).toHaveLength(2);

    await db.asUser(teacherA, async (sql) => {
      await sql.query('delete from public.batch_members where batch_id = $1 and user_id = $2', [
        batchA,
        studentTwo,
      ]);
    });

    const rows = await readAccuracy(teacherA, batchA);
    expect(rows[0].answers).toBe(3);
    expect(rows[0].right_answers).toBe(2);
    expect(rows[0].percent_right).toBe(67);
  });

  it('shows teacher B nothing of batch A, and a student nothing at all', async () => {
    await seedAnswers();

    expect(await readAccuracy(teacherB, batchA)).toEqual([]);
    expect(await readAccuracy(teacherB)).toEqual([]);
    expect(await readAccuracy(studentOne, batchA)).toEqual([]);
  });
});

describe('batch_not_attempted', () => {
  it('lists every member with no submitted sitting on each test the batch gets', async () => {
    const rows = await readNotAttempted(teacherA, batchA);
    const pairs = rows
      .map((row) => `${row.test_id === testA1 ? 'T1' : 'T2'}:${row.user_id}`)
      .sort();
    expect(pairs).toEqual(
      [`T1:${studentOne}`, `T1:${studentTwo}`, `T2:${studentOne}`, `T2:${studentTwo}`].sort(),
    );
  });

  it('drops a member who submitted that test, and keeps them on the other one', async () => {
    await sit(studentOne, testA1, { score: 120 });

    const rows = await readNotAttempted(teacherA, batchA);
    const forTestA1 = rows.filter((row) => row.test_id === testA1).map((row) => row.user_id);
    const forTestA2 = rows
      .filter((row) => row.test_id === testA2)
      .map((row) => row.user_id)
      .sort();

    expect(forTestA1).toEqual([studentTwo]);
    expect(forTestA2).toEqual([studentOne, studentTwo].sort());
  });

  it('keeps a member whose sitting is still open: an open sitting is not a submit', async () => {
    await sit(studentOne, testA1, { submittedAt: null });

    const forTestA1 = (await readNotAttempted(teacherA, batchA))
      .filter((row) => row.test_id === testA1)
      .map((row) => row.user_id)
      .sort();
    expect(forTestA1).toEqual([studentOne, studentTwo].sort());
  });

  it('shows teacher B nothing of batch A, and a student nothing at all', async () => {
    expect(await readNotAttempted(teacherB, batchA)).toEqual([]);
    expect(await readNotAttempted(studentOne, batchA)).toEqual([]);
    expect(await readNotAttempted(studentOne)).toEqual([]);

    expect(await readNotAttempted(teacherB)).toEqual([
      { batch_id: batchB, test_id: testB1, user_id: outsider },
    ]);
  });
});
