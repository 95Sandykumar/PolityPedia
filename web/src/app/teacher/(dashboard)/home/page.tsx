/**
 * Teacher Home (issue 03-sign-in, moved into the dashboard shell by issue
 * 07-next-exam-date-teacher-shell, filled in by teacher-ui).
 *
 * The greeting, four counts, quick actions and the drafts that need the
 * teacher. Every number is read HERE, on the server, with the teacher's own
 * access token out of the httpOnly session cookie, so Postgres RLS decides and
 * the browser never holds a key. The shell around it comes from
 * `(dashboard)/layout.tsx`.
 *
 * Issue 46: a teacher who has set nothing up and has not been sent there yet
 * lands on /teacher/setup ONCE (the setup page sets the seen marker). Until the
 * checklist is done or dismissed, a "Finish setup" card sits on top.
 */
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { TeacherHome } from '@/components/teacher-home';
import { readStudentContext } from '@/lib/follows/student-page';
import { readTeacherHome } from '@/lib/teacher-home/read-home';
import { summarizeTeacherHome } from '@/lib/teacher-home/summary';
import {
  SETUP_SEEN_COOKIE,
  computeSetupProgress,
  shouldRedirectToSetup,
} from '@/lib/teacher-setup/progress';
import { readSetupFacts } from '@/lib/teacher-setup/supabase-setup';

export default async function TeacherHomePage() {
  const { session, configured, mode } = await readStudentContext();

  // Unreadable (no keys, migration 0067 not applied, any failure) = null: no
  // card and no redirect, never a broken Home.
  const setupFacts = configured ? await readSetupFacts(session) : null;
  if (setupFacts) {
    const seen = (await cookies()).get(SETUP_SEEN_COOKIE)?.value === '1';
    if (shouldRedirectToSetup({ facts: setupFacts, seen })) redirect('/teacher/setup');
  }

  // No keys, no session: nothing to read, so the screen shows its empty shape
  // (zeros, no name) instead of firing reads that cannot work (web/CLAUDE.md).
  const summary = configured
    ? await readTeacherHome(session)
    : summarizeTeacherHome({
        teacher: { name: null, status: null },
        papers: [],
        mocks: [],
        batches: [],
        notices: 0,
        videos: 0,
      });

  return (
    <TeacherHome
      summary={summary}
      setup={setupFacts ? computeSetupProgress(setupFacts) : null}
      mode={mode}
    />
  );
}
