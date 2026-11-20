---
id: 52b-announcements-teacher-tab
status: blocked
type: afk
depends_on: [52a-announcements-schema, 51d-batch-requests-members-settings-tabs]
---
# Batch announcements 2 of 4: teacher Announcements tab and member notification

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` section 4. DB tests use PGlite. Slice of ticket 52. 52a added `batch_posts`. 51d finished the batch page tab structure. Reuse the safe link rendering and (if present) the link preview helper from ticket 48.

## What to build
1. API + teacher batch page "Announcements" tab: composer (body, optional link), pin (one per batch), edit (shows "edited"), delete.
2. Notification to members on a new post: reuse the ticket 09 path; one notification row per member, inserted in ONE statement. Strings in EN and HI.

## Test that proves it
Route tests: owner posts, edits, pins, deletes; second pin refused; archived batch refuses; non-owner refused. PGlite: N members produce N notification rows from one statement. Component test for the composer. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No student pages (52c), no attach-a-test (52d). No replies, reactions or student posts. No push notifications. No new migration. Do not edit package.json.

<!-- ralph 2026-11-18T08:20:02.628Z: upstream 50a-mock-editor-reorder blocked -->
