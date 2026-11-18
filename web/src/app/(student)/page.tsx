/**
 * Home tab (issue 01-app-shell, filled in by 06-portfolio-follow, notices
 * added by 09-teacher-notifications).
 *
 * Two blocks:
 *  1. the teachers this student follows, the shortcut back to the people they
 *     study with. This is the page title, the one `h1`.
 *  2. the latest notices from those same teachers (V17, at most 5), so Home
 *     answers "anything new?" without a tap. An `h2` under the list, so the
 *     heading order stays 1 then 2 (DESIGN.md section 11).
 *
 * Read on the server: `follows` with the student's own token (so the
 * `follows_select_own` policy returns their rows only), then those ids through
 * the `teachers_public` VIEW, so an alias teacher is listed by their alias.
 *
 * The followed list is ALSO the filter for the notices: `readHomePosts` drops
 * any post whose author is not on it, so Home can never show a stranger's
 * notice even if a query came back wider than asked.
 *
 * Student-ui pass (2026-11-06): Home now reads as three sections. A "next exam"
 * card with the days left (the nearest future date across followed teachers),
 * "Your teachers" as a horizontal avatar strip, then the notices. The page
 * title is a plain "Home" h1, so the two section headings are both h2.
 *
 * Issue 63-public-landing: NOBODY SIGNED IN is a different screen, not an
 * empty Home. A visitor used to see "Teachers are not set up yet" and read it
 * as "this app is broken" (persona-1 gap 3), so a logged-out `/` now returns
 * the landing and NOT ONE student read runs.
 *
 * Issue 54b-read-errors-home-teachers: both blocks now read a RESULT, so a
 * broken read shows the shared error state with Retry instead of the empty
 * state. Home was the worst place for the old behaviour: a student who follows
 * three teachers was told they follow nobody.
 *
 * Issue 68-free-test-card-and-mock-list-cleanup: a student who follows nobody
 * (and whose follows read worked) sees a "Start your free test" card for the
 * first live free sample of their exam. No sample, or a failed read: no card.
 *
 * Issue 69-continue-card: an open sitting is now the FIRST card. Home used to
 * know nothing about one, so a student who stopped half way through a test had
 * to remember which teacher, which set and which test to tap back into
 * (persona-2 step 1, gap 6). Finishing beats starting, so this card sits above
 * the next-exam card. No open sitting, or a failed read: no card.
 *
 * Issue 75-today-card: a "Today" card under Continue says how many saved
 * questions are DUE for review (ticket 74's schedule, at most 10) and starts
 * ticket 73's saved sitting on one tap. The two features were only reachable
 * from the Saved tab, which a student has to remember to open (persona-2
 * opportunity 2, gap 6). Nothing due says so and offers a mock test instead.
 * The order of the cards is Continue, Today, exam countdown, then the lists. A
 * FAILED read draws no card: "all caught up" would stop a student revising.
 *
 * Issue 71-exam-countdown-own-exam: the next-exam card counts down to the
 * student's OWN exam. The date read is handed `examIds`, the onboarding choice
 * this page already read, so a UGC NET student can no longer be shown the CUET
 * date their teacher announced (persona-2 step 1, gap 10). No date for one of
 * their own exams, or no exam chosen: no card, and no date read at all.
 */
import { ContinueCard } from '@/components/continue-card';
import { FreeTestCard } from '@/components/free-test-card';
import { HomeExamCard } from '@/components/home-exam-card';
import { PostList } from '@/components/post-list';
import { PublicLanding } from '@/components/public-landing';
import { PageHeader } from '@/components/student-ui';
import { TeachersList } from '@/components/teachers-list';
import { TodayCard } from '@/components/today-card';
import { readOpenAttempt, type OpenAttempt } from '@/lib/attempts/open-attempt';
import { readFollowedTeachersResult, readStudentContext } from '@/lib/follows/student-page';
import { readFreeSample, type FreeSample } from '@/lib/mocks/free-sample';
import { readHomePostsResult } from '@/lib/posts/server-posts';
import type { FeedPost } from '@/lib/posts/types';
import { readOk, type ReadResult } from '@/lib/read-result';
import { caughtUpHref, readDueTodayResult, type DueToday } from '@/lib/saved/due-today';
import type { PublicTeacher } from '@/lib/teachers/types';
import { readHomeExam } from './_data/student-ui-data';

export default async function HomePage() {
  const { session, configured, mode, examIds } = await readStudentContext();

  // Logged out: the landing, and we return BEFORE any read. Nothing a signed-in
  // student owns is fetched, so nothing of theirs can be shown or cached here
  // (design constraint C).
  if (!session) return <PublicLanding mode={mode} />;

  // `ok` and `data` apart, so a read that FAILED can never reach a list as an
  // empty one (issue 54b-read-errors-home-teachers).
  const teachersRead: ReadResult<PublicTeacher[]> = configured
    ? await readFollowedTeachersResult(session)
    : readOk<PublicTeacher[]>([]);
  const teachers: PublicTeacher[] = teachersRead.ok ? teachersRead.data : [];

  // Issue 68: a student who follows NOBODY gets the free sample, the first step.
  // Only when the follows read WORKED: a failed read does not mean "nobody", and
  // a card for someone who does follow teachers would be noise. The read runs
  // alongside the other two (still one round of requests). A failed or empty
  // sample read draws no card.
  const wantsFreeSample = configured && teachersRead.ok && teachers.length === 0;

  // Issue 69: the open sitting rides in the SAME round as the notices, so the
  // first card on Home costs no extra wait. It needs nothing from the teachers
  // read: `attempts_select_own` (0013) decides the row from the token alone.
  const [postsRead, homeExam, sampleRead, openRead, dueRead]: [
    ReadResult<FeedPost[]>,
    Awaited<ReturnType<typeof readHomeExam>>,
    ReadResult<FreeSample | null>,
    ReadResult<OpenAttempt | null>,
    ReadResult<DueToday>,
  ] = configured
    ? await Promise.all([
        readHomePostsResult(session, teachers),
        readHomeExam(session, teachers, examIds),
        wantsFreeSample
          ? readFreeSample(session, examIds)
          : Promise.resolve(readOk<FreeSample | null>(null)),
        readOpenAttempt(session),
        // Issue 75: the due list rides in the SAME round as the notices, and it
        // is the Saved tab's one request, due dates and all (B8). READ ONLY:
        // the sitting is created by the Start tap, never by this page view.
        readDueTodayResult(session),
      ])
    : [
        readOk<FeedPost[]>([]),
        null,
        readOk<FreeSample | null>(null),
        readOk<OpenAttempt | null>(null),
        readOk<DueToday>({ count: 0, items: [] }),
      ];
  const posts: FeedPost[] = postsRead.ok ? postsRead.data : [];
  const freeSample: FreeSample | null = sampleRead.ok ? sampleRead.data : null;
  // A FAILED read is not "nothing open": both hide the card, and the failure is
  // already filed as an admin alert by the reader (54a).
  const openAttempt: OpenAttempt | null = openRead.ok ? openRead.data : null;
  // A FAILED due read draws NO card. `{ ok: true, count: 0 }` is the only thing
  // allowed to say "You are all caught up": telling that to a student who has
  // twelve questions waiting is how they stop revising (54a, issue 75).
  const due: DueToday | null = dueRead.ok ? dueRead.data : null;

  // The followed list is the notices' FILTER as well as the teacher strip. So
  // if that read broke, the notices are untrustworthy too even when their own
  // query answered 200: the feed could be missing a whole teacher.
  const postsFailed = !teachersRead.ok || !postsRead.ok;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader titleKey="nav.home" mode={mode} />

      {openAttempt ? <ContinueCard open={openAttempt} mode={mode} /> : null}

      {due ? (
        <TodayCard count={due.count} mocksHref={caughtUpHref(teachers)} mode={mode} />
      ) : null}

      {homeExam ? (
        <HomeExamCard
          exam={homeExam.exam}
          teacherName={homeExam.teacherName}
          daysLeft={homeExam.daysLeft}
          mode={mode}
        />
      ) : null}

      {freeSample ? <FreeTestCard sample={freeSample} mode={mode} /> : null}

      <TeachersList
        teachers={teachers}
        titleKey="sui.yourTeachers"
        emptyKey="home.followingNone"
        mode={mode}
        configured={configured}
        variant="strip"
        failed={!teachersRead.ok}
      />

      <PostList
        posts={posts}
        titleKey="posts.homeTitle"
        emptyKey="posts.homeNone"
        mode={mode}
        configured={configured}
        failed={postsFailed}
        // Home mixes several teachers, so every notice names its author.
        showAuthor
      />
    </div>
  );
}
