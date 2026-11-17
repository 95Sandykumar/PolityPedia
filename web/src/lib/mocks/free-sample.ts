/**
 * The free sample Home offers a student who follows nobody yet
 * (issue 68-free-test-card-and-mock-list-cleanup).
 *
 * Server only. ONE request (B8): `mock_tests` with its parent set embedded, so
 * the set's live / archived / exam rules are filtered by Postgres in the same
 * round trip and no second lookup is needed.
 *
 * Which row is "first"? The oldest live free sample for any of the student's
 * exams (`created_at` ascending). Position 1 is the only position that can be
 * free (V11), so "first" only ever orders ACROSS sets.
 *
 * RLS still decides what the student may read (`mock_tests_select_parent` asks
 * `mock_sets_select_live`); the `status` and `archived_at` filters below are
 * the page's own rule on top, the same two lines `teacher_cards` (0050) uses
 * for its badge, so the card and the badge never disagree.
 *
 * A broken read is `{ ok: false }`, never a quiet "no sample": the caller
 * hides the card on both, but the failure is filed for the admin alerts.
 */
import type { AuthSession } from '@/lib/auth/types';
import { readSupabaseEnv } from '@/lib/auth/env';
import { readOk, readWithProbe, type ReadResult } from '@/lib/read-result';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A column list, never `select=*`. `mock_sets` is the embedded parent. */
const SELECT = 'id,title,mock_sets!inner(teacher_id)';

export interface FreeSample {
  testId: string;
  teacherId: string;
  title: string;
}

/** Injected in tests only. Production passes nothing and the env is read lazily. */
export interface FreeSampleOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

/** The first usable row of the answer, or null. Pure, so it is easy to test. */
export function mapFreeSampleRows(body: unknown): FreeSample | null {
  if (!Array.isArray(body)) return null;
  for (const raw of body as Record<string, unknown>[]) {
    const id = raw?.id;
    const title = raw?.title;
    const set = raw?.mock_sets as { teacher_id?: unknown } | null | undefined;
    const teacherId = set?.teacher_id;
    if (typeof id !== 'string' || !UUID_RE.test(id)) continue;
    if (typeof teacherId !== 'string' || !UUID_RE.test(teacherId)) continue;
    if (typeof title !== 'string' || title.trim().length === 0) continue;
    return { testId: id, teacherId, title };
  }
  return null;
}

export async function readFreeSample(
  session: AuthSession | null,
  examIds: readonly string[],
  options: FreeSampleOptions = {},
): Promise<ReadResult<FreeSample | null>> {
  // Nothing to look for is not a failure. Ids are checked before they go into
  // the URL, the same rule as every other reader.
  const exams = examIds.filter((id) => UUID_RE.test(id));
  if (!session || exams.length === 0) return readOk<FreeSample | null>(null);

  return readWithProbe(async (fetchImpl) => {
    const env = readSupabaseEnv(options.env ?? process.env);
    if (!env) throw new Error('Supabase is not configured');

    const query = [
      `select=${SELECT}`,
      'is_free_sample=eq.true',
      'archived_at=is.null',
      'mock_sets.status=eq.live',
      'mock_sets.archived_at=is.null',
      `mock_sets.exam_id=in.(${exams.join(',')})`,
      'order=created_at.asc',
      'limit=1',
    ].join('&');

    const res = await fetchImpl(`${env.url}/rest/v1/mock_tests?${query}`, {
      method: 'GET',
      headers: {
        apikey: env.anonKey,
        authorization: 'Bearer ' + session.accessToken,
        accept: 'application/json',
      },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error('free sample read failed');
    return mapFreeSampleRows((await res.json()) as unknown);
  }, options.fetchImpl);
}
