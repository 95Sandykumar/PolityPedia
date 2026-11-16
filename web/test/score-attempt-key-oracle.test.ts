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

  it('a past paper question with the student s open paper exam stays unmarked', async () => {
    await db.asUser(student, (sql) =>
      sql.query(
        `insert into public.attempts (user_id, paper_id, test_id, mode, deadline_at)
         values ($1, $2, null, 'exam', now() + interval '90 minutes')`,
        [student, paperId],
      ),
    );
    // a second sitting of a different, free test is how the attacker gets a row in
    const other = await startExam(freeTestId);
    await answer(other, q.paper1, KEY);

    await score(other);
    expect((await verdicts(other))[q.paper1]).toBeNull();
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
