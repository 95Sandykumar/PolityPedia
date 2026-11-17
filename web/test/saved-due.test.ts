/**
 * Issue 74-spaced-repetition: the schedule columns on `saved_questions`
 * (migration 0069).
 *
 * Seed with `db.admin` (bypasses RLS), assert with `db.asUser` (Postgres
 * evaluates every policy and every column privilege for real).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './db';

let db: TestDb;
let teacher: string;
let student: string;
let other: string;
let questionA: string;
let questionB: string;

const NET = 'a4000001-0000-4000-8000-000000000001';
const OPTIONS = JSON.stringify(['Lok Sabha', 'Rajya Sabha', 'Both', 'Neither']);

const PAST = '2026-11-10T00:00:00+05:30';
const FUTURE = '2026-12-30T00:00:00+05:30';
const NOW = '2026-11-17T09:00:00+05:30';

async function insertQuestion(paper: string, number: number): Promise<string> {
  const res = await db.admin.query<{ id: string }>(
    `insert into public.questions
       (teacher_id, paper_id, number, stem, options, correct_idx, checked, status)
     values ($1, $2, $3, 'Which house is the Council of States?', $4::jsonb, 1, true, 'live')
     returning id`,
    [teacher, paper, number, OPTIONS],
  );
  return res.rows[0].id;
}

/** Seeds one row as the owner. */
async function seed(
  userId: string,
  questionId: string,
  tag: string,
  dueAt: string | null,
  intervalDays: number | null,
): Promise<void> {
  await db.admin.query(
    `insert into public.saved_questions
       (user_id, question_id, tag, due_at, interval_days)
     values ($1, $2, $3, $4, $5)`,
    [userId, questionId, tag, dueAt, intervalDays],
  );
}

async function stored(userId: string, questionId: string, tag = 'wrong') {
  const res = await db.admin.query<{
    due_at: string | null;
    interval_days: number | null;
    repetitions: number;
    created_at: string;
  }>(
    `select due_at, interval_days, repetitions, created_at
     from public.saved_questions where user_id = $1 and question_id = $2 and tag = $3`,
    [userId, questionId, tag],
  );
  return res.rows[0];
}

beforeAll(async () => {
  db = await createTestDb();
  teacher = await db.createUser();
  student = await db.createUser();
  other = await db.createUser();

  await db.admin.query(
    `insert into public.teachers (user_id, identity_mode, alias, status)
     values ($1, 'alias', 'Polity Guru', 'approved')`,
    [teacher],
  );
  const res = await db.admin.query<{ id: string }>(
    `insert into public.papers
       (teacher_id, exam_id, year, label, pdf_questions_path, status)
     values ($1, $2, 2024, 'Shift 1', 'papers/q.pdf', 'live')
     returning id`,
    [teacher, NET],
  );
  questionA = await insertQuestion(res.rows[0].id, 1);
  questionB = await insertQuestion(res.rows[0].id, 2);
});

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.admin.query('delete from public.saved_questions');
});

describe('0069_saved_due', () => {
  it('is applied as its own migration file', () => {
    expect(db.migrations.some((name) => name.startsWith('0069_'))).toBe(true);
  });

  it('stores a schedule on a wrong row and reads it back to its owner', async () => {
    await seed(student, questionA, 'wrong', PAST, 1);
    const rows = await db.asUser(student, async (sql) => {
      const r = await sql.query<{ interval_days: number; repetitions: number }>(
        'select interval_days, repetitions from public.saved_questions',
      );
      return r.rows;
    });
    expect(rows).toEqual([{ interval_days: 1, repetitions: 0 }]);
  });

  it('refuses an interval that is not 1, 3 or 7', async () => {
    await expect(seed(student, questionA, 'wrong', PAST, 2)).rejects.toThrow();
  });

  it('refuses a due date with no interval, and an interval with no due date', async () => {
    await expect(seed(student, questionA, 'wrong', PAST, null)).rejects.toThrow();
    await expect(seed(student, questionA, 'wrong', null, 3)).rejects.toThrow();
  });

  it('refuses a schedule on a marked row: only wrong answers are scheduled', async () => {
    await expect(seed(student, questionA, 'marked', PAST, 1)).rejects.toThrow();
  });

  it('refuses a negative repetition count', async () => {
    await expect(
      db.admin.query(
        `insert into public.saved_questions (user_id, question_id, tag, repetitions)
         values ($1, $2, 'marked', -1)`,
        [student, questionA],
      ),
    ).rejects.toThrow();
  });

  it('keeps the plain save working: a marked row needs no schedule', async () => {
    await db.asUser(student, async (sql) => {
      await sql.query(
        `insert into public.saved_questions (user_id, question_id, tag)
         values ($1, $2, 'marked')
         on conflict (user_id, question_id, tag) do nothing`,
        [student, questionA],
      );
    });
    expect((await stored(student, questionA, 'marked')).due_at).toBeNull();
  });

  it('a repeated save leaves an existing schedule alone (do nothing on conflict)', async () => {
    await seed(student, questionA, 'wrong', FUTURE, 7);
    await db.asUser(student, async (sql) => {
      await sql.query(
        `insert into public.saved_questions (user_id, question_id, tag, due_at, interval_days)
         values ($1, $2, 'wrong', $3, 1)
         on conflict (user_id, question_id, tag) do nothing`,
        [student, questionA, PAST],
      );
    });
    expect((await stored(student, questionA)).interval_days).toBe(7);
  });
});

describe('updating a schedule (0069)', () => {
  it('the owner can move the three schedule columns, and created_at stays put', async () => {
    await seed(student, questionA, 'wrong', PAST, 1);
    const before = await stored(student, questionA);

    const changed = await db.asUser(student, async (sql) => {
      const r = await sql.query(
        `update public.saved_questions
         set due_at = $3, interval_days = 3, repetitions = 1
         where user_id = $1 and question_id = $2 and tag = 'wrong'
         returning question_id`,
        [student, questionA, FUTURE],
      );
      return r.rows.length;
    });

    expect(changed).toBe(1);
    const after = await stored(student, questionA);
    expect(after.interval_days).toBe(3);
    expect(after.repetitions).toBe(1);
    expect(after.created_at).toEqual(before.created_at);
  });

  it('another student updates nothing of the owner', async () => {
    await seed(student, questionA, 'wrong', PAST, 1);
    const changed = await db.asUser(other, async (sql) => {
      const r = await sql.query(
        `update public.saved_questions set interval_days = 7, due_at = $2
         where user_id = $1 returning question_id`,
        [student, FUTURE],
      );
      return r.rows.length;
    });
    expect(changed).toBe(0);
    expect((await stored(student, questionA)).interval_days).toBe(1);
  });

  it('a student cannot rewrite the key or created_at: no privilege on those columns', async () => {
    await seed(student, questionA, 'wrong', PAST, 1);
    for (const set of [
      `tag = 'marked'`,
      `question_id = '${questionB}'`,
      `created_at = now()`,
      `user_id = '${other}'`,
    ]) {
      await expect(
        db.asUser(student, (sql) =>
          sql.query(`update public.saved_questions set ${set} where user_id = $1`, [student]),
        ),
      ).rejects.toThrow();
    }
  });

  it('the ladder check also guards an update', async () => {
    await seed(student, questionA, 'wrong', PAST, 1);
    await expect(
      db.asUser(student, (sql) =>
        sql.query(
          `update public.saved_questions set interval_days = 30 where user_id = $1`,
          [student],
        ),
      ),
    ).rejects.toThrow();
  });
});

describe('the due query (0069, B8: one query)', () => {
  /** The badge query: my wrong rows that are due. RLS supplies "my". */
  function dueCount(userId: string): Promise<number> {
    return db.asUser(userId, async (sql) => {
      const r = await sql.query<{ n: number }>(
        `select count(*)::int as n from public.saved_questions
         where tag = 'wrong' and due_at <= $1`,
        [NOW],
      );
      return r.rows[0].n;
    });
  }

  it('counts only the caller own due wrong rows', async () => {
    await seed(student, questionA, 'wrong', PAST, 1);
    await seed(student, questionB, 'wrong', FUTURE, 7);
    await seed(other, questionA, 'wrong', PAST, 1);
    await seed(other, questionB, 'wrong', PAST, 1);

    expect(await dueCount(student)).toBe(1);
    expect(await dueCount(other)).toBe(2);
  });

  it('shows a visitor who is not signed in nothing', async () => {
    await seed(student, questionA, 'wrong', PAST, 1);
    const n = await db.asAnon(async (sql) => {
      const r = await sql.query<{ n: number }>(
        'select count(*)::int as n from public.saved_questions where due_at <= $1',
        [NOW],
      );
      return r.rows[0].n;
    });
    expect(n).toBe(0);
  });
});
