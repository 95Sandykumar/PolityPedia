/**
 * Issue 73-practise-saved-session: migration 0052.
 *
 * "Practise these" on the Saved tab starts ONE practice sitting made of the
 * student's own saved questions. This file proves, against real Postgres:
 *   - the sitting is created by `start_saved_session()` and holds only the
 *     caller's own saved questions of the asked tag,
 *   - a question the student cannot open (locked set, draft, open exam of that
 *     test) is left out, so no key and no explanation can ride along,
 *   - answers save, the verdict is Postgres's, and `score_attempt()` computes
 *     the score on the server (0031),
 *   - earlier attempts are never touched,
 *   - nothing is created when there is nothing to practise.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './db';

let db: TestDb;
let teacher: string;
let student: string;
let stranger: string;

const CUET = 'a4000001-0000-4000-8000-000000000002';
const OPTIONS = JSON.stringify(['Lok Sabha', 'Rajya Sabha', 'Both', 'Neither']);

let paperId: string;
let freeTestId: string;
let lockedTestId: string;
let lockedSetId: string;

/** question ids by name, rebuilt for every test */
let q: Record<string, string>;

beforeAll(async () => {
  db = await createTestDb();
  teacher = await db.createUser();
  student = await db.createUser();
  stranger = await db.createUser();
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
     values ($1, $2, $3, $4, 'Which house?', $5::jsonb, 2, 'Article 80.', true, $6)
     returning id`,
    [teacher, parent.paper ?? null, parent.test ?? null, number, OPTIONS, status],
  );
  return res.rows[0].id;
}

async function save(userId: string, questionId: string, tag: string): Promise<void> {
  await db.admin.query(
    `insert into public.saved_questions (user_id, question_id, tag) values ($1, $2, $3)`,
    [userId, questionId, tag],
  );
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
  const freeTest = await db.admin.query<{ id: string }>(
    `insert into public.mock_tests (set_id, title, position, duration_min, is_free_sample)
     values ($1, 'Free test', 1, 90, true) returning id`,
    [freeSet.rows[0].id],
  );
  freeTestId = freeTest.rows[0].id;

  const lockedSet = await db.admin.query<{ id: string }>(
    `insert into public.mock_sets (teacher_id, exam_id, title, price_inr, status)
     values ($1, $2, 'Paid set', 399, 'live') returning id`,
    [teacher, CUET],
  );
  lockedSetId = lockedSet.rows[0].id;
  const lockedTest = await db.admin.query<{ id: string }>(
    `insert into public.mock_tests (set_id, title, position, duration_min, is_free_sample)
     values ($1, 'Paid test', 1, 90, false) returning id`,
    [lockedSetId],
  );
  lockedTestId = lockedTest.rows[0].id;

  q = {
    paper1: await addQuestion({ paper: paperId }, 1),
    paper2: await addQuestion({ paper: paperId }, 2),
    paperDraft: await addQuestion({ paper: paperId }, 3, 'draft'),
    free1: await addQuestion({ test: freeTestId }, 1),
    locked1: await addQuestion({ test: lockedTestId }, 1),
  };
});

function start(userId: string, tag: string): Promise<string | null> {
  return db.asUser(userId, async (sql) => {
    const res = await sql.query<{ id: string | null }>(
      'select public.start_saved_session($1) as id',
      [tag],
    );
    return res.rows[0].id;
  });
}

async function sessionQuestionIds(attemptId: string): Promise<string[]> {
  const res = await db.admin.query<{ question_id: string }>(
    'select question_id from public.attempt_answers where attempt_id = $1',
    [attemptId],
  );
  return res.rows.map((r) => r.question_id).sort();
}

describe('0052_saved_session: start_saved_session()', () => {
  it('opens one practice sitting of the caller s own saved questions of that tag', async () => {
    await save(student, q.paper1, 'wrong');
    await save(student, q.free1, 'wrong');
    await save(student, q.paper2, 'marked'); // other tag
    await save(stranger, q.paper2, 'wrong'); // somebody else's

    const id = await start(student, 'wrong');
    expect(id).not.toBeNull();

    const row = await db.admin.query<{
      user_id: string;
      source: string;
      mode: string;
      paper_id: string | null;
      test_id: string | null;
      submitted_at: string | null;
      score: number | null;
    }>('select user_id, source, mode, paper_id, test_id, submitted_at, score from public.attempts where id = $1', [id]);
    expect(row.rows[0]).toMatchObject({
      user_id: student,
      source: 'saved',
      mode: 'practice',
      paper_id: null,
      test_id: null,
      submitted_at: null,
      score: null,
    });
    expect(await sessionQuestionIds(id as string)).toEqual([q.paper1, q.free1].sort());
  });

  it('serves the Marked tag when asked for it', async () => {
    await save(student, q.paper1, 'wrong');
    await save(student, q.paper2, 'marked');
    const id = (await start(student, 'marked')) as string;
    expect(await sessionQuestionIds(id)).toEqual([q.paper2]);
  });

  it('leaves out a question from a set the student has no access to', async () => {
    await save(student, q.paper1, 'wrong');
    await save(student, q.locked1, 'wrong');
    const id = (await start(student, 'wrong')) as string;
    expect(await sessionQuestionIds(id)).toEqual([q.paper1]);
  });

  it('takes the question back in once the student holds the set', async () => {
    await save(student, q.paper1, 'wrong');
    await save(student, q.locked1, 'wrong');
    await db.admin.query(
      `insert into public.set_access (user_id, set_id, source, valid_until)
       values ($1, $2, 'admin', now() + interval '30 days')`,
      [student, lockedSetId],
    );
    const id = (await start(student, 'wrong')) as string;
    expect(await sessionQuestionIds(id)).toEqual([q.paper1, q.locked1].sort());
  });

  it('leaves out a draft question', async () => {
    await save(student, q.paper1, 'wrong');
    await save(student, q.paperDraft, 'wrong');
    const id = (await start(student, 'wrong')) as string;
    expect(await sessionQuestionIds(id)).toEqual([q.paper1]);
  });

  it('leaves out a question of a test whose exam sitting is open (the key lock)', async () => {
    await save(student, q.paper1, 'wrong');
    await save(student, q.free1, 'wrong');
    await db.asUser(student, (sql) =>
      sql.query(
        `insert into public.attempts (user_id, paper_id, test_id, mode, deadline_at)
         values ($1, null, $2, 'exam', now() + interval '90 minutes')`,
        [student, freeTestId],
      ),
    );
    const id = (await start(student, 'wrong')) as string;
    expect(await sessionQuestionIds(id)).toEqual([q.paper1]);
  });

  it('opens nothing and returns null when there is nothing to practise', async () => {
    await save(student, q.locked1, 'wrong'); // all inaccessible
    expect(await start(student, 'wrong')).toBeNull();
    expect(await start(student, 'marked')).toBeNull();
    const count = await db.admin.query<{ n: number }>(
      'select count(*)::int as n from public.attempts',
    );
    expect(count.rows[0].n).toBe(0);
  });

  it('caps one sitting at 50 questions, newest saved first', async () => {
    await db.admin.query(
      `insert into public.questions
         (teacher_id, paper_id, number, stem, options, correct_idx, checked, status)
       select $1, $2, 100 + g, 'Bulk', $3::jsonb, 0, true, 'live'
       from generate_series(1, 55) g`,
      [teacher, paperId, OPTIONS],
    );
    await db.admin.query(
      `insert into public.saved_questions (user_id, question_id, tag, created_at)
       select $1, id, 'wrong', now() - (number || ' seconds')::interval
       from public.questions where number > 100`,
      [student],
    );
    const id = (await start(student, 'wrong')) as string;
    expect(await sessionQuestionIds(id)).toHaveLength(50);
  });

  it('refuses a tag that is not one of the two', async () => {
    await expect(start(student, 'everything')).rejects.toThrow();
  });

  it('is not callable by anon', async () => {
    await expect(
      db.asAnon((sql) => sql.query(`select public.start_saved_session('wrong')`)),
    ).rejects.toThrow();
  });

  it('answers save, the verdict is Postgres s, and the score is computed on the server', async () => {
    await save(student, q.paper1, 'wrong');
    await save(student, q.paper2, 'wrong');
    await save(student, q.free1, 'wrong');
    const id = (await start(student, 'wrong')) as string;

    // One right (2), one wrong (0), one left alone.
    await db.asUser(student, async (sql) => {
      await sql.query(
        `update public.attempt_answers set chosen_idx = 2 where attempt_id = $1 and question_id = $2`,
        [id, q.paper1],
      );
      await sql.query(
        `update public.attempt_answers set chosen_idx = 0, is_correct = true
         where attempt_id = $1 and question_id = $2`,
        [id, q.paper2],
      );
    });

    const verdicts = await db.admin.query<{ question_id: string; is_correct: boolean | null }>(
      'select question_id, is_correct from public.attempt_answers where attempt_id = $1',
      [id],
    );
    const byQuestion = new Map(verdicts.rows.map((r) => [r.question_id, r.is_correct]));
    expect(byQuestion.get(q.paper1)).toBe(true);
    expect(byQuestion.get(q.paper2)).toBe(false); // the caller's `true` was overwritten
    expect(byQuestion.get(q.free1)).toBeNull();

    // The caller cannot write the score or the close.
    await expect(
      db.asUser(student, (sql) =>
        sql.query('update public.attempts set score = 99, submitted_at = now() where id = $1', [id]),
      ),
    ).rejects.toThrow();

    const score = await db.asUser(student, async (sql) => {
      const res = await sql.query<{ s: number }>('select public.score_attempt($1) as s', [id]);
      return res.rows[0].s;
    });
    expect(score).toBe(1);

    const stored = await db.admin.query<{ score: number; submitted_at: string | null }>(
      'select score, submitted_at from public.attempts where id = $1',
      [id],
    );
    expect(stored.rows[0].score).toBe(1);
    expect(stored.rows[0].submitted_at).not.toBeNull();
  });

  it('takes the player s own upsert on a seeded row, and the verdict is still Postgres s', async () => {
    await save(student, q.paper1, 'wrong');
    const id = (await start(student, 'wrong')) as string;

    // The exact shape src/lib/attempts/supabase-attempts-client.ts sends.
    await db.asUser(student, (sql) =>
      sql.query(
        `insert into public.attempt_answers (attempt_id, question_id, chosen_idx, is_correct, marked, answered_at)
         values ($1, $2, 0, true, false, now())
         on conflict (attempt_id, question_id) do update
           set chosen_idx = excluded.chosen_idx, is_correct = excluded.is_correct,
               marked = excluded.marked, answered_at = excluded.answered_at`,
        [id, q.paper1],
      ),
    );

    const rows = await db.admin.query<{ chosen_idx: number; is_correct: boolean }>(
      'select chosen_idx, is_correct from public.attempt_answers where attempt_id = $1',
      [id],
    );
    expect(rows.rows).toEqual([{ chosen_idx: 0, is_correct: false }]);
  });

  it('takes no answer once the sitting is submitted', async () => {
    await save(student, q.paper1, 'wrong');
    const id = (await start(student, 'wrong')) as string;
    await db.asUser(student, (sql) => sql.query('select public.score_attempt($1)', [id]));

    // 0018's restrictive policy filters the row out, so the update changes 0 rows.
    await db.asUser(student, (sql) =>
      sql.query('update public.attempt_answers set chosen_idx = 2 where attempt_id = $1', [id]),
    );
    const rows = await db.admin.query<{ chosen_idx: number | null }>(
      'select chosen_idx from public.attempt_answers where attempt_id = $1',
      [id],
    );
    expect(rows.rows[0].chosen_idx).toBeNull();
  });

  it('never changes the student s earlier attempts', async () => {
    await save(student, q.paper1, 'wrong');
    const earlier = await db.admin.query<{ id: string }>(
      `insert into public.attempts (user_id, paper_id, mode, submitted_at, score)
       values ($1, $2, 'practice', now(), 7) returning id`,
      [student, paperId],
    );
    await db.admin.query(
      `insert into public.attempt_answers (attempt_id, question_id, chosen_idx, is_correct)
       values ($1, $2, 1, false)`,
      [earlier.rows[0].id, q.paper1],
    );
    const before = await db.admin.query(
      `select a.id, a.score, a.submitted_at, aa.chosen_idx, aa.is_correct
       from public.attempts a join public.attempt_answers aa on aa.attempt_id = a.id
       where a.id = $1`,
      [earlier.rows[0].id],
    );

    const id = (await start(student, 'wrong')) as string;
    await db.asUser(student, async (sql) => {
      await sql.query(
        `update public.attempt_answers set chosen_idx = 2 where attempt_id = $1`,
        [id],
      );
      await sql.query('select public.score_attempt($1)', [id]);
    });

    const after = await db.admin.query(
      `select a.id, a.score, a.submitted_at, aa.chosen_idx, aa.is_correct
       from public.attempts a join public.attempt_answers aa on aa.attempt_id = a.id
       where a.id = $1`,
      [earlier.rows[0].id],
    );
    expect(after.rows).toEqual(before.rows);
  });

  it('keeps the old rule for ordinary sittings: exactly one parent', async () => {
    await expect(
      db.asUser(student, (sql) =>
        sql.query(`insert into public.attempts (user_id, mode) values ($1, 'practice')`, [student]),
      ),
    ).rejects.toThrow();
    await expect(
      db.asUser(student, (sql) =>
        sql.query(
          `insert into public.attempts (user_id, paper_id, source, mode) values ($1, $2, 'saved', 'practice')`,
          [student, paperId],
        ),
      ),
    ).rejects.toThrow();
  });
});
