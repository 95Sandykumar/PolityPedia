/**
 * Mock test player: `/t/<teacherId>/mocks/<testId>/play`
 *
 *   `?mode=practice` -> issue 17-practice-mode: no timer, result after every tap.
 *   `?mode=exam`     -> issue 18-exam-mode: a timer, and no answer until submit.
 *
 * THIS PAGE ONLY READS (ticket 59-start-screen-and-submit-confirm). It used to
 * create the `attempts` row, and in exam mode start the clock, on page load,
 * so a refresh, a prefetch or a shared link could cost a student a sitting.
 * Now it shows a start screen, and the sitting begins when the student taps
 * Start: `POST /api/tests/<id>/start` for an exam, `POST /api/attempts/start`
 * for practice. A sitting that is already open skips the intro and says Resume.
 * Its own URL, so Back works and a test can be shared (DESIGN.md section 7);
 * `mockPlayerPath()` on the list builds the link, and the mode and the topic
 * ride in the QUERY, so this page reads a choice the student already made
 * rather than guessing one.
 *
 * Every read runs HERE, on the server, with the student's own access token out
 * of the httpOnly session cookie, so Postgres RLS decides. A LOCKED test gets
 * no questions (`0016_set_access.sql`) and no sitting at all
 * (`attempts_mock_needs_access` in `0017`), so it lands on "This test is
 * locked", never on a player with nothing in it. An ARCHIVED test takes no new
 * sitting (`attempts_no_new_on_archived`, 0041) and says so; an archived SET
 * does not stop a buyer.
 *
 * WHY EXAM MODE IS A DIFFERENT COMPONENT. In practice mode the page hands the
 * player whole `Question`s, because D3 shows the result after every tap. In
 * exam mode the question text does not even reach the browser until Start, and
 * `readExamLoad` STRIPS `correct_idx` and `teacher_explanation` before the
 * payload leaves the server (F-E5). The timer is a `deadline_at` in the row,
 * and `0018_exam_mode.sql` refuses a write after it, so the countdown on screen
 * is a courtesy and not the gate. The server stays the deadline gate.
 */
import { ExamStart } from '@/components/exam-start';
import { PracticeStart } from '@/components/practice-start';
import { BackLink, EmptyState, PageHeader } from '@/components/student-ui';
import { ListChecks, Timer } from 'lucide-react';
import { readExamIntro } from '@/lib/exam/student-page';
import { readStudentContext } from '@/lib/follows/student-page';
import { readMockPracticeData } from '@/lib/practice/student-page';
import { readRequestedMode, readTopicFilter } from '@/lib/practice/types';
import { nextSubjectTopic } from '@/lib/practice/subject-practice';
import { readSubjectPractice } from '@/lib/practice/subject-practice-read';
import { isSyllabusPractice, subjectPracticePath } from '@/lib/practice/subject-practice-path';
import { nameOf } from '@/lib/taxonomy/types';
import { plain, type MessageKey } from '@/lib/i18n';

export default async function MockPlayerPage({
  params,
  searchParams,
}: {
  params: Promise<{ teacherId: string; testId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ teacherId, testId }, query] = await Promise.all([params, searchParams]);
  const { session, configured, mode } = await readStudentContext();

  // Fails to PRACTICE: a broken query must never start a timed sitting.
  const attemptMode = readRequestedMode(query.mode);
  // "Full paper" is the absence of a filter, so it is not in the URL at all.
  const topicId = readTopicFilter(query.topic);

  const titleKey = attemptMode === 'exam' ? 'exam.title' : 'mockList.practice';

  // READ ONLY: neither read creates a sitting (ticket 59).
  const [practice, exam] = await Promise.all([
    configured && attemptMode === 'practice'
      ? readMockPracticeData(session, testId, { mode: attemptMode, topicId, langMode: mode, start: false })
      : Promise.resolve(null),
    configured && attemptMode === 'exam'
      ? readExamIntro(session, testId, { topicId, langMode: mode })
      : Promise.resolve(null),
  ]);

  let nextHref = `/t/${teacherId}/mocks`;
  let nextLabel: string | null = null;
  let topicName: string | null = null;
  if (attemptMode === 'practice' && topicId && isSyllabusPractice(query.syllabus) && session) {
    try {
      const catalog = await readSubjectPractice(session);
      const current = catalog.find((one) => one.topicId === topicId) ?? null;
      if (current) {
        topicName = nameOf(
          { nameEn: current.topicNameEn, nameHi: current.topicNameHi },
          mode,
        );
        const following = nextSubjectTopic(
          catalog.filter((one) => one.subjectId === current.subjectId),
          topicId,
        );
        if (following) {
          nextHref = subjectPracticePath(following);
          nextLabel = plain('result.nextTopic', mode).replace(
            /\{name\}/g,
            nameOf({ nameEn: following.topicNameEn, nameHi: following.topicNameHi }, mode),
          );
        } else {
          nextHref = '/practice';
        }
      }
    } catch {
      // The sitting still starts. The end screen keeps "Next test".
    }
  }
  const reviewHref = `/t/${teacherId}/mocks/${testId}/review`;

  /** One line, one icon: the page's only message when there is nothing to start. */
  const say = (key: MessageKey) => <EmptyState Icon={ListChecks} text={plain(key, mode)} />;

  let body;
  if (!configured) {
    body = say(attemptMode === 'exam' ? 'exam.notConfigured' : 'player.notConfigured');
  } else if (attemptMode === 'exam') {
    if (!exam || exam.state === 'unconfigured') body = say('exam.notConfigured');
    else if (exam.state === 'archived') body = say('start.archived');
    else if (exam.state === 'locked') body = say('start.locked');
    else if (exam.state === 'error') body = say('start.failed');
    else {
      body = (
        <ExamStart
          intro={exam}
          testId={testId}
          topicId={topicId}
          mode={mode}
          nextHref={nextHref}
          // "Review mistakes" (ticket 57b): the READ ONLY review of this same
          // test, never this page again, which would start a new sitting.
          reviewHref={reviewHref}
        />
      );
    }
  } else if (practice?.examOpen) {
    // Scenario B of the 2026-11-05 review (issue 30-exam-key-lock): this
    // student is still sitting the SAME test under a clock, and practice mode
    // shows the right answer after every tap. Postgres refuses both the answer
    // key and the practice sitting; this line is only how the student is told
    // WHY, in their own language.
    body = (
      <EmptyState
        Icon={Timer}
        text={plain('player.examOpen', mode)}
        action={{
          href: `/t/${teacherId}/mocks/${testId}/play?mode=exam`,
          label: plain('mockList.exam', mode),
        }}
      />
    );
  } else if (!practice) {
    body = say('player.notConfigured');
  } else if (practice.attempt === null && practice.archived) {
    body = say('start.archived');
  } else if (practice.attempt === null && practice.readFailed) {
    body = say('start.failed');
  } else if (practice.attempt === null && practice.questions.length === 0) {
    body = say('start.locked');
  } else {
    body = (
      <PracticeStart
        questions={practice.questions}
        resume={practice.attempt !== null}
        target={{ testId, paperId: null, topicId }}
        mode={mode}
        examName={practice.heading}
        marking={practice.marking}
        nextHref={nextHref}
        nextLabel={nextLabel}
        topicName={topicName}
        reviewHref={reviewHref}
      />
    );
  }

  return (
    <section className="flex flex-col gap-3">
      <BackLink href={`/t/${teacherId}/mocks`} mode={mode} labelKey="sui.backToMocks" />
      <PageHeader titleKey={titleKey} mode={mode} />
      {body}
    </section>
  );
}
