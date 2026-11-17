/**
 * The subjects behind the student mock list's filter (issue 49).
 *
 * Kept apart from `lib/set-access/student-page.ts` on purpose: that file's
 * reads must never swallow a failure (`no-swallowed-student-reads.test.ts`),
 * and this one is an optional extra. If it fails the list simply has no
 * subject filter; the sets, locks and scores come from the honest read.
 *
 * A student reads only platform subjects (RLS `subjects_select_all`), so this
 * never touches a teacher's private topic.
 */
import type { AuthSession } from '@/lib/auth/types';
import { createSupabaseTaxonomyClient } from './supabase-taxonomy-client';
import type { Subject } from './types';

export async function readMockSubjects(
  session: AuthSession | null,
  sets: readonly { examId?: string }[],
): Promise<Subject[]> {
  if (!session) return [];
  const examIds = [...new Set(sets.map((one) => one.examId).filter((id): id is string => !!id))];
  if (examIds.length === 0) return [];

  const client = createSupabaseTaxonomyClient({
    accessToken: session.accessToken,
    userId: session.userId,
  });
  const perExam = await Promise.all(
    examIds.map((id) => client.listSubjects(id).catch(() => [] as Subject[])),
  );
  return perExam.flat();
}
