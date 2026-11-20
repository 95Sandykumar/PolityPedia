---
id: 51e-student-join-by-token
status: blocked
type: afk
depends_on: [51b-batch-requests-members-bans]
---
# Batch invites 5 of 5: student join page, pending state, leave batch

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` sections 4, 5, 7. DB tests use PGlite. Slice of ticket 51. 51a added `join_by_invite`, 51b `leave_batch`. The existing `/join/[code]` and `/api/batches/join` keep working; ticket 65 made the join link survive sign-in.

## What to build
1. `/join/[token]` for invite tokens: shows batch name, teacher, member count and "Join" or "Ask to join" depending on the link; the join action calls `join_by_invite`. Clear messages (EN and HI) for revoked, expired, used up, banned and full. The page view must not write; joining happens on a tap.
2. Pending screen after "Ask to join" ("Waiting for your teacher").
3. "Leave batch" in Me (confirm, calls `leave_batch`).
4. Old 6-char codes still resolve through the existing path.

## Test that proves it
Route/page tests: each refusal maps to its message; open link joins; approval link shows pending; old code still joins; page view writes nothing. Component test for Leave confirm. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No teacher UI (51c, 51d). No new migration. No chat (D4).

<!-- ralph 2026-11-18T08:20:02.632Z: upstream 50a-mock-editor-reorder blocked -->
