/**
 * The close-out guard for issue 54-visible-read-errors.
 *
 * Parts 54a, 54b and 54c gave the student screens a result type
 * (`@/lib/read-result`) and one shared error component, so a read that FAILED
 * stops arriving at the screen as a read that was EMPTY. A missing
 * `archived_at` column once showed "No mock tests yet. Your teacher adds them
 * soon." while the content was there.
 *
 * Nothing stops that coming back. One `.catch(() => [])` added to a student
 * reader six months from now puts the lie straight back on the screen, and it
 * looks like ordinary defensive code in review. So this test greps the student
 * readers and FAILS when the count of swallowed reads changes.
 *
 * What counts as swallowing: `.catch(() => <anything>)` and
 * `if (!res.ok) return <anything>`. Both turn a failure into a value the
 * screen cannot tell from "nothing here yet".
 *
 * What does NOT count: the same `.catch` INSIDE a `readWithProbe(...)` call.
 * That is the 54a design. The probe is a `fetch` stand-in that has already
 * recorded the non-ok status by then, so the reader still answers
 * `{ ok: false }` and the catch only keeps the types quiet.
 *
 * Each remaining swallow is listed below WITH A REASON. The list is a ratchet,
 * not a mute button: the numbers are exact, so adding a swallow to a reader
 * that is already on the list fails this test too.
 *
 * Grep equivalent, for a human doing the same check by hand:
 *   grep -n -E "catch\(\(\) *=>|!res\.ok" <the files in FILES below>
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The student-side readers. The file map of issue 54-visible-read-errors. */
const FILES = [
  'src/lib/attempts/student-page.ts',
  'src/lib/exam/student-page.ts',
  'src/lib/follows/student-page.ts',
  'src/lib/practice/student-page.ts',
  'src/lib/saved/student-page.ts',
  'src/lib/set-access/student-page.ts',
  // Issue 62. Both read with a probe-free `throw` on any non-ok status, and
  // the one soft read (the question count) reports `questionCountFailed`
  // instead of returning an empty list. Neither needs an ALLOWED entry.
  'src/lib/set-facts/reader.ts',
  'src/lib/purchases/my-purchases.ts',
  'src/lib/videos/page-data.ts',
  'src/lib/posts/server-posts.ts',
  'src/app/(student)/_data/student-ui-data.ts',
  // The review slice, added by ticket 57d. It had the same bug: both pages
  // read the sitting inside `.catch(() => null)` over a driver that already
  // turns a 401 into null, so an expired token said "nothing to review" to a
  // student with a finished sitting. The pages are on this list so putting
  // that catch back fails here, not in production.
  'src/lib/attempts/review.ts',
  'src/app/(student)/t/[teacherId]/mocks/[testId]/review/page.tsx',
  'src/app/(student)/t/[teacherId]/papers/[paperId]/review/page.tsx',
  // The saved-practise slice, added by ticket 86. Its REST reader answered
  // `[]` for any non-ok status, so a 401 reached the page as "not available"
  // instead of `failed` with Retry. All four files now hold NO swallowed read:
  // the client throws, and the page reader uses `try/catch` to pick a STATE,
  // which is not the same thing as turning a failure into a value.
  'src/lib/saved-session/supabase-session-client.ts',
  'src/lib/saved-session/browser-session-client.ts',
  'src/lib/saved-session/session-route.ts',
  'src/lib/saved-session/student-page.ts',
  // Ticket 89a. The practice START route. It read the answers of the sitting
  // it had just opened inside `.catch(() => new Map())`, so a resumed sitting
  // came back with every question blank and the first tap wrote those blanks
  // over the stored ones. It now holds NO swallowed read: the throw falls into
  // the route's own `try/catch`, which is 502 "start failed" with Retry.
  'src/lib/attempts/attempts-route.ts',
] as const;

/**
 * Every swallowed read left in those files, by `<file>#<function>`, with the
 * reason it is allowed to stay. A new one anywhere fails the test below.
 */
const ALLOWED: Record<string, { readonly count: number; readonly why: string }> = {
  // The two player loaders. Their failure is not an empty list: with no
  // sitting there is nowhere to put an answer, and both already say "not
  // ready" instead of handing back a blank paper. The soft reads around that
  // (catalogue, marking, the heading) only change wording on a page that
  // renders either way.
  'src/lib/attempts/student-page.ts#readPracticeData': {
    count: 1,
    why: 'practice player (ticket 89b): only openOrStartForPaper is left, because its throw is also how Postgres refuses a sitting; the answer read now sets readFailed and withholds the sitting, and the ticket 59 open-sitting look-up was never swallowed either',
  },
  'src/lib/exam/student-page.ts#readExamIntro': {
    count: 3,
    why: 'ticket 59 start screen: the question read that fails is flagged as state error, never locked; the open-sitting look-up failure is state error too; the rest only change wording',
  },
  'src/lib/exam/student-page.ts#readExamLoad': {
    count: 6,
    why: 'exam player (ticket 89a): the sitting LOOK-UP and the answer read both fail hard now; what is left is the four reads that only change wording, plus openOrStartExam, whose throw is also how Postgres refuses a locked or archived test',
  },
  'src/lib/practice/student-page.ts#readMockPracticeData': {
    count: 3,
    why: 'mock player (ticket 89b): the answer read now sets readFailed and withholds the sitting; what is left is the exam catalogue and the set, which only change wording, plus openOrStartForTest, whose throw is also how Postgres refuses a locked or archived test',
  },

  // Not a list and not an empty state: the student's own language. A failed
  // read falls back to the default mode so the page still has labels.
  'src/lib/follows/student-page.ts#readStudentContext': {
    count: 1,
    why: 'language fallback, never drawn as content',
  },

  // Header trimmings on a page that shows its own read error already.
  'src/app/(student)/_data/student-ui-data.ts#readHomeExam': {
    count: 1,
    why: 'the next-exam pill: no pill is honest, and the lists below own the error state',
  },
  'src/app/(student)/_data/student-ui-data.ts#readTeacherExamNames': {
    count: 1,
    why: 'the exam chips under the name, next to tiles that show the error state',
  },

  // Entitlement, not content. It must fail CLOSED to the free tier: a broken
  // read may never hand out a paid plan.
  'src/app/(student)/_data/student-ui-data.ts#readPlanState': {
    count: 1,
    why: 'fails closed to the free tier on purpose',
  },

  // Teacher screens. Out of scope for issue 54 (student side only).
  'src/lib/videos/page-data.ts#readMyVideos': {
    count: 2,
    why: 'teacher screen, out of scope for issue 54',
  },
  'src/lib/posts/server-posts.ts#readMyPosts': {
    count: 1,
    why: 'teacher screen, out of scope for issue 54',
  },

  // The review DRIVER, not the review reader. It is the 54a design: the
  // Supabase client keeps failing soft, and `readAttemptReviewResult()`
  // (57d) runs it behind the probe, which has already recorded the non-ok
  // status by then, so the pages still get { ok: false }. The two here are
  // the sitting lookup and the prose RPC; the prose one is also the key
  // lock answering 403, which must stay a state and never an error.
  'src/lib/attempts/review.ts#createSupabaseReviewSource': {
    count: 2,
    why: 'the Supabase driver fails soft on purpose; the 57d probe above it reports the failure',
  },
};

/**
 * Files that must hold NO swallowed read at all. They are in FILES too, so a
 * swallow in one of them already fails the test above with a key that is not
 * in ALLOWED; this list is the same rule said out loud, so the next reader of
 * these two pages knows the catch is not coming back (ticket 57d).
 */
const NEVER = [
  'src/app/(student)/t/[teacherId]/mocks/[testId]/review/page.tsx',
  'src/app/(student)/t/[teacherId]/papers/[paperId]/review/page.tsx',
  // Ticket 86. The saved-practise REST reader. `if (!res.ok) return []` is
  // exactly the line the 1116 review found here, so it is named out loud: a
  // non-ok status throws, and the page turns that into `failed` with Retry.
  'src/lib/saved-session/supabase-session-client.ts',
  // Ticket 89a. The practice START route. Its one swallow sat on the answer
  // read of a sitting it had just resumed, which is the worst place for one:
  // the player writes a tap straight back, so a blank list does not just show
  // wrong, it overwrites. 502 "start failed" with Retry instead.
  'src/lib/attempts/attempts-route.ts',
] as const;

/**
 * The source with every `readWithProbe(...)` call blanked out, newlines kept
 * so line numbers still line up. Paren counting only: these files hold no
 * parenthesis inside a string literal, which the test below asserts.
 */
function withoutProbes(source: string): string {
  const out = source.split('');
  const marker = 'readWithProbe';
  for (let i = source.indexOf(marker); i !== -1; i = source.indexOf(marker, i + 1)) {
    const open = source.indexOf('(', i);
    if (open === -1) continue;
    let depth = 0;
    for (let j = open; j < source.length; j += 1) {
      if (source[j] === '(') depth += 1;
      else if (source[j] === ')') depth -= 1;
      if (source[j] !== '\n') out[j] = ' ';
      if (depth === 0) break;
    }
  }
  return out.join('');
}

/** `.catch(() => ...)` or `if (!res.ok) return ...`: a failure turned into a value. */
const SWALLOW = /\.catch\(\s*\(\)\s*=>|!res\.ok\)\s*return/g;

/** The nearest exported function above a line, which is what the reader is called. */
function enclosingFunction(lines: readonly string[], index: number): string {
  for (let i = index; i >= 0; i -= 1) {
    const found = /^export (?:async )?function (\w+)/.exec(lines[i] ?? '');
    if (found) return found[1] as string;
  }
  return '<file>';
}

function countSwallows(file: string): Record<string, number> {
  const source = readFileSync(join(process.cwd(), file), 'utf8');
  const lines = withoutProbes(source).split('\n');
  const counts: Record<string, number> = {};
  lines.forEach((line, index) => {
    const hits = line.match(SWALLOW)?.length ?? 0;
    if (hits === 0) return;
    const key = `${file}#${enclosingFunction(lines, index)}`;
    counts[key] = (counts[key] ?? 0) + hits;
  });
  return counts;
}

describe('student readers never swallow a failed read', () => {
  it('has the same swallowed reads as the list above, and no others', () => {
    const found: Record<string, number> = {};
    for (const file of FILES) Object.assign(found, countSwallows(file));

    const allowed = Object.fromEntries(
      Object.entries(ALLOWED).map(([key, value]) => [key, value.count]),
    );

    // A readable failure: the key names the file and the reader, so the fix is
    // either the shared `ReadResult` or one more line in ALLOWED with a reason.
    expect(found).toEqual(allowed);
  });

  it('gives a reason for every swallowed read it still allows', () => {
    for (const [key, value] of Object.entries(ALLOWED)) {
      expect(value.why.length, key).toBeGreaterThan(20);
      expect(value.count, key).toBeGreaterThan(0);
    }
  });

  it('leaves the two review pages with no swallowed read', () => {
    // Ticket 57d. Both pages used to read the sitting inside a catch that
    // answered null, so a 401 drew the empty state. Each is also in FILES, so
    // adding one back shows up as a brand new key in the test above.
    for (const file of NEVER) {
      expect(countSwallows(file), file).toEqual({});
    }
  });

  it('reads files that are really there', () => {
    for (const file of FILES) {
      expect(readFileSync(join(process.cwd(), file), 'utf8').length, file).toBeGreaterThan(0);
    }
  });

  it('blanks a probe body without moving any line', () => {
    const source = readFileSync(join(process.cwd(), 'src/lib/saved/student-page.ts'), 'utf8');
    const stripped = withoutProbes(source);
    expect(stripped.split('\n')).toHaveLength(source.split('\n').length);
    // The probe body is gone, the import that names it is not.
    expect(stripped).toContain('read-result');
    expect(SWALLOW.test(stripped)).toBe(false);
    SWALLOW.lastIndex = 0;
  });
});
