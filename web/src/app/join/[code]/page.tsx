/**
 * `/join/<code>`: the page a teacher's join link lands on (issue 19-batches).
 *
 * V2: "Student joins by link or code". The code travels in the PATH so the
 * whole thing is one tappable link in WhatsApp, and the field arrives already
 * filled.
 *
 * Outside the (student) group on purpose: a student following a link should see
 * the one job, not a bottom nav. `/join` is not in `GUARDED` either, so a
 * teacher's link is not a 403 for anybody.
 *
 * NOBODY SIGNED IN IS SENT TO SIGN IN, WITH THIS LINK (issue 65-join-link-survives-sign-in).
 * Joining needs an access token, because `join_batch()` reads `auth.uid()`.
 * Showing a dead Join button instead would teach the student that the link is
 * broken. The link rides along as `?next=`, so sign-in (code or Google) brings
 * them straight back here. It is rebuilt from the normalised code, never copied
 * from the request, and `signInPathFor` allow-lists it.
 *
 * A signed-in student also sees WHOSE batch this is (teacher, batch, free sets)
 * before tapping Join. That read is `join_preview()` with the student's own
 * token. Any failure, or a code that is unknown or archived, gives no preview
 * and the plain form below: a failed read never blocks a join.
 *
 * Env is read here, on the server, inside the render, so the build needs no
 * environment variables (web/CLAUDE.md).
 */
import { redirect } from 'next/navigation';
import { JoinBatch } from '@/components/join-batch';
import { createSupabaseBatchesClient } from '@/lib/batches/supabase-batches-client';
import { joinCodeFromSegment, joinPath, type JoinPreview } from '@/lib/batches/types';
import { signInPathFor } from '@/lib/auth/return-path';
import { readStudentContext } from '@/lib/follows/student-page';

export const metadata = { title: 'Join a batch | PolityPedia' };

export default async function JoinBatchPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const { session, configured, mode } = await readStudentContext();
  const joinCode = joinCodeFromSegment(code);

  // No session: the Join button could not work, so do not draw one.
  if (!session) redirect(signInPathFor(joinCode ? joinPath(joinCode) : null));

  let preview: JoinPreview | null = null;
  if (configured && joinCode) {
    try {
      preview = await createSupabaseBatchesClient({
        accessToken: session.accessToken,
        userId: session.userId,
      }).previewJoin(joinCode);
    } catch {
      preview = null;
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col justify-center gap-3 px-4 py-6">
      <JoinBatch
        // A code that cannot be a join code leaves the field EMPTY rather than
        // pre-filling rubbish the student then has to clear.
        code={joinCode ?? ''}
        mode={mode}
        configured={configured}
        preview={preview}
      />
    </main>
  );
}
