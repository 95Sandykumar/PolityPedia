/**
 * The Saved list contract (issue 14-saved-list).
 *
 * PRD F-E8: ONE saved list with TWO tags, Wrong and Marked. So a saved thing
 * is a `(questionId, tag)` pair. Issue 74 later gave a Wrong row a review
 * schedule (`dueAt`, `intervalDays`, `repetitions`); the rule for it lives in
 * `schedule.ts` and nowhere else.
 *
 * Supabase sits behind the interfaces at the bottom, so tests fake them: no
 * real network call and no real key anywhere in the suite (web/CLAUDE.md).
 *
 *  * `SavedClient`        -- server side, carries the student's own access
 *                            token, so Postgres RLS (`saved_questions_*_own`)
 *                            decides.
 *  * `BrowserSavedClient` -- the player and the Saved tab. Posts to our own
 *                            route, holds no key.
 *
 * The validation below is a COPY of the SQL constraints in 0014, on purpose:
 * the database is the gate, and this keeps a bad shape out of the REST call.
 */

import { reviewPath } from '@/lib/attempts/types';
import { mockReviewPath } from '@/lib/set-access/types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The two tags of F-E8, in the order the chips are drawn. */
export type SavedTag = 'wrong' | 'marked';

export const SAVED_TAGS: readonly SavedTag[] = ['wrong', 'marked'];

export function isSavedTag(value: unknown): value is SavedTag {
  return typeof value === 'string' && (SAVED_TAGS as readonly string[]).includes(value);
}

/** Our own route the player and the Saved tab post to. Holds no key. */
export const SAVED_PATH = '/api/saved';

/**
 * One row of the Saved tab: the saved pair plus the bits of the question the
 * list needs to draw a row and open the player.
 *
 * The question fields come from the embedded `questions` row, so they are
 * already filtered by `questions_select_live`: a draft question cannot appear
 * here at all.
 */
export interface SavedItem {
  questionId: string;
  tag: SavedTag;
  /** When it was first saved. Null only if Postgres ever hands back nothing. */
  createdAt: string | null;
  teacherId: string;
  /** Null for a mock-test question (issue 15), which has no paper to open. */
  paperId: string | null;
  /**
   * The mock test the question belongs to, or null for a past-paper question.
   * Exactly one of `paperId` and `testId` is set, the same XOR as
   * `questions_one_parent_check`. Added by issue 72 so a mock question has
   * somewhere to open instead of no link at all.
   */
  testId: string | null;
  number: number;
  stem: string;
  /**
   * The review schedule (issue 74, 0069). Optional so a row built without one
   * is simply "not scheduled": only Wrong rows carry a due date.
   * `dueAt` is the India midnight that starts the due day.
   */
  dueAt?: string | null;
  intervalDays?: number | null;
  repetitions?: number;
  /**
   * The four options as written. A readable column: 0030 took the privilege
   * on `correct_idx` away, never on `options`, so the card can lay the
   * options out and still have no idea which one is right (issue 72).
   */
  options: readonly string[];
}

/**
 * The answer side of the Saved tab (issue 72-saved-cards-show-answers).
 *
 * Read on the SERVER through `question_keys()` and `question_explanations()`,
 * so what arrives here is already everything the student is allowed and
 * nothing else. A question that is missing from both maps is a question the
 * student may not read the answer to, and the card says so rather than
 * guessing.
 *
 * Plain objects, not `Map`s, so the whole thing crosses the server to client
 * boundary as JSON.
 */
export interface SavedAnswers {
  /** question id -> the right option index, 0 to 3. */
  keys: Readonly<Record<string, number>>;
  /** question id -> the teacher's prose. */
  explanations: Readonly<Record<string, string>>;
  /**
   * True when the whole read was REFUSED because an exam sitting is open
   * (F-E5, 0030). Different from an empty read: the card can say why.
   */
  locked: boolean;
}

export const EMPTY_SAVED_ANSWERS: SavedAnswers = {
  keys: {},
  explanations: {},
  locked: false,
};

/** The right option as text, or null when the student may not read it. */
export function rightOptionOf(item: SavedItem, answers: SavedAnswers): string | null {
  const index = answers.keys[item.questionId];
  if (typeof index !== 'number' || !Number.isInteger(index)) return null;
  const option = item.options[index];
  return typeof option === 'string' && option.length > 0 ? option : null;
}

/** The teacher's prose, or null when there is none or it is not allowed. */
export function explanationOf(item: SavedItem, answers: SavedAnswers): string | null {
  const prose = answers.explanations[item.questionId];
  return typeof prose === 'string' && prose.length > 0 ? prose : null;
}

/**
 * Where "Open" goes, or null when there is nowhere right to go
 * (issue 72, definition of done 3).
 *
 * REVIEW, NEVER PLAY. The old link was `playerPath()`, which is the START
 * route: opening it creates or resumes an `attempts` row, so a student who
 * only wanted to look at one saved question began a sitting of the whole
 * paper. That is persona-1 gap 5 all over again (ticket 57c), so this points
 * at the read-only review and nothing is left behind.
 *
 * AT THAT QUESTION. The review draws every question with `id="q<number>"`, so
 * the fragment lands on the saved one instead of the top of a 100 question
 * paper.
 *
 * NULL IS A REAL ANSWER. A row with neither parent cannot be opened anywhere,
 * and the card drops the link rather than offering a dead one.
 */
export function savedOpenPath(item: SavedItem): string | null {
  const anchor = `#q${item.number}`;
  if (item.paperId !== null) return reviewPath(item.teacherId, item.paperId) + anchor;
  if (item.testId !== null) return mockReviewPath(item.teacherId, item.testId) + anchor;
  return null;
}

/** One save or un-save, on its way from the browser to the server. */
export interface SavedWrite {
  questionId: string;
  tag: SavedTag;
  /** The state the student wants, not the state they came from. */
  saved: boolean;
}

/**
 * Validate anything into a `SavedWrite`, or null.
 *
 * Only the three fields below are carried over, so a `userId` in the body is
 * DROPPED right here rather than refused: who owns the row is decided by RLS
 * over the session token, never by a field.
 */
export function readSavedWrite(body: unknown): SavedWrite | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const raw = body as Record<string, unknown>;

  // The id goes into a REST URL, so its shape is checked before that.
  if (typeof raw.questionId !== 'string' || !UUID_RE.test(raw.questionId)) return null;
  if (!isSavedTag(raw.tag)) return null;
  // A real boolean: the string "false" must not read as a yes.
  if (typeof raw.saved !== 'boolean') return null;

  return { questionId: raw.questionId, tag: raw.tag, saved: raw.saved };
}

/**
 * The chip filter. `null` is "no chip picked", which shows BOTH tags, because
 * F-E8 is one list and the chips only narrow it.
 */
export function filterSaved(
  items: readonly SavedItem[],
  tag: SavedTag | null,
): SavedItem[] {
  if (tag === null) return [...items];
  return items.filter((one) => one.tag === tag);
}

/** How many rows carry this tag, for the number on its chip. */
export function countByTag(items: readonly SavedItem[], tag: SavedTag): number {
  let total = 0;
  for (const one of items) if (one.tag === tag) total += 1;
  return total;
}

// --------------------------------------------------------------------------
// The interfaces every outside service hides behind
// --------------------------------------------------------------------------

/** Server side. Carries the student's own access token, so RLS decides. */
export interface SavedClient {
  /** False when the Supabase env vars are missing, so the tab can say so. */
  isConfigured(): boolean;
  /** The caller's own saved list, newest first. Empty on any failure. */
  list(): Promise<SavedItem[]>;
  /** Save one tag. Idempotent: the same save twice is one row (0014). */
  save(questionId: string, tag: SavedTag): Promise<void>;
  /** Drop one tag of one question. The other tag is left alone. */
  remove(questionId: string, tag: SavedTag): Promise<void>;
  /**
   * Move the review schedule of one SAVED WRONG question after an answer
   * (issue 74). A question that is not in Saved is left alone. `correct` is
   * what the player says, the same claim it already writes to
   * `attempt_answers.is_correct`: the server works out no verdict here, so
   * this cannot reveal an answer key (0066).
   */
  review(questionId: string, correct: boolean): Promise<void>;
}

/** Our own route the saved practise sitting reports a right answer to. */
export const REVIEW_PATH = '/api/saved/review';

/** One answer to a saved question, on its way from the browser to the server. */
export interface ReviewWrite {
  questionId: string;
  correct: boolean;
}

/** Validate anything into a `ReviewWrite`, or null. Only these two fields are kept. */
export function readReviewWrite(body: unknown): ReviewWrite | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const raw = body as Record<string, unknown>;
  if (typeof raw.questionId !== 'string' || !UUID_RE.test(raw.questionId)) return null;
  // A real boolean: the string "true" must not read as a yes.
  if (typeof raw.correct !== 'boolean') return null;
  return { questionId: raw.questionId, correct: raw.correct };
}

/** Browser side of the review: the saved practise player. Calls our own route. */
export interface BrowserReviewClient {
  recordAnswer(questionId: string, correct: boolean): Promise<void>;
}

/** Browser side: the player and the Saved tab. Calls our own route. */
export interface BrowserSavedClient {
  /** `saved` is the state the student wants, not the state they came from. */
  setSaved(questionId: string, tag: SavedTag, saved: boolean): Promise<void>;
}
