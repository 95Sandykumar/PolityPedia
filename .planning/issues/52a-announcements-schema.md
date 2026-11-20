---
id: 52a-announcements-schema
status: blocked
type: afk
depends_on: [51b-batch-requests-members-bans]
---
# Batch announcements 1 of 4: schema and access rules

Decision D4 (from H6): A, confirmed by Boss 2026-11-06. A = teacher-only posting (like a Telegram channel). Student chat is Upcoming.

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` section 4. DB tests use PGlite. Slice of ticket 52. Slices: 52a schema, 52b teacher tab and notify, 52c student side and unread, 52d attach a mock test. This slice depends on 51b only so migration numbers stay in order.

## What to build
Migration with a rollback note at the top. Number: the next free number after 0069 at build time (check `web/supabase/migrations`; this plan expects `0076`, file `0076_batch_announcements.sql`).
1. `batch_posts(id, batch_id, author_id, body <=2000, link, test_id null, pinned_at, created_at, edited_at)`. (`test_id` is for 52d, "attach a mock test".) Owner writes/edits/deletes; members read; archived batch = read only. Max 1 pinned per batch.
2. `last_read_at` column on the member row (for the unread dot in 52c).

## Test that proves it
PGlite: non-member cannot read, member cannot write, other teacher cannot write, second pin refused, body over 2000 refused, archived batch refuses new post, attached test must belong to one of the batch's sets. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No UI, no API in this slice. No replies, reactions or student posts. No push notifications. Do not apply the migration live. Never edit an existing migration.

<!-- ralph 2026-11-18T08:20:02.626Z: upstream 50a-mock-editor-reorder blocked -->
