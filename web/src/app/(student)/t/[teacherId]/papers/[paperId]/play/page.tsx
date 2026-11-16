/**
 * Student practice: `/t/<teacherId>/papers/<paperId>/play`
 * (issue 13-question-player).
 *
 * Its own URL, so Back works and a paper can be shared (DESIGN.md section 7).
 *
 * THIS PAGE ONLY READS (ticket 59-start-screen-and-submit-confirm). It shows a
 * short intro ("N questions, no timer, answers show as you go") and the
 * `attempts` row is created when the student taps Start, at
 * `POST /api/attempts/start`. A sitting already open skips the intro and says
 * Resume. A page view writes no data.
 *
 * V8: past papers are FREE, so there is no plan check and no paywall here.
 * What a student gets is the paper's LIVE questions, one at a time, with the
 * result on the same screen (D3).
 *
 * Every read runs HERE, on the server, with the student's own access token out
 * of the httpOnly session cookie, so Postgres RLS decides: a DRAFT question
 * cannot reach this page, and neither can a paper of a teacher who is not
 * approved yet (V9, Risk 1).
 *
 * The whole paper is read in ONE request and handed down as a prop, so the
 * player never waits between questions (DESIGN.md section 10).
 */
import { PracticeStart } from '@/components/practice-start';
import { BackLink, EmptyState, PageHeader } from '@/components/student-ui';
import { ListChecks } from 'lucide-react';
import { readPracticeData, examNameOf } from '@/lib/attempts/student-page';
import { readStudentContext } from '@/lib/follows/student-page';
import { readLivePapers } from '@/lib/papers/teacher-page';
import { readExamCatalogue } from '@/lib/teacher-exams/teacher-page';
import { plain } from '@/lib/i18n';

export default async function PaperPlayPage({
  params,
}: {
  params: Promise<{ teacherId: string; paperId: string }>;
}) {
  const { teacherId, paperId } = await params;
  const { session, configured, mode } = await readStudentContext();

  const [practice, exams, papers] = configured
    ? await Promise.all([
        // `start: false`: look for an open sitting, create nothing (ticket 59).
        readPracticeData(session, paperId, 'practice', { start: false }),
        readExamCatalogue(session),
        readLivePapers(session, teacherId),
      ])
    : [{ questions: [], attempt: null, answers: [] }, [], []];

  const examName = examNameOf(
    papers.find((one) => one.id === paperId),
    exams,
    mode,
  );

  return (
    <section className="flex flex-col gap-3">
      <BackLink href={`/t/${teacherId}/papers`} mode={mode} labelKey="sui.backToPapers" />
      <PageHeader titleKey="player.title" mode={mode} />

      {!configured ? (
        <EmptyState Icon={ListChecks} text={plain('player.notConfigured', mode)} />
      ) : practice.attempt === null && practice.readFailed ? (
        // The open-sitting look-up failed: an error, not "nothing to sit".
        <EmptyState Icon={ListChecks} text={plain('start.failed', mode)} />
      ) : practice.attempt === null && practice.questions.length === 0 ? (
        // Nothing to sit: no live question and no open sitting.
        <EmptyState Icon={ListChecks} text={plain('player.none', mode)} />
      ) : (
        <PracticeStart
          questions={practice.questions}
          resume={practice.attempt !== null}
          target={{ testId: null, paperId, topicId: null }}
          mode={mode}
          examName={examName}
          // Where the result page's "Next test" goes (ticket 56b). The papers
          // list of this teacher: the next paper is the next thing to do, and
          // the student is already inside that teacher's work.
          nextHref={`/t/${teacherId}/papers`}
          // And where "Review mistakes" goes (ticket 57b): the READ ONLY review
          // of this same paper, which creates no sitting.
          reviewHref={`/t/${teacherId}/papers/${paperId}/review`}
        />
      )}
    </section>
  );
}
