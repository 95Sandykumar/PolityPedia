/**
 * The server read behind the pre-pay facts card
 * (issue 62-prepay-card-and-my-purchases).
 *
 * Server only. Every request carries the student's own access token out of the
 * httpOnly session cookie, so Postgres RLS decides every row and the browser
 * never holds a key. Supabase and env are read lazily inside the function, so
 * the build works with no environment variables (web/CLAUDE.md).
 *
 * FIVE SMALL READS, ALL IN PARALLEL, FOR ALL THE SETS ON THE PAGE AT ONCE
 * (design.md B6: the cheapest request is the one never made):
 *
 *   mock_sets         price, teacher, exam
 *   mock_tests        how many tests, how long each
 *   exams             the marking
 *   teacher_exams     the next exam date, for "access until"
 *   mock_set_question_counts()   how many questions (0062)
 *
 * A FAILED READ IS NOT AN EMPTY ONE (issue 54a). Any of the first four
 * answering a non-ok status or throwing makes the whole answer `{ ok: false }`,
 * so a card never shows "0 tests" for a set whose tests were never read.
 *
 * ONE SOFT READ: the question count. It comes from a function that only exists
 * once migration 0062 is applied, and a missing function must not take the
 * price, the tests and the marking down with it. A count that cannot be read
 * becomes `null` with `questionCountFailed: true`, and the card says "Question
 * count unavailable" instead of guessing a number or dropping the row. It is
 * reported, never swallowed.
 *
 * THE PRICE is read from the set row. It is the number `start_set_purchase()`
 * quotes (F-G2), and `test/set-facts.test.ts` proves they are equal. Nothing
 * is sent to the server except set ids.
 */
import { readSupabaseEnv } from '@/lib/auth/env';
import type { AuthSession } from '@/lib/auth/types';
import { readFailed, readOk, type ReadResult } from '@/lib/read-result';
import { isUuid } from '@/lib/set-access/types';
import { buildSetFacts, type ExamFacts, type SetFacts } from './types';

/** A portfolio page shows a teacher's sets, not a catalogue. Same cap as the list. */
const MAX_SETS = 20;

export interface SetFactsOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** Injected in tests, so "access until" is stable. */
  now?: Date;
}

interface SetRow {
  id?: unknown;
  teacher_id?: unknown;
  exam_id?: unknown;
  price_inr?: unknown;
}
interface TestRow {
  set_id?: unknown;
  duration_min?: unknown;
}
interface ExamRow {
  id?: unknown;
  marks_correct?: unknown;
  marks_wrong?: unknown;
  marking_unverified?: unknown;
}
interface TeacherExamRow {
  teacher_id?: unknown;
  exam_id?: unknown;
  next_exam_date?: unknown;
}
interface CountRow {
  set_id?: unknown;
  question_count?: unknown;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function wholeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Postgres `numeric` can arrive as a string; a number is a number either way. */
function numeric(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** `in.(a,b,c)` for ids that have already been checked to be UUIDs. */
function inList(ids: readonly string[]): string {
  return `in.(${ids.join(',')})`;
}

export async function readSetFacts(
  session: AuthSession | null,
  setIds: readonly string[],
  options: SetFactsOptions = {},
): Promise<ReadResult<Record<string, SetFacts>>> {
  const ids = [...new Set(setIds.filter((id) => isUuid(id)))].slice(0, MAX_SETS);
  const env = readSupabaseEnv(options.env ?? process.env);
  // Nothing to read, or nowhere to read it: an OK empty answer. The page shows
  // its own "not configured" state before it ever gets here.
  if (!session || ids.length === 0 || !env) return readOk<Record<string, SetFacts>>({});

  const doFetch: typeof fetch = (...args) => (options.fetchImpl ?? fetch)(...args);
  const headers = {
    apikey: env.anonKey,
    authorization: 'Bearer ' + session.accessToken,
    'content-type': 'application/json',
  };

  /** A read that THROWS on any non-ok status, so a failure is never an empty list. */
  async function rows<T>(path: string): Promise<T[]> {
    const res = await doFetch(`${env!.url}${path}`, { headers });
    if (!res.ok) throw new Error('read failed');
    const body: unknown = await res.json();
    return Array.isArray(body) ? (body as T[]) : [];
  }

  /**
   * The question counts. A failure here does not fail the card, but it is
   * REPORTED (`failed: true`) and never turned into an empty list: the card
   * then says "Question count unavailable" instead of dropping the row.
   */
  async function counts(): Promise<{ rows: CountRow[]; failed: boolean }> {
    try {
      const res = await doFetch(`${env!.url}/rest/v1/rpc/mock_set_question_counts`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ for_sets: ids }),
      });
      if (res.ok) {
        const body: unknown = await res.json();
        if (Array.isArray(body)) return { rows: body as CountRow[], failed: false };
      }
    } catch {
      // Falls through to the failed answer below.
    }
    return { rows: [], failed: true };
  }

  try {
    const sets = await rows<SetRow>(
      `/rest/v1/mock_sets?select=id,teacher_id,exam_id,price_inr&id=${inList(ids)}`,
    );

    const readable = sets.flatMap((row) => {
      const id = text(row.id);
      const teacherId = text(row.teacher_id);
      const examId = text(row.exam_id);
      const price = wholeNumber(row.price_inr);
      return id && teacherId && examId && price !== null
        ? [{ id, teacherId, examId, price }]
        : [];
    });
    if (readable.length === 0) return readOk<Record<string, SetFacts>>({});

    const readableIds = readable.map((one) => one.id);
    const teacherIds = [...new Set(readable.map((one) => one.teacherId))];
    const examIds = [...new Set(readable.map((one) => one.examId))];

    const [tests, exams, teacherExams, countAnswer] = await Promise.all([
      rows<TestRow>(`/rest/v1/mock_tests?select=set_id,duration_min&set_id=${inList(readableIds)}`),
      rows<ExamRow>(
        `/rest/v1/exams?select=id,marks_correct,marks_wrong,marking_unverified&id=${inList(examIds)}`,
      ),
      rows<TeacherExamRow>(
        `/rest/v1/teacher_exams?select=teacher_id,exam_id,next_exam_date&teacher_id=${inList(teacherIds)}`,
      ),
      counts(),
    ]);

    const durations = new Map<string, number[]>();
    for (const test of tests) {
      const setId = text(test.set_id);
      const minutes = wholeNumber(test.duration_min);
      if (!setId || minutes === null) continue;
      durations.set(setId, [...(durations.get(setId) ?? []), minutes]);
    }

    const examById = new Map<string, ExamFacts>();
    for (const exam of exams) {
      const id = text(exam.id);
      if (!id) continue;
      examById.set(id, {
        marksCorrect: numeric(exam.marks_correct),
        marksWrong: numeric(exam.marks_wrong),
        markingUnverified: exam.marking_unverified === true,
      });
    }

    const examDate = new Map<string, string>();
    for (const row of teacherExams) {
      const teacherId = text(row.teacher_id);
      const examId = text(row.exam_id);
      const date = text(row.next_exam_date);
      if (teacherId && examId && date) examDate.set(`${teacherId}|${examId}`, date);
    }

    const questionCount = new Map<string, number>();
    for (const row of countAnswer.rows) {
      const setId = text(row.set_id);
      const count = wholeNumber(row.question_count);
      if (setId && count !== null) questionCount.set(setId, count);
    }

    const out: Record<string, SetFacts> = {};
    for (const one of readable) {
      out[one.id] = buildSetFacts({
        setId: one.id,
        priceInr: one.price,
        durations: durations.get(one.id) ?? [],
        questionCount: questionCount.get(one.id) ?? null,
        // A failed request, or a live set the function gave no row for: either
        // way the number is not known, and the card says so.
        questionCountFailed: countAnswer.failed || !questionCount.has(one.id),
        exam: examById.get(one.examId) ?? null,
        nextExamDate: examDate.get(`${one.teacherId}|${one.examId}`) ?? null,
        ...(options.now ? { now: options.now } : {}),
      });
    }
    return readOk(out);
  } catch {
    // The reason is deliberately dropped: it is a server-side detail and the
    // card names no table, column or key.
    return readFailed<Record<string, SetFacts>>();
  }
}
