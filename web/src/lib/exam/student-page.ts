/**
 * The server read behind timed EXAM mode (issue 18-exam-mode).
 *
 * Server only. Every read runs HERE, with the student's own access token out
 * of the httpOnly session cookie, so Postgres RLS decides the rows and the
 * browser never holds a key. A locked test hands this page ZERO questions
 * (`0016_set_access.sql`) and no sitting at all
 * (`attempts_mock_needs_access` in `0017`).
 *
 * Supabase and env access is lazy: nothing is read at import time, so the
 * build works with no environment variables (web/CLAUDE.md).
 *
 * TWO RULES THIS FILE EXISTS FOR:
 *
 *  1. F-E5. NO KEY MATERIAL IS READ while the sitting is open (issues
 *     30-exam-key-lock and 36-exam-leaks-close). The column privileges on
 *     `questions.correct_idx` AND `questions.teacher_explanation` are both
 *     revoked, so the question read here carries neither, and
 *     `question_keys()` and `question_explanations()` are asked only once
 *     Postgres says the sitting is submitted. The prose counts as key
 *     material because it names the right option in words. `examQuestions`
 *     still strips the payload, so the rule is stated twice: one is the rule,
 *     the other is the proof.
 *  2. THE CLOCK STARTS HERE. Opening this read creates the sitting with
 *     `deadline_at = now + duration`, or RESUMES the open one, so a refresh
 *     walks back into the same clock instead of buying another hour.
 *
 * ONE REQUEST FOR THE WHOLE PAPER (DESIGN.md section 10). Every question is
 * read once and handed down, so the player never waits for a round trip
 * between two questions, which matters more under a clock than anywhere else.
 */
import type { AuthSession } from '@/lib/auth/types';
import type { Exam } from '@/lib/exams/types';
import { createSupabaseExamClient } from '@/lib/exam/supabase-exam-client';
import { createSupabaseAttemptsClient } from '@/lib/attempts/supabase-attempts-client';
import { createSupabaseMocksClient } from '@/lib/mocks/supabase-mocks-client';
import type { MockTest } from '@/lib/mocks/types';
import { createSupabaseQuestionsClient } from '@/lib/questions/supabase-questions-client';
import type { Question } from '@/lib/questions/types';
import { DEFAULT_MARKING, markingOfTest, practiceHeading } from '@/lib/practice/types';
import { readExamCatalogue } from '@/lib/teacher-exams/teacher-page';
import type { ExamLoadOptions } from './exam-route';
import {
  DEFAULT_DURATION_MIN,
  examQuestions,
  readDurationMin,
  type ExamIntro,
  type ExamLoad,
} from './types';

function clientOptions(session: AuthSession | null) {
  return {
    accessToken: session?.accessToken ?? '',
    userId: session?.userId ?? '',
  };
}

const EMPTY: ExamLoad = {
  questions: [],
  attempt: null,
  answers: [],
  marking: DEFAULT_MARKING,
  heading: '',
  durationMin: DEFAULT_DURATION_MIN,
  revealed: false,
};

/**
 * The exam payload: stripped questions, the timed sitting, its answers so far,
 * the TEST's marking (its own override, else the exam's), the heading and the
 * duration the clock was built from.
 *
 * FOUR READS FAIL SOFT, and they are the ones that only change WORDING on a
 * page that renders either way: the test row, the question list, the exam
 * catalogue and the set. Two more fail soft after submit (the key and the
 * prose), which costs the green ticks on the review and never the score.
 *
 * THE SITTING AND ITS ANSWERS DO NOT (ticket 89a). With no sitting there is
 * nowhere to put an answer, and a resumed sitting with unread answers opens
 * blank and then overwrites what was stored, so both failures stop the load
 * and the route answers 502, which the screen draws with Retry. The one
 * exception is `openOrStartExam`: its throw is also how Postgres refuses a
 * locked or archived test, so that one still becomes the "not ready" payload.
 */
export async function readExamLoad(
  session: AuthSession | null,
  testId: string,
  { topicId, langMode, start = true }: ExamLoadOptions,
): Promise<ExamLoad> {
  if (!session) return EMPTY;

  const mocks = createSupabaseMocksClient(clientOptions(session));

  // The test first, for TWO reasons now: its set leads to the exam whose
  // marking scores the sitting (F-E6), and its `duration_min` is the clock.
  const test = await (mocks.readTest?.(testId) ?? Promise.resolve(null)).catch(
    () => null as MockTest | null,
  );
  const durationMin = readDurationMin(test?.durationMin ?? DEFAULT_DURATION_MIN);

  const questionsClient = createSupabaseQuestionsClient(clientOptions(session));

  const [questions, exams, set] = await Promise.all([
    // NO KEYS. Not "keys that are thrown away later": none are fetched, so
    // there is no moment at which this server holds the answer key of a
    // paper somebody is still sitting (F-E5).
    (
      questionsClient.listForTest?.(testId, topicId, { keys: false }) ?? Promise.resolve([])
    ).catch(() => [] as Question[]),
    readExamCatalogue(session).catch(() => [] as Exam[]),
    test ? mocks.readOne(test.setId).catch(() => null) : Promise.resolve(null),
  ]);

  const exam = set ? exams.find((one) => one.id === set.examId) : undefined;
  // THE TEST's marking, not the exam's (issue 88): a +1 / 0 topic test inside a
  // +4 / -1 exam must score on screen the way `score_attempt` scores it in the
  // database. A test with no override reads the exam exactly as before.
  const marking = markingOfTest(test, exam ?? null);
  const heading = practiceHeading(test, exam ?? null, langMode);

  // `start: false` (the GET load route, ticket 59) is READ ONLY: the open
  // sitting, else the latest submitted one. It never inserts, so re-reading
  // after submit cannot spawn a phantom open sitting with a running clock.
  // Only `start: true` (POST /start) creates or resumes.
  // ONLY THE START SWALLOWS (ticket 89a). The two calls look alike and are
  // not: `openOrStartExam` THROWS when Postgres refuses the INSERT, which is
  // how a locked test (`attempts_mock_needs_access`) and an archived one
  // (`attempts_no_new_on_archived`) say no, so that throw has to become the
  // "not ready" payload below. `findLatestExam` only READS, and PostgREST
  // answers 200 with an empty list when there is genuinely no sitting, so a
  // non-ok status there is a FAILURE and is left to travel: the route answers
  // 502 and the screen offers Retry. Caught, a 401 from an expired token
  // reached the start screen as "your teacher has not set this up".
  const examClient = createSupabaseExamClient(clientOptions(session));
  const attempt = start
    ? await examClient.openOrStartExam({ testId, topicId, durationMin }).catch(() => null)
    : await examClient.findLatestExam({ testId, topicId });

  if (!attempt) {
    // Issue 45-keep-money-and-scores. No sitting could be opened or resumed,
    // and the test (or its set) is archived: say so, instead of handing back
    // an empty paper that reads as "not ready". `attempts_no_new_on_archived`
    // is the gate; this is the clear message in front of it. A student with a
    // finished or open sitting never reaches here, because that sitting opens.
    // Only the TEST being archived counts: an archived set does not stop a
    // buyer sitting its other tests.
    if (start && test?.archivedAt) {
      throw Object.assign(new Error('test archived'), { name: 'TestArchived' });
    }
    return { ...EMPTY, questions: examQuestions(questions, false), marking, heading, durationMin };
  }

  // THE ONE LINE F-E5 TURNS ON. The key is handed over only once Postgres says
  // the sitting is closed, which it says by having a `submitted_at`. Nothing
  // the browser sent is part of that decision.
  const revealed = attempt.submittedAt !== null;

  const [answers, keys, explanations] = await Promise.all([
    // NOT SOFT (ticket 89a). A RESUMED sitting whose answers could not be read
    // would open with every question blank, and the player writes a tap
    // straight back, so the blanks would land on top of what was stored. The
    // throw travels to the route, which answers 502, and the screen offers
    // Retry. A sitting with nothing answered yet is a 200 with an empty list,
    // and that still reads as empty.
    createSupabaseAttemptsClient(clientOptions(session)).listAnswers(attempt.id),
    // THE REVIEW, and only the review, asks for the key. Postgres agrees
    // twice over: the sitting is submitted, so `question_keys()` no longer
    // refuses (issue 30-exam-key-lock). A failure here costs the green ticks
    // on the review, never the score, so it fails soft.
    revealed && questions.length > 0
      ? (questionsClient.readKeys?.(questions.map((one) => one.id)) ??
          Promise.resolve(new Map<string, number>())
        ).catch(() => new Map<string, number>())
      : Promise.resolve(new Map<string, number>()),
    // THE SAME, for the teacher's prose (issue 36-exam-leaks-close). It is no
    // longer a column of the load either, because it names the right option
    // in words. The review accordion asks for it the moment the sitting is
    // closed, and fails soft onto `player.noExplanation` the same way an
    // empty explanation always did.
    revealed && questions.length > 0
      ? (questionsClient.readExplanations?.(questions.map((one) => one.id)) ??
          Promise.resolve(new Map<string, string>())
        ).catch(() => new Map<string, string>())
      : Promise.resolve(new Map<string, string>()),
  ]);

  const reviewed = revealed
    ? questions.map((one) => ({
        ...one,
        correctIdx: keys.get(one.id) ?? null,
        teacherExplanation: explanations.get(one.id) ?? null,
      }))
    : questions;

  return {
    questions: examQuestions(reviewed, revealed),
    attempt,
    answers: [...answers.entries()],
    marking,
    heading,
    durationMin,
    revealed,
  };
}

/**
 * The START SCREEN's read (ticket 59-start-screen-and-submit-confirm).
 *
 * A page view must not write data, so this read NEVER calls
 * `openOrStartExam`: it only asks whether a sitting is already open. The clock
 * starts when the student taps Start, which posts to `/api/tests/<id>/start`
 * and runs `readExamLoad`.
 *
 * The questions are counted here and thrown away: their text does not travel to
 * the browser until Start, so the paper cannot be read before the clock runs.
 *
 * Order of the verdicts: an open sitting always wins (Resume), then an
 * archived TEST (0041 refuses new sittings; an archived set does not stop a
 * buyer), then no readable question (a locked test hands a student zero rows).
 */
export async function readExamIntro(
  session: AuthSession | null,
  testId: string,
  { topicId, langMode }: ExamLoadOptions,
): Promise<ExamIntro> {
  if (!session) {
    return {
      state: 'unconfigured',
      questionCount: 0,
      durationMin: DEFAULT_DURATION_MIN,
      marking: DEFAULT_MARKING,
      heading: '',
    };
  }

  const mocks = createSupabaseMocksClient(clientOptions(session));
  const test = await (mocks.readTest?.(testId) ?? Promise.resolve(null)).catch(
    () => null as MockTest | null,
  );
  const durationMin = readDurationMin(test?.durationMin ?? DEFAULT_DURATION_MIN);

  const questionsClient = createSupabaseQuestionsClient(clientOptions(session));
  // A thrown question read is a FAILURE, not a locked test: a locked test
  // answers 200 with zero rows, so only a throw sets this.
  let readFailed = false;
  const [questions, exams, set, lookup] = await Promise.all([
    (
      questionsClient.listForTest?.(testId, topicId, { keys: false }) ?? Promise.resolve([])
    ).catch(() => {
      readFailed = true;
      return [] as Question[];
    }),
    readExamCatalogue(session).catch(() => [] as Exam[]),
    test ? mocks.readOne(test.setId).catch(() => null) : Promise.resolve(null),
    // A look-up that FAILS is an error, not "nothing open" (ticket 59 review):
    // `{ failed }` is set instead of swallowing it into a null.
    createSupabaseExamClient(clientOptions(session))
      .findOpenExam({ testId, topicId })
      .then((found) => ({ found, failed: false }), () => ({ found: null, failed: true })),
  ]);

  const exam = set ? exams.find((one) => one.id === set.examId) : undefined;
  const base = {
    questionCount: questions.length,
    durationMin,
    // The TEST's marking, so the start screen's "+4 per right, -1 per wrong"
    // line promises the scheme the sitting is actually scored with (issue 88).
    marking: markingOfTest(test, exam ?? null),
    heading: practiceHeading(test, exam ?? null, langMode),
  };

  if (lookup.found) return { ...base, state: 'resume' };
  if (lookup.failed) return { ...base, state: 'error' };
  if (test?.archivedAt) return { ...base, state: 'archived' };
  if (readFailed) return { ...base, state: 'error' };
  if (questions.length === 0) return { ...base, state: 'locked' };
  return { ...base, state: 'ready' };
}
