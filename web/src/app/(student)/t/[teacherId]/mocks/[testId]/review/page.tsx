/**
 * Mock test review: `/t/<teacherId>/mocks/<testId>/review` (ticket 57b).
 *
 * THIS IS NOT A START ROUTE, and that is the whole point of it. `play` creates
 * or resumes the `attempts` row; this page creates nothing. Persona-1 gap 5
 * was that "Review" on a finished test opened the PLAYER, so every look at an
 * old paper left a fresh blank sitting behind, and in exam mode it could start
 * a new timed one. The reader of 57a has no write method and this page holds
 * no client, no queue and no `fetch`, so there is nothing here to get wrong
 * later: a page view is a read, by construction.
 *
 * Its own URL, so Back works and a finished test can be re-opened from a list
 * (DESIGN.md section 7). The read runs HERE, on the server, with the student's
 * own access token out of the httpOnly session cookie, so Postgres decides:
 * `attempts_select_own` (0013) hides another student's sitting, and
 * `question_keys()` / `question_explanations()` (0030, 0037) refuse the key
 * and the prose while an exam of the same test is still open.
 *
 * ONE SHAPE FOR EVERY "NOTHING TO SHOW". No submitted sitting, every sitting
 * still open, a sitting that belongs to somebody else, and no session at all
 * ALL draw the same line. The reader already collapses the first three into
 * one null on purpose, and a page that said something different for one of
 * them would hand back exactly the difference 57a hid: whether a sitting
 * exists, and whose it is.
 *
 * A FAILED READ IS NOT ONE OF THEM (ticket 57d). 57b asked the reader inside
 * a catch that answered null, over a Supabase driver that already turns a
 * non-ok reply into null, so an expired token (401) or a dropped connection
 * told a student with a finished sitting that there was nothing to review.
 * (The old shape is not quoted here on purpose: the guard test of issue 54 is
 * a grep, and this page is on its file list.) That is
 * the bug of issue 54 on the one screen 54 did not reach. The read now comes
 * back as a RESULT (`@/lib/read-result`), and a failure draws the shared
 * `ReadError` with Retry. The null line above is untouched: a real "no
 * submitted sitting" and a real "not yours" still produce the same sentence.
 *
 * RETAKE GOES TO `play`, in the mode AND THE TOPIC of the sitting being
 * reviewed, because the start route is the only place a sitting is ever
 * created. `?mode=` alone (57b) retook a topic-filtered sitting as the whole
 * paper, which is a different paper from the one they just sat. `topic_id` is
 * already on the `attempts` row, so the fix is a field on the read and no
 * migration. The list link and the Retake wiring for the rest of the app are
 * ticket 57c.
 */
import { AttemptReviewPanel } from '@/components/attempt-review';
import { ReadError } from '@/components/read-error';
import { BackLink, EmptyState, PageHeader } from '@/components/student-ui';
import { History } from 'lucide-react';
import { readAttemptReviewResult } from '@/lib/attempts/review';
import type { AttemptReview } from '@/lib/attempts/types';
import { readStudentContext } from '@/lib/follows/student-page';
import { mockPlayerPath } from '@/lib/set-access/types';
import { readOk } from '@/lib/read-result';
import { plain } from '@/lib/i18n';

export default async function MockReviewPage({
  params,
}: {
  params: Promise<{ teacherId: string; testId: string }>;
}) {
  const { teacherId, testId } = await params;
  const { session, mode } = await readStudentContext();

  // No session is no token, so there is nothing to read with and nothing to
  // read. That is an OK read of nothing, NOT a failure: no request went out,
  // so there is nothing to retry, and the page keeps the one empty line.
  const read = session
    ? await readAttemptReviewResult({ accessToken: session.accessToken }, { testId })
    : readOk<AttemptReview | null>(null);

  return (
    <section className="flex flex-col gap-3">
      <BackLink href={`/t/${teacherId}/mocks`} mode={mode} labelKey="sui.backToMocks" />
      <PageHeader titleKey="recap.title" mode={mode} />

      {!read.ok ? (
        // The read BROKE. Never the empty line here: "Nothing to review yet"
        // next to a sitting the student finished this morning is the worst
        // thing this screen can say (issue 54, ticket 57d).
        <ReadError mode={mode} />
      ) : read.data ? (
        <AttemptReviewPanel
          review={read.data}
          mode={mode}
          // The start route of the SAME test, in the mode AND the topic they
          // just sat, so Retake gives them the paper they asked to do again
          // and not another one. `mockPlayerPath` is the one builder of this
          // URL (57c), and it leaves the topic out when there is none.
          retakeHref={mockPlayerPath(teacherId, testId, {
            mode: read.data.mode,
            topicId: read.data.topicId ?? undefined,
          })}
        />
      ) : (
        <EmptyState Icon={History} text={plain('recap.none', mode)} />
      )}
    </section>
  );
}
