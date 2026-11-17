/**
 * The Saved tab: `/saved` (issue 14-saved-list).
 *
 * One of the five student tabs (DESIGN.md section 7, D1), and PRD F-E8: ONE
 * saved list with TWO tags, Wrong and Marked.
 *
 * The read runs HERE, on the server, with the student's own access token out
 * of the httpOnly session cookie, so Postgres RLS decides: a student only ever
 * gets their own rows (`saved_questions_select_own`), and only live questions
 * of approved teachers come back with them (`questions_select_live`).
 *
 * The whole list is read in ONE request and handed down, so the two tabs
 * filter what is already in the page and nothing waits for the network
 * (DESIGN.md section 10).
 *
 * Student-ui pass (2026-11-06): a one-line hint under the title says what the
 * page is for.
 */
import { PageHeader } from '@/components/student-ui';
import { SavedList } from '@/components/saved-list';
import { readStudentContext } from '@/lib/follows/student-page';
import { readSavedQuestionsResult } from '@/lib/saved/student-page';
import { readSavedAnswers } from '@/lib/saved/answers';
import { EMPTY_SAVED_ANSWERS } from '@/lib/saved/types';
import { plain } from '@/lib/i18n';

export default async function SavedPage() {
  const { session, configured, mode } = await readStudentContext();
  // `ok` and `data` apart, so a read that FAILED can never reach the list as
  // an empty one (issue 54c-read-errors-saved-practice-media).
  const read = configured
    ? await readSavedQuestionsResult(session)
    : ({ ok: true, data: [] } as const);
  const items = read.ok ? read.data : [];

  // The ANSWER read, and a SECOND read on purpose (issue
  // 72-saved-cards-show-answers). The key and the teacher's prose live behind
  // `question_keys()` and `question_explanations()`, because 0030 and 0037
  // revoked the column privileges, so they cannot ride along with the list
  // above. It fails soft and separately: a refusal here leaves the list whole.
  const answers = items.length > 0 ? await readSavedAnswers(session, items) : EMPTY_SAVED_ANSWERS;

  return (
    <section className="flex flex-col gap-4">
      <PageHeader titleKey="nav.saved" hintKey="sui.savedHint" mode={mode} />

      {/* No keys, or nobody signed in: say so rather than draw an empty list
          that looks like "you have saved nothing". */}
      {configured ? (
        <SavedList
          items={items}
          answers={answers}
          failed={!read.ok}
          mode={mode}
          // The server clock, so "due" reads the same on both renders (issue 74).
          nowIso={new Date().toISOString()}
        />
      ) : (
        <p role="status" className="text-muted-foreground">
          {plain('saved.notConfigured', mode)}
        </p>
      )}
    </section>
  );
}
