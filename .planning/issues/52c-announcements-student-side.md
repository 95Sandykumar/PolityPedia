---
id: 52c-announcements-student-side
status: blocked
type: afk
depends_on: [52a-announcements-schema]
---
# Batch announcements 3 of 4: student My batches list, batch page, unread dot

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` section 4. DB tests use PGlite. Slice of ticket 52. 52a added `batch_posts` and `last_read_at`.

## What to build
1. "My batches" list for the student with an unread dot (a batch has a post newer than the member's `last_read_at`).
2. Batch page: pinned post on top, then newest first; safe link rendering. Opening the page sets `last_read_at` on an explicit effect or action (not on a server render that other readers could trigger).
3. Strings in EN and HI. Empty states.

## Test that proves it
Reader tests: unread logic (no posts, new post, read, pinned ordering); a student sees only their own batches. Component tests: dot shown and cleared; order. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No teacher UI (52b), no attach-a-test (52d). No replies or reactions. No new migration. Do not edit package.json.

<!-- ralph 2026-11-18T08:20:02.627Z: upstream 50a-mock-editor-reorder blocked -->
