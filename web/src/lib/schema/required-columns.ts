/**
 * The columns the app selects, in ONE place (issue 55-schema-guard-and-read-alerts).
 *
 * The launch trap: a reader selects a column the live database does not have
 * (0041's `archived_at` was never applied), PostgREST answers 400, the client
 * turns it into an empty list, and live content disappears. Ticket 54 shows the
 * student an error. This file is what lets `npm run check:schema` catch the
 * mismatch BEFORE a student does: the readers build their `select=` strings
 * from these lists, so the list and the query can never drift apart.
 *
 * Adding a column to a reader means adding it here first. The checker then
 * fails on any database that lacks it, naming the table and the column.
 *
 * Only readers that import this file are covered. A reader that still has its
 * own `select=` string is not checked: move it here when you next touch it.
 *
 * No env, no network and no Supabase at import time (web/CLAUDE.md).
 */
export const REQUIRED_COLUMNS = {
  batches: ['id', 'teacher_id', 'name', 'join_code', 'archived_at'],
  mock_sets: ['id', 'teacher_id', 'exam_id', 'title', 'price_inr', 'status', 'archived_at'],
  mock_tests: [
    'id',
    'set_id',
    'title',
    'position',
    'duration_min',
    'is_free_sample',
    'archived_at',
    // 0068 (issue 49): the subject/topic tags and the marking override.
    'kind',
    'subject_id',
    'topic_id',
    'marks_correct',
    'marks_wrong',
  ],
  papers: [
    'id',
    'teacher_id',
    'exam_id',
    'year',
    'month',
    'label',
    'pdf_questions_path',
    'pdf_solutions_path',
    'status',
    'archived_at',
  ],
  // Issue 46 (0067): the setup checklist reads the teacher's own row, and the
  // student teacher page reads the two channel fields of the public view.
  teachers: [
    'user_id',
    // 87-alias-teacher-photo-privacy: the setup checklist hides the photo step
    // for an alias teacher, so it must know the mode.
    'identity_mode',
    'photo_path',
    'bio_en',
    'bio_hi',
    'youtube_channel_url',
    'instagram_handle',
    'setup_done_at',
  ],
  teachers_public: ['user_id', 'youtube_channel_url', 'instagram_handle'],
} as const satisfies Record<string, readonly string[]>;

export type RequiredTable = keyof typeof REQUIRED_COLUMNS;

/** The `select=` value for a table: its columns, comma separated. Never `*`. */
export function selectList(table: RequiredTable): string {
  return REQUIRED_COLUMNS[table].join(',');
}
