---
id: 51d-batch-requests-members-settings-tabs
status: blocked
type: afk
depends_on: [51c-batch-links-tab]
---
# Batch invites 4 of 5: teacher Requests, Members and Settings tabs

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` sections 4, 5, 7. DB tests use PGlite. Slice of ticket 51. 51b added `decide_join_request`, `remove_member`; 51c added the tab structure and Links tab.

## What to build
1. Requests tab: pending list, approve / reject, "approve all" (loops the 51b function). Notify the teacher when a request arrives: reuse ticket 09 notifications if it fits, otherwise a badge count only.
2. Members tab: search, joined date, last active, remove, remove + ban (confirm dialog).
3. Settings tab: batch name and member cap (null = none).
4. Strings in EN and HI. Empty states for each tab.

## Test that proves it
Route tests: approve, reject and approve-all call the 51b functions; non-owner refused; cap setting saved and validated (positive integer or empty). Component tests: each tab's empty state, ban confirm. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No Links changes (51c), no student pages (51e). No chat (D4). No new migration unless a notification kind strictly needs one; then use the next free number after 0069 at build time (check `web/supabase/migrations`). Do not edit package.json.

<!-- ralph 2026-11-18T08:20:02.633Z: upstream 50a-mock-editor-reorder blocked -->
