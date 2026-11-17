/**
 * Subjects and topics (issue 49, migration 0068).
 *
 * A subject is one unit of an exam. A topic sits inside a subject: either on
 * the platform list (`teacherId` null) or a teacher's own (only they see it).
 * Pure helpers only: no env, no network, safe to import anywhere.
 */
import type { LangMode } from '@/lib/i18n';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MAX_TOPIC_NAME_LENGTH = 120;

export interface Subject {
  id: string;
  examId: string;
  nameEn: string;
  nameHi: string | null;
  position: number;
}

export interface Topic {
  id: string;
  subjectId: string;
  /** null = the platform list. Set = that teacher's own topic. */
  teacherId: string | null;
  nameEn: string;
  nameHi: string | null;
  position: number;
}

/** The subjects and topics one screen offers. */
export interface TaxonomyOptions {
  subjects: Subject[];
  topics: Topic[];
}

export const EMPTY_TAXONOMY: TaxonomyOptions = { subjects: [], topics: [] };

type Named = { nameEn: string; nameHi: string | null };

/** The label in the reader's language: Hindi falls back to English when unset. */
export function nameOf(item: Named, mode: LangMode): string {
  if (mode === 'hi') return item.nameHi && item.nameHi.length > 0 ? item.nameHi : item.nameEn;
  if (mode === 'both' && item.nameHi && item.nameHi.length > 0) {
    return `${item.nameEn} / ${item.nameHi}`;
  }
  return item.nameEn;
}

/**
 * The topics of one subject whose name contains `query` (either language,
 * case-insensitive). An empty query lists them all, platform topics first.
 */
export function topicsFor(topics: readonly Topic[], subjectId: string | null, query = ''): Topic[] {
  const needle = query.trim().toLowerCase();
  return topics
    .filter((one) => subjectId !== null && one.subjectId === subjectId)
    .filter(
      (one) =>
        needle.length === 0 ||
        one.nameEn.toLowerCase().includes(needle) ||
        (one.nameHi ?? '').toLowerCase().includes(needle),
    )
    .sort((a, b) => {
      const ownA = a.teacherId === null ? 0 : 1;
      const ownB = b.teacherId === null ? 0 : 1;
      return ownA - ownB || a.position - b.position || a.nameEn.localeCompare(b.nameEn);
    });
}

/** What a teacher sends to add their own topic. */
export interface TopicDraft {
  subjectId: string;
  nameEn: string;
}

/** Validate anything into a `TopicDraft`, or null. */
export function readTopicDraft(body: unknown): TopicDraft | null {
  if (typeof body !== 'object' || body === null) return null;
  const raw = body as Record<string, unknown>;
  if (typeof raw.subjectId !== 'string' || !UUID_RE.test(raw.subjectId)) return null;
  if (typeof raw.nameEn !== 'string') return null;
  const nameEn = raw.nameEn.trim().replace(/\s+/g, ' ');
  if (nameEn.length === 0 || nameEn.length > MAX_TOPIC_NAME_LENGTH) return null;
  return { subjectId: raw.subjectId, nameEn };
}

/** The interface the server routes and pages read through. */
export interface TaxonomyClient {
  isConfigured(): boolean;
  /** Subjects of one exam, in position order. */
  listSubjects(examId: string): Promise<Subject[]>;
  /** Topics of these subjects the caller may see (RLS hides other teachers' own). */
  listTopics(subjectIds: readonly string[]): Promise<Topic[]>;
  /** Add one of the caller's own topics. Throws `TopicConflict` on a repeat name. */
  addTopic(draft: TopicDraft): Promise<Topic>;
}

/** The browser side: one call, through our own route. */
export interface BrowserTaxonomyClient {
  addTopic(draft: TopicDraft): Promise<Topic>;
}

export const TEACHER_TOPICS_PATH = '/api/teacher/topics';
