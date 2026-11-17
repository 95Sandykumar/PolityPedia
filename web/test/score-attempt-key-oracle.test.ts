/**
 * Issue 85-score-attempt-key-oracle: migration 0066.
 *
 * `score_attempt()` (0018) marked EVERY attempt_answers row of the sitting from
 * questions.correct_idx, and the insert policy only checked that the sitting
 * belonged to the caller. So a student could insert a row for ANY question id
 * with a guessed chosen_idx, call score_attempt, and read is_correct: four
 * tries reveal the key of a question in an unbought set, a draft, or a test
 * whose exam they have open.
 *
 * Every attack below runs as an authenticated student through `asUser`. The
 * honest tests at the bottom must pass both before and after the fix: they are
 * what proves scoring is unchanged.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './db';

let db: TestDb;
let teacher: string;
let student: string;

const CUET = 'a4000001-0000-4000-8000-000000000002';
const OPTIONS = JSON.stringify(['Lok Sabha', 'Rajya Sabha', 'Both', 'Neither']);
const KEY = 2; // every seeded question's correct_idx
const RIGHT = 4; // CUET PG: 4 marks right, -1 wrong (0004_exams.sql)
const WRONG = -1;

let paperId: string;
let freeTestId: string;
let lockedTestId: string;
let q: Record<string, string>;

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

async function addQuestion(
  parent: { paper?: string; test?: string },
  number: number,
  status = 'live',
): Promise<string> {
  const res = await db.admin.query<{ id: string }>(
    `insert into public.questions
       (teacher_id, paper_id, test_id, number, stem, options, correct_idx,
        teacher_explanation, checked, status)
     values ($1, $2, $3, $4, 'Which house?', $5::jsonb, $6, 'Article 80.', true, $7)
     returning id`,
    [teacher, parent.paper ?? null, parent.test ?? null, number, OPTIONS, KEY, status],
  );
  return res.rows[0].id;
}

beforeEach(async () => {
  await db.admin.query('delete from public.attempts');
  await db.admin.query('delete from public.saved_questions');
  await db.admin.query('delete from public.set_access');
  await db.admin.query('delete from public.questions');
  await db.admin.query('delete from public.mock_tests');
  await db.admin.query('delete from public.mock_sets');
  await db.admin.query('delete from public.papers');

  const paper = await db.admin.query<{ id: string }>(
    `insert into public.papers (teacher_id, exam_id, year, label, pdf_questions_path, status)
     values ($1, $2, 2024, 'Shift 1', 'papers/q.pdf', 'live') returning id`,
    [teacher, CUET],
  );
  paperId = paper.rows[0].id;

  const freeSet = await db.admin.query<{ id: string }>(
    `insert into public.mock_sets (teacher_id, exam_id, title, price_inr, status)
     values ($1, $2, 'Free set', 299, 'live') returning id`,
    [teacher, CUET],
  );
  freeTestId = (
    await db.admin.query<{ id: string }>(
      `insert into public.mock_tests (set_id, title, position, duration_min, is_free_sample)
       values ($1, 'Free test', 1, 90, true) returning id`,
      [freeSet.rows[0].id],
    )
  ).rows[0].id;

  const lockedSet = await db.admin.query<{ id: string }>(
    `insert into public.mock_sets (teacher_id, exam_id, title, price_inr, status)
     values ($1, $2, 'Paid set', 399, 'live') returning id`,
    [teacher, CUET],
  );
  lockedTestId = (
    await db.admin.query<{ id: string }>(
      `insert into public.mock_tests (set_id, title, position, duration_min, is_free_sample)
       values ($1, 'Paid test', 1, 90, false) returning id`,
      [lockedSet.rows[0].id],
    )
  ).rows[0].id;

  q = {
    paper1: await addQuestion({ paper: paperId }, 1),
    paper2: await addQuestion({ paper: paperId }, 2),
    paperDraft: await addQuestion({ paper: paperId }, 3, 'draft'),
    free1: await addQuestion({ test: freeTestId }, 1),
    free2: await addQuestion({ test: freeTestId }, 2),
    locked1: await addQuestion({ test: lockedTestId }, 1),
  };
});

/** Student opens their own practice sitting of the free past paper. */
function startPaperPractice(userId = student): Promise<string> {
  return db.asUser(userId, async (sql) => {
    const res = await sql.query<{ id: string }>(
      `insert into public.attempts (user_id, paper_id, test_id, mode)
       values ($1, $2, null, 'practice') returning id`,
      [userId, paperId],
    );
    return res.rows[0].id;
  });
}

function startExam(test: string, userId = student): Promise<string> {
  return db.asUser(userId, async (sql) => {
    const res = await sql.query<{ id: string }>(
      `insert into public.attempts (user_id, paper_id, test_id, mode, deadline_at)
       values ($1, null, $2, 'exam', now() + interval '90 minutes') returning id`,
      [userId, test],
    );
    return res.rows[0].id;
  });
}

function startSavedSitting(userId = student): Promise<string> {
  return db.asUser(userId, async (sql) => {
    const res = await sql.query<{ id: string }>(
      `insert into public.attempts (user_id, source, mode)
       values ($1, 'saved', 'practice') returning id`,
      [userId],
    );
    return res.rows[0].id;
  });
}

function answer(attempt: string, question: string, chosen: number, userId = student) {
  return db.asUser(userId, (sql) =>
    sql.query(
      `insert into public.attempt_answers (attempt_id, question_id, chosen_idx)
       values ($1, $2, $3)`,
      [attempt, question, chosen],
    ),
  );
}

async function score(attempt: string, userId = student): Promise<number> {
  return db.asUser(userId, async (sql) => {
    const res = await sql.query<{ s: number }>('select public.score_attempt($1) as s', [attempt]);
    return res.rows[0].s;
  });
}

/** What the student can read back after scoring: question id -> is_correct. */
async function verdicts(attempt: string, userId = student): Promise<Record<string, boolean | null>> {
  const rows = await db.asUser(userId, async (sql) => {
    const res = await sql.query<{ question_id: string; is_correct: boolean | null }>(
      'select question_id, is_correct from public.attempt_answers where attempt_id = $1',
      [attempt],
    );
    return res.rows;
  });
  return Object.fromEntries(rows.map((r) => [r.question_id, r.is_correct]));
}

async function grantSet(setTitle: string): Promise<void> {
  await db.admin.query(
    `insert into public.set_access (user_id, set_id, source, valid_until)
     select $1, id, 'admin', 'infinity' from public.mock_sets where title = $2`,
    [student, setTitle],
  );
}

describe('0066 attack: score_attempt as a key oracle', () => {
  it('a question of an unbought set stays unmarked: null verdict, score 0', async () => {
    const att = await startPaperPractice();
    await answer(att, q.locked1, KEY); // the correct guess

    expect(await score(att)).toBe(0);
    expect((await verdicts(att))[q.locked1]).toBeNull();
  });

  it('a wrong guess at the unbought question is null too, so four tries learn nothing', async () => {
    const att = await startPaperPractice();
    await answer(att, q.locked1, 0);

    expect(await score(att)).toBe(0);
    expect((await verdicts(att))[q.locked1]).toBeNull();
  });

  it('a question whose test has the student s open exam stays unmarked', async () => {
    await startExam(freeTestId); // exam open: the key of that test is locked
    const att = await startPaperPractice();
    await answer(att, q.free1, KEY);

    expect(await score(att)).toBe(0);
    expect((await verdicts(att))[q.free1]).toBeNull();
  });

  it('a draft question of a past paper stays unmarked', async () => {
    const att = await startPaperPractice();
    await answer(att, q.paperDraft, KEY);

    expect(await score(att)).toBe(0);
    expect((await verdicts(att))[q.paperDraft]).toBeNull();
  });

  it('inside an exam sitting, a foreign locked row is unmarked and the honest rows still score', async () => {
    const exam = await startExam(freeTestId);
    await answer(exam, q.free1, KEY);
    await answer(exam, q.locked1, KEY); // smuggled in

    await score(exam);
    const v = await verdicts(exam);
    expect(v[q.free1]).toBe(true);
    expect(v[q.locked1]).toBeNull();
  });

  it('a past paper question stays unmarked inside an exam of ANOTHER test while a paper exam is open', async () => {
    await db.asUser(student, (sql) =>
      sql.query(
        `insert into public.attempts (user_id, paper_id, test_id, mode, deadline_at)
         values ($1, $2, null, 'exam', now() + interval '90 minutes')`,
        [student, paperId],
      ),
    );
    // an exam of a different, free test is how the attacker gets a row in
    const other = await startExam(freeTestId);
    await answer(other, q.paper1, KEY);

    await score(other);
    expect((await verdicts(other))[q.paper1]).toBeNull();
  });
});

/** An exam sitting with a topic id (a free uuid, no foreign key). */
function startTopicExam(parent: { test?: string; paper?: string }, topic: string, userId = student) {
  return db.asUser(userId, async (sql) => {
    const res = await sql.query<{ id: string }>(
      `insert into public.attempts (user_id, paper_id, test_id, mode, topic_id, deadline_at)
       values ($1, $2, $3, 'exam', $4, now() + interval '90 minutes') returning id`,
      [userId, parent.paper ?? null, parent.test ?? null, topic],
    );
    return res.rows[0].id;
  });
}

const TOPIC = 'b0000000-0000-4000-8000-0000000000aa';

/**
 * Run `fn` with the one-open-exam unique indexes of 0066 dropped, then put
 * them back exactly as they were. Used to prove the SCORING gate on its own,
 * for a database that already holds two open exams of one test.
 */
async function withoutOpenExamIndexes<T>(fn: () => Promise<T>): Promise<T> {
  const res = await db.admin.query<{ indexname: string; indexdef: string }>(
    `select indexname, indexdef from pg_indexes
     where schemaname = 'public' and indexname like 'attempts_one_open_exam_per_%'`,
  );
  for (const r of res.rows) await db.admin.query(`drop index public.${r.indexname}`);
  try {
    return await fn();
  } finally {
    await db.admin.query('delete from public.attempts');
    for (const r of res.rows) await db.admin.query(r.indexdef);
  }
}

describe('0066 attack: a second open exam used as the exemption', () => {
  it('refuses a second open exam of one test, even with a different topic id', async () => {
    await startExam(freeTestId); // E1, open
    await expect(startTopicExam({ test: freeTestId }, TOPIC)).rejects.toThrow();
    const open = await db.admin.query(
      `select 1 from public.attempts where mode = 'exam' and submitted_at is null`,
    );
    expect(open.rows).toHaveLength(1);
  });

  it('refuses a second open exam of one past paper, even with a different topic id', async () => {
    await startTopicExam({ paper: paperId }, TOPIC);
    await expect(
      startTopicExam({ paper: paperId }, 'b0000000-0000-4000-8000-0000000000bb'),
    ).rejects.toThrow();
  });

  it('a submitted exam does not block the next one', async () => {
    const first = await startExam(freeTestId);
    await score(first);
    await expect(startExam(freeTestId)).resolves.toBeTruthy();
  });

  it('if two open exams exist anyway, scoring the second marks nothing of the test', async () => {
    await withoutOpenExamIndexes(async () => {
      await startExam(freeTestId); // E1, open: the key of this test is locked
      const e2 = await startTopicExam({ test: freeTestId }, TOPIC);
      await answer(e2, q.free1, KEY);
      await answer(e2, q.free2, 0);

      expect(await score(e2)).toBe(0);
      const v = await verdicts(e2);
      expect(v[q.free1]).toBeNull();
      expect(v[q.free2]).toBeNull();
    });
  });

  it('if two open exams exist anyway, the same holds for a past paper', async () => {
    await withoutOpenExamIndexes(async () => {
      await startTopicExam({ paper: paperId }, TOPIC);
      const e2 = await startTopicExam({ paper: paperId }, 'b0000000-0000-4000-8000-0000000000bb');
      await answer(e2, q.paper1, KEY);

      expect(await score(e2)).toBe(0);
      expect((await verdicts(e2))[q.paper1]).toBeNull();
    });
  });

  it('the migration refuses to run over existing duplicate open exams, and names the fix', async () => {
    const sql = readFileSync(
      join(__dirname, '..', 'supabase', 'migrations', '0066_score_attempt_key_oracle.sql'),
      'utf8',
    );
    const guard = /\r?\ndo \$\$[\s\S]*?\r?\n\$\$;/.exec(sql.slice(sql.indexOf('-- C. One open EXAM')));
    expect(guard).not.toBeNull();

    await withoutOpenExamIndexes(async () => {
      await startExam(freeTestId);
      await startTopicExam({ test: freeTestId }, TOPIC);
      await expect(db.admin.query((guard as RegExpExecArray)[0])).rejects.toThrow(/open exam sittings/);
    });
    // with no duplicates the same block is silent
    await expect(db.admin.query((guard as RegExpExecArray)[0])).resolves.toBeTruthy();
  });
});

describe('0066 attack: a saved sitting takes only the student s own saved questions', () => {
  it('refuses an insert for a question that is not in saved_questions', async () => {
    const att = await startSavedSitting();
    await expect(answer(att, q.locked1, KEY)).rejects.toThrow();
    const rows = await db.admin.query('select 1 from public.attempt_answers where attempt_id = $1', [att]);
    expect(rows.rows).toHaveLength(0);
  });

  it('refuses a question another student saved, not this one', async () => {
    const other = await db.createUser();
    await db.admin.query(
      `insert into public.saved_questions (user_id, question_id, tag) values ($1, $2, 'wrong')`,
      [other, q.paper1],
    );
    const att = await startSavedSitting();
    await expect(answer(att, q.paper1, KEY)).rejects.toThrow();
  });

  it('refuses to repoint a seeded row at a foreign question (update)', async () => {
    await db.admin.query(
      `insert into public.saved_questions (user_id, question_id, tag) values ($1, $2, 'wrong')`,
      [student, q.paper1],
    );
    const att = await db.asUser(student, async (sql) => {
      const res = await sql.query<{ id: string }>(`select public.start_saved_session('wrong') as id`);
      return res.rows[0].id;
    });
    await expect(
      db.asUser(student, (sql) =>
        sql.query(
          'update public.attempt_answers set question_id = $1 where attempt_id = $2',
          [q.locked1, att],
        ),
      ),
    ).rejects.toThrow();
  });
});

describe('0066 honest scoring is unchanged', () => {
  it('honest practice of a past paper: right and wrong are marked, score is the right count', async () => {
    const att = await startPaperPractice();
    await answer(att, q.paper1, KEY);
    await answer(att, q.paper2, 0);

    const s = await score(att);
    const v = await verdicts(att);
    expect(v[q.paper1]).toBe(true);
    expect(v[q.paper2]).toBe(false);
    expect(s).toBe(RIGHT + WRONG);
  });

  it('honest practice of a bought mock test still scores', async () => {
    await grantSet('Paid set');
    const att = await db.asUser(student, async (sql) => {
      const res = await sql.query<{ id: string }>(
        `insert into public.attempts (user_id, paper_id, test_id, mode)
         values ($1, null, $2, 'practice') returning id`,
        [student, lockedTestId],
      );
      return res.rows[0].id;
    });
    await answer(att, q.locked1, KEY);

    expect(await score(att)).toBe(RIGHT);
    expect((await verdicts(att))[q.locked1]).toBe(true);
  });

  it('honest practice whose access lapsed before submit keeps the verdict it was given', async () => {
    await grantSet('Paid set');
    const att = await db.asUser(student, async (sql) => {
      const res = await sql.query<{ id: string }>(
        `insert into public.attempts (user_id, paper_id, test_id, mode)
         values ($1, null, $2, 'practice') returning id`,
        [student, lockedTestId],
      );
      return res.rows[0].id;
    });
    await answer(att, q.locked1, KEY); // the 0036 trigger marks it while access is valid
    await db.admin.query('delete from public.set_access');

    expect(await score(att)).toBe(RIGHT);
    expect((await verdicts(att))[q.locked1]).toBe(true);
  });

  it('honest exam: the sitting s own open exam does not block its own marking', async () => {
    const exam = await startExam(freeTestId);
    await answer(exam, q.free1, KEY);
    await answer(exam, q.free2, 0);

    const s = await score(exam);
    const v = await verdicts(exam);
    expect(v[q.free1]).toBe(true);
    expect(v[q.free2]).toBe(false);
    expect(s).toBe(RIGHT + WRONG);
  });

  it('honest exam whose access lapsed before submit is still marked', async () => {
    await grantSet('Paid set');
    const exam = await startExam(lockedTestId);
    await answer(exam, q.locked1, KEY);
    await db.admin.query('delete from public.set_access');

    expect(await score(exam)).toBe(RIGHT);
    expect((await verdicts(exam))[q.locked1]).toBe(true);
  });

  it('an unanswered row (marked for later) stays unmarked and scores nothing', async () => {
    const att = await startPaperPractice();
    await db.asUser(student, (sql) =>
      sql.query(
        `insert into public.attempt_answers (attempt_id, question_id, chosen_idx, marked)
         values ($1, $2, null, true)`,
        [att, q.paper1],
      ),
    );
    expect(await score(att)).toBe(0);
    expect((await verdicts(att))[q.paper1]).toBeNull();
  });

  it('an honest saved sitting still takes its saved questions, answers and scores', async () => {
    for (const id of [q.paper1, q.free1]) {
      await db.admin.query(
        `insert into public.saved_questions (user_id, question_id, tag) values ($1, $2, 'wrong')`,
        [student, id],
      );
    }
    const att = await db.asUser(student, async (sql) => {
      const res = await sql.query<{ id: string }>(`select public.start_saved_session('wrong') as id`);
      return res.rows[0].id;
    });
  // A saved sitting has no exam, so the fallback marking applies: 1 right, 0 off.
    await db.asUser(student, (sql) =>
      sql.query(
        `insert into public.attempt_answers (attempt_id, question_id, chosen_idx)
         values ($1, $2, $3), ($1, $4, $5)
         on conflict (attempt_id, question_id) do update set chosen_idx = excluded.chosen_idx`,
        [att, q.paper1, KEY, q.free1, 0],
      ),
    );

    expect(await score(att)).toBe(1);
    const v = await verdicts(att);
    expect(v[q.paper1]).toBe(true);
    expect(v[q.free1]).toBe(false);
  });

  it('a saved sitting still takes an answer after the student unsaved that question mid-sitting', async () => {
    await db.admin.query(
      `insert into public.saved_questions (user_id, question_id, tag) values ($1, $2, 'wrong')`,
      [student, q.paper1],
    );
    const att = await db.asUser(student, async (sql) => {
      const res = await sql.query<{ id: string }>(`select public.start_saved_session('wrong') as id`);
      return res.rows[0].id;
    });
    await db.admin.query('delete from public.saved_questions');

    await db.asUser(student, (sql) =>
      sql.query(
        `insert into public.attempt_answers (attempt_id, question_id, chosen_idx)
         values ($1, $2, $3)
         on conflict (attempt_id, question_id) do update set chosen_idx = excluded.chosen_idx`,
        [att, q.paper1, KEY],
      ),
    );
    expect(await score(att)).toBe(1);
  });

  it('a teacher practising their own draft question is still marked', async () => {
    const att = await db.asUser(teacher, async (sql) => {
      const res = await sql.query<{ id: string }>(
        `insert into public.attempts (user_id, paper_id, test_id, mode)
         values ($1, $2, null, 'practice') returning id`,
        [teacher, paperId],
      );
      return res.rows[0].id;
    });
    await answer(att, q.paperDraft, KEY, teacher);

    expect(await score(att, teacher)).toBe(RIGHT);
    expect((await verdicts(att, teacher))[q.paperDraft]).toBe(true);
  });

  it('scoring a closed sitting twice returns the stored score (0031 guard intact)', async () => {
    const att = await startPaperPractice();
    await answer(att, q.paper1, KEY);
    expect(await score(att)).toBe(RIGHT);
    expect(await score(att)).toBe(RIGHT);
  });
});

/**
 * Ticket 86: the precondition block at the top of 0066.
 *
 * 0066 is NOT applied to the live database yet. Half B reads
 * `attempts.source`, which 0052_saved_session.sql adds, and plpgsql resolves a
 * column only when the function RUNS: so on a database that skipped 0052 this
 * file would apply cleanly and then break at the first saved answer insert,
 * looking like a policy bug. The `do $pre$` block turns that into one clear
 * failure at apply time.
 *
 * The second test runs THE BLOCK OUT OF THE FILE, with only the column name
 * swapped, so what is proved is the real guard and not a copy of it.
 */
describe('migration 0066 checks its precondition (ticket 86)', () => {
  const FILE = join(process.cwd(), 'supabase/migrations/0066_score_attempt_key_oracle.sql');

  /** The `do $pre$ ... $pre$;` block, exactly as the file holds it. */
  function preconditionBlock(): string {
    const found = /do \$pre\$[\s\S]*?\$pre\$;/.exec(readFileSync(FILE, 'utf8'));
    expect(found, 'the precondition block is in 0066').not.toBeNull();
    return (found as RegExpExecArray)[0];
  }

  it('passes on this database, where 0052 ran first', async () => {
    const applied = [...db.migrations];
    const saved = applied.findIndex((one) => one.startsWith('0052'));
    const oracle = applied.findIndex((one) => one.startsWith('0066'));
    expect(saved).toBeGreaterThanOrEqual(0);
    expect(saved).toBeLessThan(oracle);

    const column = await db.admin.query(
      `select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'attempts' and column_name = 'source'`,
    );
    expect(column.rows).toHaveLength(1);

    // Re-running the block is a no-op, which is what "applied cleanly" means.
    await expect(db.admin.query(preconditionBlock())).resolves.toBeTruthy();
  });

  it('raises when attempts has no such column (0052 never ran)', async () => {
    const missing = preconditionBlock().replace(
      "column_name = 'source'",
      "column_name = 'source_that_0052_never_added'",
    );
    expect(missing).toContain('source_that_0052_never_added');

    await expect(db.admin.query(missing)).rejects.toThrow(/apply 0052_saved_session\.sql first/);
  });
});
