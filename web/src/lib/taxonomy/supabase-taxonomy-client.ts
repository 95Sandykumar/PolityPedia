/**
 * Subjects and topics over Supabase REST, with the caller's own token so RLS
 * decides (issue 49, migration 0068).
 *
 * `topics_select_visible` shows the platform list plus the caller's own, so a
 * teacher never reads another teacher's topic here. `topics_insert_own` lets
 * an approved teacher add only a topic with their own `teacher_id`; the id is
 * sent from the session, never from a body.
 *
 * Security: no console call, errors carry a fixed message plus an HTTP status,
 * never a response body.
 */
import { readSupabaseEnv, type SupabaseEnv } from '@/lib/auth/env';
import type { Subject, TaxonomyClient, Topic, TopicDraft } from './types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SUBJECTS = '/rest/v1/subjects';
const TOPICS = '/rest/v1/topics';
const SUBJECT_COLUMNS = 'id,exam_id,name_en,name_hi,position';
const TOPIC_COLUMNS = 'id,subject_id,teacher_id,name_en,name_hi,position';

export interface SupabaseTaxonomyClientOptions {
  accessToken: string;
  userId: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function whole(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

export function readSubjectRow(raw: Record<string, unknown> | null | undefined): Subject | null {
  const id = text(raw?.id);
  const examId = text(raw?.exam_id);
  const nameEn = text(raw?.name_en);
  const position = whole(raw?.position);
  if (!id || !examId || !nameEn || position === null) return null;
  return { id, examId, nameEn, nameHi: text(raw?.name_hi), position };
}

export function readTopicRow(raw: Record<string, unknown> | null | undefined): Topic | null {
  const id = text(raw?.id);
  const subjectId = text(raw?.subject_id);
  const nameEn = text(raw?.name_en);
  const position = whole(raw?.position);
  if (!id || !subjectId || !nameEn || position === null) return null;
  return {
    id,
    subjectId,
    teacherId: text(raw?.teacher_id),
    nameEn,
    nameHi: text(raw?.name_hi),
    position,
  };
}

export function createSupabaseTaxonomyClient(
  options: SupabaseTaxonomyClientOptions,
): TaxonomyClient {
  const env = () => readSupabaseEnv(options.env ?? process.env);
  const doFetch: typeof fetch = (...args) => (options.fetchImpl ?? fetch)(...args);

  function required(): SupabaseEnv {
    const found = env();
    if (!found) throw new Error('Supabase is not configured');
    return found;
  }

  function headers(extra: Record<string, string> = {}): Record<string, string> {
    const { anonKey } = required();
    return {
      apikey: anonKey,
      authorization: 'Bearer ' + options.accessToken,
      'content-type': 'application/json',
      ...extra,
    };
  }

  /** Any failure is an empty list, never a crash: the page still renders. */
  async function rows(table: string, query: string): Promise<Record<string, unknown>[]> {
    const found = env();
    if (!found) return [];
    const res = await doFetch(`${found.url}${table}?${query}`, {
      method: 'GET',
      headers: headers({ accept: 'application/json' }),
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const body = (await res.json()) as unknown;
    return Array.isArray(body) ? (body as Record<string, unknown>[]) : [];
  }

  return {
    isConfigured: () => env() !== null,

    async listSubjects(examId: string) {
      if (!UUID_RE.test(examId)) return [];
      const raw = await rows(
        SUBJECTS,
        `select=${SUBJECT_COLUMNS}&exam_id=eq.${encodeURIComponent(examId)}&order=position.asc`,
      );
      return raw.map(readSubjectRow).filter((one): one is Subject => one !== null);
    },

    async listTopics(subjectIds: readonly string[]) {
      const ids = subjectIds.filter((id) => UUID_RE.test(id));
      if (ids.length === 0) return [];
      const raw = await rows(
        TOPICS,
        `select=${TOPIC_COLUMNS}&subject_id=in.(${ids.map(encodeURIComponent).join(',')})` +
          '&order=position.asc',
      );
      return raw.map(readTopicRow).filter((one): one is Topic => one !== null);
    },

    async addTopic(draft: TopicDraft) {
      const { url } = required();
      if (!UUID_RE.test(options.userId)) throw new Error('user id must be a uuid');
      if (!UUID_RE.test(draft.subjectId)) throw new Error('subject id must be a uuid');

      const res = await doFetch(`${url}${TOPICS}?select=${TOPIC_COLUMNS}`, {
        method: 'POST',
        headers: headers({ accept: 'application/json', prefer: 'return=representation' }),
        body: JSON.stringify({
          subject_id: draft.subjectId,
          // The owner comes from the session, never from the body.
          teacher_id: options.userId,
          name_en: draft.nameEn,
        }),
        cache: 'no-store',
      });

      if (res.status === 409) {
        // `topics_subject_owner_name_unique`: this teacher already has it.
        throw Object.assign(new Error('that topic exists'), { name: 'TopicConflict' });
      }
      if (!res.ok) throw new Error('Supabase topic save failed with status ' + res.status);

      const body = (await res.json()) as unknown;
      const first = Array.isArray(body) ? body[0] : body;
      const stored = readTopicRow(first as Record<string, unknown>);
      if (!stored) throw new Error('Supabase topic save returned no row');
      return stored;
    },
  };
}
