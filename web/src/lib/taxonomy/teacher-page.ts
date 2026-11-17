/**
 * Server-side read of the subjects and topics one exam offers a teacher
 * (issue 49). Fails soft: no session, no keys or a Supabase hiccup is an empty
 * list, so the editor still renders and the pickers just offer "None".
 */
import type { AuthSession } from '@/lib/auth/types';
import { createSupabaseTaxonomyClient } from './supabase-taxonomy-client';
import { EMPTY_TAXONOMY, type TaxonomyOptions } from './types';

export async function readTaxonomy(
  session: AuthSession | null,
  examId: string | null,
): Promise<TaxonomyOptions> {
  if (!session || !examId) return EMPTY_TAXONOMY;
  const client = createSupabaseTaxonomyClient({
    accessToken: session.accessToken,
    userId: session.userId,
  });
  try {
    const subjects = await client.listSubjects(examId);
    const topics = await client.listTopics(subjects.map((one) => one.id));
    return { subjects, topics };
  } catch {
    return EMPTY_TAXONOMY;
  }
}
