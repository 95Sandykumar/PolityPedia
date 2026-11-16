/**
 * The exam LOAD after submit writes nothing (ticket 59-start-screen-and-submit-confirm).
 *
 * `GET /api/tests/<id>/load` used to create-or-resume the sitting. After a
 * submit there is no OPEN sitting, so it inserted a fresh one with a running
 * clock. The route is now read only: it finds the open sitting, else the
 * latest SUBMITTED one, and Start (`POST /api/tests/<id>/start`) is the only
 * thing that inserts.
 *
 * The route talks to PostgREST, which PGlite does not have, so the route logic
 * is pinned in `src/lib/exam/__tests__`. What THIS file pins is what that code
 * leans on in Postgres, evaluated for real under RLS:
 *
 *  1. the student can read their OWN submitted sitting with the exact filters
 *     `findLatestExam` sends, and the open-sitting filter finds nothing once
 *     it is submitted;
 *  2. the database does NOT stop a second open sitting after a submit, which
 *     is why only the code (a read-only load) prevents the phantom sitting;
 *  3. it DOES refuse a second open sitting while one is open, which is the
 *     two-tabs-racing-Start conflict that `openOrStartExam` now resumes.
 *
 * Seed with `db.admin`, assert with `db.asUser`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './db';

let db: TestDb;
let teacher: string;
let student: string;
let testId: string;

const CUET = 'a4000001-0000-4000-8000-000000000002';

beforeAll(async () => {
  db = await createTestDb();
  teacher = await db.createUser();
  student = await db.createUser();
  await db.admin.query(
    `insert into public.teachers (user_id, identity_mode, alias, status)
     values ($1, 'alias', 'Polity Guru', 'approved')`,
    [teacher],
  );
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.admin.query('delete from public.attempts');
  await db.admin.query('delete from public.questions');
  await db.admin.query('delete from public.mock_tests');
  await db.admin.query('delete from public.mock_sets');

  const set = await db.admin.query<{ id: string }>(
    `insert into public.mock_sets (teacher_id, exam_id, title, price_inr, status)
     values ($1, $2, 'Set 1', 399, 'live') returning id`,
    [teacher, CUET],
  );
  const test = await db.admin.query<{ id: string }>(
    `insert into public.mock_tests (set_id, title, position, duration_min, is_free_sample)
     values ($1, 'Test 1', 1, 90, true) returning id`,
    [set.rows[0].id],
  );
  testId = test.rows[0].id;
});

function startExam(): Promise<string> {
  return db.asUser(student, async (sql) => {
    const res = await sql.query<{ id: string }>(
      `insert into public.attempts (user_id, paper_id, test_id, mode, deadline_at)
       values ($1, null, $2, 'exam', now() + interval '90 minutes') returning id`,
      [student, testId],
    );
    return res.rows[0].id;
  });
}

function submit(attemptId: string): Promise<unknown> {
  return db.asUser(student, (sql) =>
    sql.query('select public.score_attempt($1::uuid) as score', [attemptId]),
  );
}

/** `findOpen` in supabase-exam-client.ts, as SQL. */
function findOpen() {
  return db.asUser(student, (sql) =>
    sql.query<{ id: string }>(
      `select id from public.attempts
        where test_id = $1 and mode = 'exam' and topic_id is null and submitted_at is null
        order by started_at desc limit 1`,
      [testId],
    ),
  );
}

/** The second query of `findLatest` in supabase-exam-client.ts, as SQL. */
function findLatestSubmitted() {
  return db.asUser(student, (sql) =>
    sql.query<{ id: string }>(
      `select id from public.attempts
        where test_id = $1 and mode = 'exam' and topic_id is null and submitted_at is not null
        order by submitted_at desc limit 1`,
      [testId],
    ),
  );
}

describe('the read-only load leans on these database facts', () => {
  it('after submit: the open filter finds nothing and the student reads their submitted sitting', async () => {
    const id = await startExam();
    await submit(id);

    expect((await findOpen()).rows).toHaveLength(0);
    expect((await findLatestSubmitted()).rows.map((r) => r.id)).toEqual([id]);
  });

  it('reading never adds an attempts row', async () => {
    const id = await startExam();
    await submit(id);
    const before = await db.admin.query('select count(*)::int as n from public.attempts');

    await findOpen();
    await findLatestSubmitted();

    const after = await db.admin.query('select count(*)::int as n from public.attempts');
    expect(after.rows[0]).toEqual(before.rows[0]);
  });

  it('with no sitting at all, both look-ups are empty', async () => {
    expect((await findOpen()).rows).toHaveLength(0);
    expect((await findLatestSubmitted()).rows).toHaveLength(0);
  });

  it('the database ALLOWS a new open sitting after submit: only a read-only load prevents the phantom', async () => {
    const first = await startExam();
    await submit(first);

    const second = await startExam();

    expect(second).not.toBe(first);
    expect((await findOpen()).rows.map((r) => r.id)).toEqual([second]);
  });

  it('refuses a second OPEN sitting: the lost Start race, which Start resumes', async () => {
    await startExam();

    await expect(startExam()).rejects.toThrow();
  });
});
