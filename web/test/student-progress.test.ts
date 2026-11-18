/**
 * Issue 70a-progress-schema (migration 0073_student_progress.sql): the
 * caller-only progress function behind "Your progress" in Me (ticket 70).
 *
 * `public.student_progress()` returns EXACTLY ONE ROW for whoever calls it:
 * tests taken, answers given, answers right, accuracy, the current streak and
 * a 14-day activity strip. One call, so the Me section is one query (B8).
 *
 * WHAT THIS FILE PROVES
 *   1. a brand new student gets a row of zeros and 14 zero days, never an
 *      error and never an empty result (the Me section must be able to tell
 *      "nothing yet" from "failed to load"),
 *   2. tests taken counts SUBMITTED sittings only,
 *   3. accuracy is right over given, rounded, and a marked-for-later question
 *      is not an answer,
 *   4. the streak: today-anchored, yesterday-anchored (still alive), dead
 *      after a whole missed day, and reset by a gap,
 *   5. the day boundary is MIDNIGHT IST and not midnight UTC,
 *   6. student A reads none of student B's numbers, and a visitor who is not
 *      signed in cannot call the function at all.
 *
 * Seed with `db.admin` (bypasses RLS and the 0031 guards, which return early
 * for any role that is not `anon` / `authenticated`), read with `db.asUser`,
 * so Postgres evaluates every policy and every grant for real.
 *
 * Every seeded moment is relative to the DATABASE's own `public.ist_today()`,
 * so these tests do not drift when the machine clock moves.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './db';

let db: TestDb;
let teacher: string;
let paper: string;
/** Four live questions on that paper. One answer row per (attempt, question). */
let questions: string[];
/** A fresh student per test, so one test's rows cannot leak into the next. */
let student: string;

/** UGC NET, from the 0004 seed. */
const NET = 'a4000001-0000-4000-8000-000000000001';
const OPTIONS = JSON.stringify(['Lok Sabha', 'Rajya Sabha', 'Both', 'Neither']);

interface ProgressRow {
  tests_taken: number;
  answers_given: number;
  answers_right: number;
  accuracy_percent: number;
  current_streak: number;
  activity: { day: string; answered: number }[];
}

/** A sitting of the shared paper. `dayOffset` is IST days from today. */
async function startAttempt(
  userId: string,
  dayOffset: number,
  submitted: boolean,
): Promise<string> {
  const res = await db.admin.query<{ id: string }>(
    `insert into public.attempts
       (user_id, paper_id, mode, started_at, submitted_at, score)
     values (
       $1, $2, 'practice',
       (((public.ist_today() + $3::int)::timestamp + time '09:00') at time zone 'Asia/Kolkata'),
       case when $4::boolean
         then (((public.ist_today() + $3::int)::timestamp + time '09:30') at time zone 'Asia/Kolkata')
         else null end,
       case when $4::boolean then 10 else null end
     )
     returning id`,
    [userId, paper, dayOffset, submitted],
  );
  return res.rows[0].id;
}

/** One answered question, at `timeIst` on the IST day `dayOffset` from today. */
async function answer(
  attemptId: string,
  questionIndex: number,
  dayOffset: number,
  timeIst: string,
  correct: boolean,
): Promise<void> {
  await db.admin.query(
    `insert into public.attempt_answers
       (attempt_id, question_id, chosen_idx, is_correct, answered_at)
     values (
       $1, $2, $3, $4,
       (((public.ist_today() + $5::int)::timestamp + $6::time) at time zone 'Asia/Kolkata')
     )`,
    [attemptId, questions[questionIndex], correct ? 1 : 0, correct, dayOffset, timeIst],
  );
}

/** "Marked for later": no chosen option, so no verdict either (0013). */
async function markOnly(attemptId: string, questionIndex: number, dayOffset: number): Promise<void> {
  await db.admin.query(
    `insert into public.attempt_answers
       (attempt_id, question_id, chosen_idx, is_correct, marked, answered_at)
     values (
       $1, $2, null, null, true,
       (((public.ist_today() + $3::int)::timestamp + time '10:00') at time zone 'Asia/Kolkata')
     )`,
    [attemptId, questions[questionIndex], dayOffset],
  );
}

/** One answered question at a RAW UTC instant, to pin the day boundary down. */
async function answerAtUtc(
  attemptId: string,
  questionIndex: number,
  dayOffset: number,
  timeUtc: string,
): Promise<void> {
  await db.admin.query(
    `insert into public.attempt_answers
       (attempt_id, question_id, chosen_idx, is_correct, answered_at)
     values (
       $1, $2, 1, true,
       (((public.ist_today() + $3::int)::timestamp + $4::time) at time zone 'UTC')
     )`,
    [attemptId, questions[questionIndex], dayOffset, timeUtc],
  );
}

/** One sitting on `dayOffset` with one answer on the same day. */
async function sitOnDay(userId: string, dayOffset: number, correct = true): Promise<void> {
  const attemptId = await startAttempt(userId, dayOffset, true);
  await answer(attemptId, 0, dayOffset, '10:00', correct);
}

/** Read the caller's own progress, through RLS and the real grant. */
function progress(userId: string): Promise<ProgressRow[]> {
  return db.asUser(userId, async (sql) => {
    const res = await sql.query<ProgressRow>(`select * from public.student_progress()`);
    return res.rows;
  });
}

/** The strip cell `dayOffset` IST days from today. */
function cell(row: ProgressRow, dayOffset: number): { day: string; answered: number } {
  return row.activity[row.activity.length - 1 + dayOffset];
}

beforeAll(async () => {
  db = await createTestDb();
  teacher = await db.createUser();

  await db.admin.query(
    `insert into public.teachers (user_id, identity_mode, alias, status)
     values ($1, 'alias', 'Polity Guru', 'approved')`,
    [teacher],
  );
  const paperRes = await db.admin.query<{ id: string }>(
    `insert into public.papers
       (teacher_id, exam_id, year, label, pdf_questions_path, status)
     values ($1, $2, 2024, 'Shift 1', 'papers/q.pdf', 'live')
     returning id`,
    [teacher, NET],
  );
  paper = paperRes.rows[0].id;

  questions = [];
  for (let number = 1; number <= 4; number += 1) {
    const res = await db.admin.query<{ id: string }>(
      `insert into public.questions
         (teacher_id, paper_id, number, stem, options, correct_idx, checked, status)
       values ($1, $2, $3, 'Which house is the Council of States?', $4::jsonb, 1, true, 'live')
       returning id`,
      [teacher, paper, number, OPTIONS],
    );
    questions.push(res.rows[0].id);
  }
});

beforeEach(async () => {
  student = await db.createUser();
});

afterAll(async () => {
  await db.close();
});

describe('student_progress(): the empty state', () => {
  it('gives a new student one row of zeros, not an empty result', async () => {
    const rows = await progress(student);

    expect(rows).toHaveLength(1);
    expect(rows[0].tests_taken).toBe(0);
    expect(rows[0].answers_given).toBe(0);
    expect(rows[0].answers_right).toBe(0);
    expect(rows[0].accuracy_percent).toBe(0);
    expect(rows[0].current_streak).toBe(0);
  });

  it('gives a new student a 14 day strip of zeros, ending today', async () => {
    const [row] = await progress(student);

    expect(row.activity).toHaveLength(14);
    expect(row.activity.every((day) => day.answered === 0)).toBe(true);

    const today = await db.admin.query<{ day: string }>(
      `select public.ist_today()::text as day`,
    );
    expect(cell(row, 0).day).toBe(today.rows[0].day);
    expect(row.activity.map((day) => day.day)).toEqual(
      [...row.activity].map((day) => day.day).sort(),
    );
  });
});

describe('student_progress(): tests taken and accuracy', () => {
  it('counts submitted sittings only', async () => {
    await sitOnDay(student, 0);
    await sitOnDay(student, -1);
    const open = await startAttempt(student, 0, false);
    await answer(open, 1, 0, '11:00', true);

    const [row] = await progress(student);

    expect(row.tests_taken).toBe(2);
  });

  it('is right answers over answers given, rounded to a whole percent', async () => {
    const attemptId = await startAttempt(student, 0, true);
    await answer(attemptId, 0, 0, '10:00', true);
    await answer(attemptId, 1, 0, '10:01', true);
    await answer(attemptId, 2, 0, '10:02', false);

    const [row] = await progress(student);

    expect(row.answers_given).toBe(3);
    expect(row.answers_right).toBe(2);
    // 2/3 = 66.67, rounded to 67.
    expect(row.accuracy_percent).toBe(67);
  });

  it('does not count a question that is only marked for later', async () => {
    const attemptId = await startAttempt(student, 0, true);
    await answer(attemptId, 0, 0, '10:00', true);
    await markOnly(attemptId, 1, 0);

    const [row] = await progress(student);

    expect(row.answers_given).toBe(1);
    expect(row.accuracy_percent).toBe(100);
    expect(cell(row, 0).answered).toBe(1);
  });

  it('counts answers from an open sitting too, the way the streak does', async () => {
    const open = await startAttempt(student, 0, false);
    await answer(open, 0, 0, '10:00', true);

    const [row] = await progress(student);

    expect(row.tests_taken).toBe(0);
    expect(row.answers_given).toBe(1);
    expect(row.current_streak).toBe(1);
  });
});

describe('student_progress(): the streak', () => {
  it('counts the days in a row that end today', async () => {
    await sitOnDay(student, 0);
    await sitOnDay(student, -1);
    await sitOnDay(student, -2);

    const [row] = await progress(student);

    expect(row.current_streak).toBe(3);
  });

  it('counts two sittings on one day as one day of streak', async () => {
    await sitOnDay(student, 0);
    const second = await startAttempt(student, 0, true);
    await answer(second, 1, 0, '21:00', true);

    const [row] = await progress(student);

    expect(row.current_streak).toBe(1);
    expect(cell(row, 0).answered).toBe(2);
  });

  it('stops at a gap day', async () => {
    await sitOnDay(student, 0);
    await sitOnDay(student, -1);
    // Day -2 missed.
    await sitOnDay(student, -3);
    await sitOnDay(student, -4);

    const [row] = await progress(student);

    expect(row.current_streak).toBe(2);
  });

  it('is still alive when the last answer was yesterday', async () => {
    await sitOnDay(student, -1);
    await sitOnDay(student, -2);

    const [row] = await progress(student);

    expect(row.current_streak).toBe(2);
    expect(cell(row, 0).answered).toBe(0);
  });

  it('is over when a whole day was missed', async () => {
    await sitOnDay(student, -2);
    await sitOnDay(student, -3);
    await sitOnDay(student, -4);

    const [row] = await progress(student);

    expect(row.current_streak).toBe(0);
    expect(row.answers_given).toBe(3);
  });

  it('does not count a sitting with no answer in it', async () => {
    await startAttempt(student, 0, false);

    const [row] = await progress(student);

    expect(row.current_streak).toBe(0);
  });
});

describe('student_progress(): the India day boundary', () => {
  it('splits two answers one minute apart across midnight IST', async () => {
    const yesterday = await startAttempt(student, -1, true);
    await answer(yesterday, 0, -1, '23:59', true);
    const today = await startAttempt(student, 0, true);
    await answer(today, 0, 0, '00:01', true);

    const [row] = await progress(student);

    expect(cell(row, -1).answered).toBe(1);
    expect(cell(row, 0).answered).toBe(1);
    expect(row.current_streak).toBe(2);
  });

  it('puts 20:00 UTC yesterday on TODAY, because that is 01:30 IST', async () => {
    const attemptId = await startAttempt(student, -1, true);
    await answerAtUtc(attemptId, 0, -1, '20:00');

    const [row] = await progress(student);

    expect(cell(row, 0).answered).toBe(1);
    expect(cell(row, -1).answered).toBe(0);
    expect(row.current_streak).toBe(1);
  });

  it('keeps a 23:00 IST answer on its own day and not the next', async () => {
    const attemptId = await startAttempt(student, -1, true);
    await answer(attemptId, 0, -1, '23:00', true);

    const [row] = await progress(student);

    expect(cell(row, -1).answered).toBe(1);
    expect(cell(row, 0).answered).toBe(0);
    expect(row.current_streak).toBe(1);
  });
});

describe('student_progress(): it is the CALLER only', () => {
  it('reads none of another student other than the caller', async () => {
    const other = await db.createUser();
    await sitOnDay(other, 0);
    await sitOnDay(other, -1);
    const attemptId = await startAttempt(other, 0, true);
    await answer(attemptId, 1, 0, '12:00', false);

    const mine = await progress(student);
    const theirs = await progress(other);

    expect(mine[0]).toMatchObject({
      tests_taken: 0,
      answers_given: 0,
      answers_right: 0,
      current_streak: 0,
    });
    expect(theirs[0]).toMatchObject({
      tests_taken: 3,
      answers_given: 3,
      answers_right: 2,
      current_streak: 2,
    });
  });

  it('is not callable by a visitor who is not signed in', async () => {
    await expect(
      db.asAnon((sql) => sql.query(`select * from public.student_progress()`)),
    ).rejects.toThrow(/permission denied/i);
  });
});
