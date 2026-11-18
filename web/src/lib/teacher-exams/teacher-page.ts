/**
 * The server reads this slice needs (issue 07-next-exam-date-teacher-shell):
 * the teacher's own Profile page, and the pill on a student's portfolio.
 *
 * Server only. Every read runs HERE, on the server, with the caller's own
 * access token out of the httpOnly session cookie, so Postgres RLS decides the
 * rows and the browser never holds a key.
 *
 * Supabase and env access is lazy: nothing is read at import time, so the
 * build works with no environment variables (web/CLAUDE.md).
 *
 * Every read fails SOFT. A Supabase hiccup gives an empty list and a page that
 * still renders, never a 500 and never a wrong date.
 */
import type { AuthSession } from '@/lib/auth/types';
import { createSupabaseExamsClient } from '@/lib/exams/supabase-exams-client';
import type { Exam } from '@/lib/exams/types';
import { createSupabaseTeacherExamsClient } from './supabase-teacher-exams-client';
import {
  nearestFutureExam,
  nearestFutureExamIn,
  todayIso,
  type NextExam,
  type TeacherExam,
} from './types';

/**
 * Injected in tests only. Production passes nothing and the env is read
 * lazily, so no real key and no network call exists in the suite
 * (web/CLAUDE.md).
 */
export interface ExamReadOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

/** Which exams the answer may come from. Left out = every exam the teacher teaches. */
export interface NextExamOptions extends ExamReadOptions {
  /**
   * Only count down to one of THESE exams (issue 71-exam-countdown-own-exam).
   * Left out is the teacher's own page, where every exam they teach counts.
   * An empty list matches nothing, so a caller that knows the student picked
   * no exam gets no date rather than somebody else's.
   */
  examIds?: readonly string[];
}

function examsClient(session: AuthSession | null, options: ExamReadOptions = {}) {
  return createSupabaseTeacherExamsClient({
    accessToken: session?.accessToken ?? '',
    userId: session?.userId ?? '',
    ...(options.env ? { env: options.env } : {}),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  });
}

/** The exam catalogue, for the chips on the Profile page. */
export async function readExamCatalogue(
  session: AuthSession | null,
  options: ExamReadOptions = {},
): Promise<Exam[]> {
  if (!session) return [];
  return createSupabaseExamsClient({
    ...(options.env ? { env: options.env } : {}),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  })
    .listExams(session)
    .catch(() => []);
}

/** The caller's own saved rows, so an edit starts from what is there. */
export async function readMyExams(session: AuthSession | null): Promise<TeacherExam[]> {
  if (!session) return [];
  return examsClient(session)
    .listForTeacher(session.userId)
    .catch(() => []);
}

/**
 * The pill for one teacher: the nearest date that has not gone past, with the
 * exam names attached so it can fall back to them when the teacher set no
 * short label. Null when there is nothing to show, which covers "no exams",
 * "no date announced" and "the last date was last month".
 *
 * `today` is a parameter so a test can fix the day; it defaults to the local
 * day of the machine rendering the page.
 *
 * `options.examIds` narrows the answer to the exams the CALLER cares about
 * (issue 71-exam-countdown-own-exam). Home hands over the student's chosen
 * exams, so the countdown can never be for an exam they do not sit. The
 * teacher's own page and the portfolio pill pass nothing and still see every
 * exam that teacher teaches.
 */
export async function readNextExam(
  session: AuthSession | null,
  teacherId: string,
  today: string = todayIso(),
  options: NextExamOptions = {},
): Promise<NextExam | null> {
  if (!session) return null;

  const rows = await examsClient(session, options)
    .listForTeacher(teacherId)
    .catch(() => [] as TeacherExam[]);
  const nearest = options.examIds
    ? nearestFutureExamIn(rows, today, options.examIds)
    : nearestFutureExam(rows, today);
  if (!nearest || nearest.nextExamDate === null) return null;

  // Only now is the catalogue worth a round trip: no date, no pill, no read.
  const catalogue = await readExamCatalogue(session, options);
  const exam = catalogue.find((one) => one.id === nearest.examId);
  if (!exam) return null;

  return {
    label: nearest.label,
    nameEn: exam.nameEn,
    nameHi: exam.nameHi,
    date: nearest.nextExamDate,
  };
}
