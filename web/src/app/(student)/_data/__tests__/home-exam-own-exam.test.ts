/**
 * The Home countdown reads the STUDENT'S OWN exam
 * (issue 71-exam-countdown-own-exam).
 *
 * Evidence: persona-2 step 1, gap 10. The card used to take the nearest future
 * date across every exam of every followed teacher, so a UGC NET student who
 * followed a teacher who also teaches CUET was counting down to the CUET date.
 * The number was right and the exam was somebody else's.
 *
 * Definition of done: the nearest future date among the followed teachers'
 * dates FOR THE STUDENT'S CHOSEN EXAMS ONLY, as "N days left". No matching
 * date, no card.
 *
 * `fetch` and the env are injected, so nothing here touches the network and no
 * real key exists in the suite (web/CLAUDE.md). The dates are fixed strings
 * and `today` is handed in, so no test can drift with the clock.
 */
import { describe, expect, it } from 'vitest';
import { readHomeExam } from '../student-ui-data';
import type { AuthSession } from '@/lib/auth/types';
import type { PublicTeacher } from '@/lib/teachers/types';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
};

const SESSION = {
  userId: '11111111-1111-4111-8111-111111111111',
  accessToken: 'student.token',
} as AuthSession;

/** Two exams from the 0004 seed, by their fixed ids. */
const NET = 'a4000001-0000-4000-8000-000000000001';
const CUET = 'a4000001-0000-4000-8000-000000000002';

const GURU = '44444444-4444-4444-8444-444444444444';
const OTHER = '55555555-5555-4555-8555-555555555555';

const TODAY = '2026-12-01';

function teacher(userId: string, displayName: string): PublicTeacher {
  return {
    userId,
    identityMode: 'alias',
    displayName,
    avatarPath: null,
    bioEn: null,
    bioHi: null,
    videosVisible: false,
  };
}

const TEACHERS = [teacher(GURU, 'Polity Guru'), teacher(OTHER, 'Other Guru')];

/** One `exams` catalogue row, as PostgREST sends it. */
function examRow(id: string, code: string, nameEn: string, nameHi: string) {
  return {
    id,
    code,
    name_en: nameEn,
    name_hi: nameHi,
    marks_correct: 2,
    marks_wrong: 0,
    duration_min: 180,
    question_count: 150,
    marking_unverified: false,
  };
}

const CATALOGUE = [
  examRow(NET, 'ugc-net-pol', 'UGC NET Political Science', 'यूजीसी नेट राजनीति विज्ञान'),
  examRow(CUET, 'cuet-pg-pol', 'CUET PG Political Science', 'सीयूईटी पीजी राजनीति विज्ञान'),
];

/** One `teacher_exams` row, as PostgREST sends it. */
function dateRow(examId: string, nextExamDate: string | null, label: string | null = null) {
  return { exam_id: examId, next_exam_date: nextExamDate, label };
}

/**
 * A fake Supabase. `dates` is keyed by teacher id, so the `teacher_id=eq.<id>`
 * filter in the URL picks the rows the real policy would hand back.
 */
function supabase(dates: Record<string, unknown[]>) {
  const urls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    urls.push(url);
    if (url.includes('/rest/v1/teacher_exams')) {
      const found = /teacher_id=eq\.([0-9a-fA-F-]+)/.exec(url);
      return new Response(JSON.stringify(dates[found?.[1] ?? ''] ?? []), { status: 200 });
    }
    if (url.includes('/rest/v1/exams')) {
      return new Response(JSON.stringify(CATALOGUE), { status: 200 });
    }
    return new Response(JSON.stringify([]), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetchImpl, urls };
}

function read(
  examIds: readonly string[],
  dates: Record<string, unknown[]>,
  teachers: readonly PublicTeacher[] = TEACHERS,
) {
  const { fetchImpl, urls } = supabase(dates);
  return {
    urls,
    result: readHomeExam(SESSION, teachers, examIds, { env: ENV, fetchImpl, today: TODAY }),
  };
}

describe('readHomeExam for a student with ONE exam', () => {
  it('skips a nearer date that belongs to an exam the student does not sit', async () => {
    // The CUET date is 11 days away, the NET date is 17. The old reader took
    // the CUET one, which this student will never sit.
    const { result } = read([NET], {
      [GURU]: [dateRow(CUET, '2026-12-12', 'CUET'), dateRow(NET, '2026-12-18', 'NET')],
    });

    const home = await result;
    expect(home?.exam.label).toBe('NET');
    expect(home?.exam.date).toBe('2026-12-18');
    expect(home?.daysLeft).toBe(17);
  });

  it('shows NO card when no followed teacher announced a date for that exam', async () => {
    const { result } = read([NET], {
      [GURU]: [dateRow(CUET, '2026-12-12', 'CUET')],
      [OTHER]: [dateRow(CUET, '2027-01-09', 'CUET')],
    });

    expect(await result).toBeNull();
  });

  it('names the teacher whose date it is, across several teachers', async () => {
    const { result } = read([NET], {
      [GURU]: [dateRow(NET, '2027-06-10', 'NET')],
      [OTHER]: [dateRow(NET, '2026-12-18', 'NET')],
    });

    const home = await result;
    expect(home?.teacherName).toBe('Other Guru');
    expect(home?.exam.date).toBe('2026-12-18');
  });

  it('ignores a date that has gone past, even when it is the only one', async () => {
    const { result } = read([NET], {
      [GURU]: [dateRow(NET, '2026-11-30', 'NET')],
    });

    expect(await result).toBeNull();
  });

  it('keeps a date TODAY, because an exam today has not happened yet', async () => {
    const { result } = read([NET], {
      [GURU]: [dateRow(NET, TODAY, 'NET')],
    });

    const home = await result;
    expect(home?.exam.date).toBe(TODAY);
    expect(home?.daysLeft).toBe(0);
  });

  it('skips a past date of the right exam and takes the future one', async () => {
    const { result } = read([NET], {
      [GURU]: [dateRow(NET, '2020-01-01', 'OLD'), dateRow(CUET, '2026-12-05', 'CUET')],
      [OTHER]: [dateRow(NET, '2027-01-09', 'NET')],
    });

    const home = await result;
    expect(home?.exam.date).toBe('2027-01-09');
    expect(home?.teacherName).toBe('Other Guru');
  });

  it('falls back to the exam name when the teacher set no short label', async () => {
    const { result } = read([NET], {
      [GURU]: [dateRow(NET, '2026-12-18', null)],
    });

    const home = await result;
    expect(home?.exam.label).toBeNull();
    expect(home?.exam.nameEn).toBe('UGC NET Political Science');
    expect(home?.exam.nameHi).toBe('यूजीसी नेट राजनीति विज्ञान');
  });
});

describe('readHomeExam for a student with TWO exams', () => {
  it('takes the nearest of the two, whichever exam that is', async () => {
    const { result } = read([NET, CUET], {
      [GURU]: [dateRow(CUET, '2026-12-12', 'CUET'), dateRow(NET, '2026-12-18', 'NET')],
    });

    const home = await result;
    expect(home?.exam.label).toBe('CUET');
    expect(home?.daysLeft).toBe(11);
  });

  it('still drops an exam that is on neither of their two lists', async () => {
    const OTHER_EXAM = 'a4000001-0000-4000-8000-000000000009';
    const { result } = read([NET, CUET], {
      [GURU]: [dateRow(OTHER_EXAM, '2026-12-02', 'PGT')],
      [OTHER]: [dateRow(NET, '2026-12-18', 'NET')],
    });

    const home = await result;
    expect(home?.exam.label).toBe('NET');
  });
});

describe('readHomeExam for a student with NO exam chosen', () => {
  it('shows no card, and makes no read at all', async () => {
    const { result, urls } = read([], {
      [GURU]: [dateRow(NET, '2026-12-18', 'NET')],
    });

    expect(await result).toBeNull();
    expect(urls).toEqual([]);
  });
});

describe('readHomeExam when there is nothing to read', () => {
  it('shows no card when the student follows nobody', async () => {
    const { result, urls } = read([NET], {}, []);

    expect(await result).toBeNull();
    expect(urls).toEqual([]);
  });

  it('shows no card when the date read is down', async () => {
    const fetchImpl = (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;

    const home = await readHomeExam(SESSION, TEACHERS, [NET], {
      env: ENV,
      fetchImpl,
      today: TODAY,
    });

    expect(home).toBeNull();
  });
});
