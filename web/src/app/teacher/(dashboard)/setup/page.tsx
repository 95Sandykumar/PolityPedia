/**
 * Teacher setup checklist (issue 46-teacher-setup-checklist).
 *
 * The facts are read HERE, on the server, with the teacher's own access token
 * out of the httpOnly session cookie, so Postgres RLS decides. The saves go the
 * other way, through /api/teacher/setup and /api/teacher/photo.
 *
 * If the facts cannot be read (no keys, migration 0067 not applied) the page
 * shows the checklist as all-undone rather than an error: every step is only a
 * door to a screen or a form.
 */
import { TeacherSetup } from '@/components/teacher-setup';
import { readStudentContext } from '@/lib/follows/student-page';
import type { SetupFacts } from '@/lib/teacher-setup/progress';
import { readSetupFacts } from '@/lib/teacher-setup/supabase-setup';

const UNREAD: SetupFacts = {
  photoUrl: null,
  bioEn: null,
  bioHi: null,
  examCount: 0,
  youtubeChannelUrl: null,
  instagramHandle: null,
  batchCount: 0,
  setupDoneAt: null,
};

export default async function TeacherSetupPage() {
  const { session, configured, mode } = await readStudentContext();
  const facts = configured ? ((await readSetupFacts(session)) ?? UNREAD) : UNREAD;
  return <TeacherSetup facts={facts} mode={mode} />;
}
