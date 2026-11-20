/**
 * ONE marking function for a test inside an exam (88a, from the 1117 review M3).
 *
 * Ticket 49 (migration 0068) let a teacher give ONE test its own marking:
 * `mock_tests.marks_correct` / `marks_wrong`, null meaning "use the exam's".
 * The server `score_attempt` already obeys it. The screens did not, so a
 * +1 / 0 topic test inside a +4 / -1 exam said "+4 per right" and showed a
 * +4 / -1 score while the STORED result was +1 / 0.
 *
 * What these tests pin:
 *
 *  * the override wins when it is set, and a null part falls back to the exam;
 *  * the same three refusals as 0068: a right mark of zero or less is one
 *    mark, a positive wrong mark is no penalty, and anything that is not a
 *    finite number is missing;
 *  * a `marks_wrong` override of EXACTLY 0 is a real choice ("no negative
 *    marking in this test") and is not read as missing;
 *  * the SQL in 0068 still spells the same two clamps, so the client function
 *    and `score_attempt` cannot drift apart without this test going red.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MARKING, markingOf, markingOfTest } from '../types';

/** The +4 / -1 exam every case below sits inside. */
const EXAM = { marksCorrect: 4, marksWrong: -1 };

describe('markingOfTest', () => {
  it('uses the exam when the test sets nothing (a past paper, or an untagged test)', () => {
    expect(markingOfTest(null, EXAM)).toEqual({ marksCorrect: 4, marksWrong: -1 });
    expect(markingOfTest({}, EXAM)).toEqual({ marksCorrect: 4, marksWrong: -1 });
    expect(markingOfTest({ marksCorrect: null, marksWrong: null }, EXAM)).toEqual({
      marksCorrect: 4,
      marksWrong: -1,
    });
  });

  it('lets a +1 / 0 topic test override a +4 / -1 exam (the whole point of 88)', () => {
    expect(markingOfTest({ marksCorrect: 1, marksWrong: 0 }, EXAM)).toEqual({
      marksCorrect: 1,
      marksWrong: 0,
    });
  });

  it('falls back PER HALF: a null part keeps the exam, the other part overrides', () => {
    expect(markingOfTest({ marksCorrect: 2, marksWrong: null }, EXAM)).toEqual({
      marksCorrect: 2,
      marksWrong: -1,
    });
    expect(markingOfTest({ marksCorrect: null, marksWrong: -2 }, EXAM)).toEqual({
      marksCorrect: 4,
      marksWrong: -2,
    });
  });

  it('refuses a right mark of zero or less: one mark, never a zero scheme', () => {
    expect(markingOfTest({ marksCorrect: 0, marksWrong: null }, EXAM).marksCorrect).toBe(1);
    expect(markingOfTest({ marksCorrect: -3, marksWrong: null }, EXAM).marksCorrect).toBe(1);
  });

  it('refuses to PAY for a wrong answer: a positive wrong mark becomes no penalty', () => {
    expect(markingOfTest({ marksCorrect: null, marksWrong: 2 }, EXAM).marksWrong).toBe(0);
  });

  it('keeps a wrong override of exactly 0: "no negative marking in THIS test"', () => {
    expect(markingOfTest({ marksCorrect: null, marksWrong: 0 }, EXAM).marksWrong).toBe(0);
  });

  it('treats a value that is not a finite number as missing, so the exam stands', () => {
    expect(markingOfTest({ marksCorrect: Number.NaN, marksWrong: Number.NaN }, EXAM)).toEqual({
      marksCorrect: 4,
      marksWrong: -1,
    });
    expect(
      markingOfTest({ marksCorrect: Number.POSITIVE_INFINITY, marksWrong: null }, EXAM)
        .marksCorrect,
    ).toBe(4);
  });

  it('falls back to the default scheme with no exam and no override', () => {
    expect(markingOfTest(null, null)).toEqual(DEFAULT_MARKING);
    expect(markingOfTest(undefined, undefined)).toEqual(DEFAULT_MARKING);
  });

  it('is markingOf for an exam with no override, so there is one answer not two', () => {
    for (const exam of [EXAM, { marksCorrect: 1, marksWrong: 0 }, { marksCorrect: null, marksWrong: null }]) {
      expect(markingOfTest(null, exam)).toEqual(markingOf(exam));
    }
  });
});

/**
 * THE DRIFT GUARD. `score_attempt` in 0068 decides the STORED score, this
 * function decides what the student is TOLD. The two must agree, so this test
 * reads the migration and checks the clamps are still the ones above. Edit
 * either side and this goes red.
 */
describe('0068 score_attempt and markingOfTest agree', () => {
  const sql = readFileSync(
    join(process.cwd(), 'supabase/migrations/0068_subjects_topics.sql'),
    'utf8',
  );

  it('still clamps the test override exactly as this function does', () => {
    expect(sql).toContain('marks_right := case when test_right > 0 then test_right else 1 end;');
    expect(sql).toContain('marks_wrong := case when test_wrong < 0 then test_wrong else 0 end;');
  });

  it('still treats a null override as "use the exam"', () => {
    expect(sql).toContain('if test_right is not null then');
    expect(sql).toContain('if test_wrong is not null then');
  });

  it('still keeps the exam-level refusals markingOf applies', () => {
    expect(sql).toContain('if found_right is not null and found_right > 0 then');
    expect(sql).toContain('if found_wrong is not null and found_wrong < 0 then');
  });

  /**
   * The same cases, run through a TINY reading of the SQL branches above
   * rather than through the function, so the expected numbers are not just
   * the function's own output copied into the file.
   */
  it('scores the same numbers the SQL branches would', () => {
    const sqlMarking = (
      test: { marksCorrect: number | null; marksWrong: number | null },
      exam: { marksCorrect: number | null; marksWrong: number | null },
    ) => {
      let right = 1;
      let wrong = 0;
      if (exam.marksCorrect !== null && exam.marksCorrect > 0) right = exam.marksCorrect;
      if (exam.marksWrong !== null && exam.marksWrong < 0) wrong = exam.marksWrong;
      if (test.marksCorrect !== null) right = test.marksCorrect > 0 ? test.marksCorrect : 1;
      if (test.marksWrong !== null) wrong = test.marksWrong < 0 ? test.marksWrong : 0;
      return { marksCorrect: right, marksWrong: wrong };
    };

    const tests = [
      { marksCorrect: null, marksWrong: null },
      { marksCorrect: 1, marksWrong: 0 },
      { marksCorrect: 2, marksWrong: null },
      { marksCorrect: null, marksWrong: -2 },
      { marksCorrect: 0, marksWrong: null },
      { marksCorrect: -3, marksWrong: 3 },
      { marksCorrect: 0.5, marksWrong: -0.25 },
    ];
    const exams = [
      EXAM,
      { marksCorrect: 1, marksWrong: 0 },
      { marksCorrect: null, marksWrong: null },
      { marksCorrect: 0, marksWrong: 5 },
    ];

    for (const test of tests) {
      for (const exam of exams) {
        expect(markingOfTest(test, exam), `${JSON.stringify({ test, exam })}`).toEqual(
          sqlMarking(test, exam),
        );
      }
    }
  });
});
