/**
 * Server-side `SavedClient` over the Supabase REST API (issue 14-saved-list).
 *
 * Plain `fetch`, so there is no SDK to ship to the browser and `fetch` can be
 * injected in tests. The env is read lazily inside every call, so importing
 * this file can never break a build with no environment variables
 * (web/CLAUDE.md).
 *
 * Authorisation: every call carries the SIGNED-IN STUDENT'S own access token.
 * There is no service-role key here, so RLS decides everything: the
 * `saved_questions_*_own` policies in `0014_saved.sql`.
 *
 * THE IDEMPOTENT SAVE IS ONE LINE: `on_conflict=user_id,question_id,tag` plus
 * `Prefer: resolution=merge-duplicates`. That is what turns the insert into an
 * upsert, so a wrong answer saved on every tap stays ONE row.
 *
 * THE LIST READS THE QUESTION WITH IT. One request, with `questions(...)`
 * embedded, so the tab does not make a second round trip per row. The embed is
 * filtered by `questions_select_live`, so a draft question comes back as null
 * and the row is dropped here: the Saved tab can never show a draft.
 *
 * Security: tokens are secrets. No console call lives in this file, and the
 * errors it throws carry a fixed message plus the HTTP status, never a
 * response body (a Postgres message quotes policy and constraint names).
 */
import { readSupabaseEnv, type SupabaseEnv } from '@/lib/auth/env';
import { nextSchedule, type Schedule } from './schedule';
import { isSavedTag, type SavedClient, type SavedItem, type SavedTag } from './types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TABLE = '/rest/v1/saved_questions';

/**
 * Never `select=*`, so a column added later cannot leak by accident. The
 * embedded `questions` row is what lets one request draw the whole tab.
 */
const COLUMNS =
  'question_id,tag,created_at,due_at,interval_days,repetitions,' +
  'questions(teacher_id,paper_id,test_id,number,stem,options)';

interface QuestionPart {
  teacher_id?: unknown;
  paper_id?: unknown;
  test_id?: unknown;
  number?: unknown;
  stem?: unknown;
  options?: unknown;
}

interface SavedRow {
  question_id?: unknown;
  tag?: unknown;
  created_at?: unknown;
  due_at?: unknown;
  interval_days?: unknown;
  repetitions?: unknown;
  /** PostgREST returns an embedded one-to-one as an object, or null. */
  questions?: QuestionPart | QuestionPart[] | null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * The options as a list of strings (issue 72-saved-cards-show-answers).
 *
 * Fails SOFT, unlike the fields above: a row whose options we cannot read is
 * still a saved question with a stem and a tag, so it stays in the list and
 * the card simply has no answer to expand to. Realtime and PostgREST can both
 * hand a `jsonb` column over as its JSON TEXT, so a string is parsed first.
 */
function optionList(value: unknown): string[] {
  let raw = value;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw) as unknown;
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw.filter((one): one is string => typeof one === 'string');
}

function whole(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  // PostgREST can hand a number back as text, so a numeric string is taken too.
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return Number(value);
  return null;
}

/**
 * One `saved_questions` row with its question, or null.
 *
 * Fails CLOSED. A row with no readable question, an unknown tag or a missing
 * stem is DROPPED: a Saved row the student cannot open would be worse than one
 * that is not there.
 */
export function readSavedRow(raw: SavedRow | null | undefined): SavedItem | null {
  if (!raw || typeof raw !== 'object') return null;

  const questionId = text(raw.question_id);
  if (!questionId || !isSavedTag(raw.tag)) return null;

  const part = Array.isArray(raw.questions) ? raw.questions[0] : raw.questions;
  if (!part || typeof part !== 'object') return null;

  const teacherId = text(part.teacher_id);
  const stem = text(part.stem);
  const number = whole(part.number);
  if (!teacherId || !stem || number === null) return null;

  return {
    questionId,
    tag: raw.tag,
    createdAt: text(raw.created_at),
    dueAt: text(raw.due_at),
    intervalDays: whole(raw.interval_days),
    repetitions: Math.max(0, whole(raw.repetitions) ?? 0),
    teacherId,
    paperId: text(part.paper_id),
    testId: text(part.test_id),
    number,
    stem,
    options: optionList(part.options),
  };
}

export interface SupabaseSavedClientOptions {
  /** The caller's Supabase access token, from the session cookie. */
  accessToken: string;
  /** The caller's own user id, from the session cookie. Never from a body. */
  userId: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** The clock, injected in tests. The schedule rule never reads one itself. */
  now?: () => Date;
}

/** The three schedule columns, in the shape PostgREST takes. */
function scheduleColumns(next: Schedule) {
  return {
    due_at: next.dueAt,
    interval_days: next.intervalDays,
    repetitions: next.repetitions,
  };
}

export function createSupabaseSavedClient(
  options: SupabaseSavedClientOptions,
): SavedClient {
  // Kept as a getter, never read here: lazy env (web/CLAUDE.md).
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

  /**
   * Both ids go into a URL, so both are checked against the UUID shape first.
   * That is what stops a crafted id from steering the request at another path.
   */
  function checked(questionId: string, tag: SavedTag): void {
    if (!UUID_RE.test(questionId)) throw new Error('question id must be a uuid');
    if (!UUID_RE.test(options.userId)) throw new Error('user id must be a uuid');
    if (!isSavedTag(tag)) throw new Error('tag must be wrong or marked');
  }

  const now = options.now ?? (() => new Date());

  /** One Wrong row of the caller, as a URL filter. Same belt and braces as remove. */
  function wrongRow(questionId: string): string {
    return (
      `user_id=eq.${encodeURIComponent(options.userId)}` +
      `&question_id=eq.${encodeURIComponent(questionId)}&tag=eq.wrong`
    );
  }

  async function review(questionId: string, correct: boolean): Promise<void> {
    checked(questionId, 'wrong');
    const { url } = required();

    let previous: { intervalDays: number; repetitions: number } | null = null;
    if (correct) {
      // A right answer steps up from where the row is, so it is read first.
      const read = await doFetch(
        `${url}${TABLE}?select=interval_days,repetitions&${wrongRow(questionId)}&limit=1`,
        { method: 'GET', headers: headers({ accept: 'application/json' }), cache: 'no-store' },
      );
      if (!read.ok) throw new Error('Supabase review read failed with status ' + read.status);

      const rows = (await read.json()) as { interval_days?: unknown; repetitions?: unknown }[];
      // Not in Saved: nothing to schedule, and nothing is written.
      if (!Array.isArray(rows) || rows.length === 0) return;
      const interval = whole(rows[0].interval_days);
      previous = {
        intervalDays: interval ?? 1,
        repetitions: Math.max(0, whole(rows[0].repetitions) ?? 0),
      };
    }

    const res = await doFetch(`${url}${TABLE}?${wrongRow(questionId)}`, {
      method: 'PATCH',
      headers: headers({ prefer: 'return=minimal' }),
      body: JSON.stringify(scheduleColumns(nextSchedule(previous, correct, now()))),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error('Supabase review failed with status ' + res.status);
  }

  return {
    isConfigured() {
      return env() !== null;
    },

    async list() {
      const found = env();
      if (!found) return [];

      const res = await doFetch(`${found.url}${TABLE}?select=${COLUMNS}&order=created_at.desc`, {
        method: 'GET',
        headers: headers({ accept: 'application/json' }),
        cache: 'no-store',
      });
      // Any failure is an empty list, never a crash: the tab still renders.
      if (!res.ok) return [];

      const body = (await res.json()) as unknown;
      if (!Array.isArray(body)) return [];

      const out: SavedItem[] = [];
      for (const raw of body as SavedRow[]) {
        const read = readSavedRow(raw);
        if (read) out.push(read);
      }
      return out;
    },

    async save(questionId: string, tag: SavedTag) {
      checked(questionId, tag);
      const { url } = required();

      // The idempotent write: `ignore-duplicates` is ON CONFLICT DO NOTHING,
      // so the same save twice is one row. It is not `merge-duplicates` since
      // 0069: that would UPDATE the key columns, which a student may not.
      // A Wrong row is born with its first schedule; a Marked row has none.
      const res = await doFetch(`${url}${TABLE}?on_conflict=user_id,question_id,tag`, {
        method: 'POST',
        headers: headers({ prefer: 'resolution=ignore-duplicates,return=minimal' }),
        body: JSON.stringify({
          // The owner comes from the session, never from an argument.
          // `saved_questions_insert_own` checks it again inside Postgres.
          user_id: options.userId,
          question_id: questionId,
          tag,
          ...(tag === 'wrong' ? scheduleColumns(nextSchedule(null, false, now())) : {}),
        }),
        cache: 'no-store',
      });

      // The status only: the body quotes the Postgres policy by name.
      if (!res.ok) throw new Error('Supabase save failed with status ' + res.status);

      // A wrong answer on a question that was ALREADY saved: the insert above
      // did nothing, so the reset is a separate write. For a new row it
      // repeats the same values.
      if (tag === 'wrong') await review(questionId, false);
    },

    review,

    async remove(questionId: string, tag: SavedTag) {
      checked(questionId, tag);
      const { url } = required();

      // `user_id` is in the filter as well as in the policy. Belt and braces:
      // a delete can then never reach past the caller's own row. `tag` is in
      // it too, so removing Wrong leaves Marked on the same question alone.
      const res = await doFetch(
        `${url}${TABLE}?user_id=eq.${encodeURIComponent(options.userId)}` +
          `&question_id=eq.${encodeURIComponent(questionId)}` +
          `&tag=eq.${encodeURIComponent(tag)}`,
        {
          method: 'DELETE',
          headers: headers({ prefer: 'return=minimal' }),
          cache: 'no-store',
        },
      );

      if (!res.ok) throw new Error('Supabase remove failed with status ' + res.status);
    },
  };
}
