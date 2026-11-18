---
id: 52-batch-announcements
status: blocked
type: afk
depends_on: [51-batch-invite-links]
---
> Split for run size (60 turns, 200k context): 52a-announcements-schema, 52b-announcements-teacher-tab, 52c-announcements-student-side, 52d-announcement-attach-mock-test. Do not build this file; the slices carry the work.
# Batch announcements: teacher posts to one batch, members read

Decision D4 (from H6): A, confirmed by Boss 2026-11-06. A = teacher-only posting (like a Telegram channel). Student chat is Upcoming.

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` section 4. DB tests use PGlite. This ticket owns migration the migration number given in the slices only. Reuse the safe link rendering and (if present) the link preview helper from ticket 48.

## What to build
1. `(number: see slices)_batch_announcements.sql` (rollback note): `batch_posts(id, batch_id, author_id, body <=2000, link, pinned_at, created_at, edited_at)`. Owner writes/edits/deletes; members read; archived batch = read only. Max 1 pinned per batch.
2. Teacher batch page: Announcements tab with composer, pin, edit, delete. Option "Attach a mock test" (pick a test from the batch's sets, renders as a Start button).
3. Student: "My batches" list with unread dot (store `last_read_at` per member; add the column in (see slices)), batch page with pinned post on top then newest first.
4. Notification to members on a new post (reuse ticket 09 path; one notification row per member, inserted in one statement).

## Test that proves it
PGlite: non-member cannot read, member cannot write, second pin refused, archived batch refuses new post. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No replies, reactions or student posts. No push notifications. Do not apply the migration live.

<!-- ralph 2026-11-18T08:07:42.771Z: upstream 50-mock-editor-power-tools blocked -->
