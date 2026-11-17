/**
 * `/saved/practise/[attemptId]`: one practice sitting of the student's saved
 * questions (issue 73-practise-saved-session).
 *
 * Reuses the EXISTING question player: answer and explanation after each
 * question, and the result page (ticket 56) on finish. What differs from a
 * paper's play page is only where the questions come from.
 *
 * A page view only READS. The sitting was created by the Start tap on Saved,
 * so reloading this page, or opening its link twice, never makes a second one.
 *
 * The answer key and the teacher's prose are read for the sitting's own
 * questions only, through the guarded functions (0030, 0037). While the
 * student has an open exam the page shows a plain message and no question.
 */
import { ListChecks } from 'lucide-react';
import { PracticePlayer } from '@/components/practice-player';
import { ReadError } from '@/components/read-error';
import { BackLink, EmptyState, PageHeader } from '@/components/student-ui';
import { readStudentContext } from '@/lib/follows/student-page';
import { plain, type MessageKey } from '@/lib/i18n';
import { readSavedSessionPage } from '@/lib/saved-session/student-page';

export default async function SavedPractisePage({
  params,
}: {
  params: Promise<{ attemptId: string }>;
}) {
  const { attemptId } = await params;
  const { session, configured, mode } = await readStudentContext();

  const page = configured ? await readSavedSessionPage(session, attemptId) : null;

  const message = (key: MessageKey) => (
    <EmptyState Icon={ListChecks} text={plain(key, mode)} />
  );

  return (
    <section className="flex flex-col gap-3">
      <BackLink href="/saved" mode={mode} labelKey="saved.sessionBack" />
      <PageHeader titleKey="saved.sessionTitle" mode={mode} />

      {page === null ? (
        message('player.notConfigured')
      ) : page.state === 'ready' ? (
        <PracticePlayer
          questions={page.questions}
          attemptId={page.attemptId}
          mode={mode}
          startedAnswers={page.answers}
          // The result page's "Next test" goes back to the Saved list: the next
          // thing to do is to look at what is still saved.
          nextHref="/saved"
          // A saved sitting has no paper or test to review (ticket 57), so the
          // result page draws no review button.
          reviewHref={null}
          // A right answer here moves the question up the 1, 3, 7 day review
          // ladder (issue 74). No other sitting does that.
          scheduleReviews
        />
      ) : page.state === 'failed' ? (
        <ReadError mode={mode} />
      ) : page.state === 'locked' ? (
        message('saved.sessionLocked')
      ) : page.state === 'finished' ? (
        message('saved.sessionFinished')
      ) : (
        message('saved.sessionMissing')
      )}
    </section>
  );
}
