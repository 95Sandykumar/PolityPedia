---
id: 50a-mock-editor-reorder
status: blocked
type: afk
depends_on: [49-subjects-and-topics]
---
# Mock editor 1 of 6: reorder questions and tests

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` sections 5 and 6. DB tests use PGlite. Slice of ticket 50. Slices: 50a reorder, 50b duplicate and move, 50c bulk-paste parser, 50d bulk-paste UI, 50e publish checklist and preview as student, 50f autosave and live-set edits.

Today: `/teacher/mocks/[setId]`, APIs under `/api/teacher/mock-sets/...` and `/api/teacher/questions`. Unique `(test_id, number)` index on questions.

## What to build
1. Migration with a rollback note at the top and the RPC `reorder_questions(test_id, ids[])`: renumbers in ONE transaction so the unique index never trips; refuses ids that are not exactly the test's questions; owner only. Number: the next free number after 0069 at build time (check `web/supabase/migrations`; this plan expects `0072`, file `0072_reorder_questions.sql`). Say in the header why a migration is needed.
2. Reorder tests inside a set too (same approach, small RPC or a safe service update if the index allows).
3. API + UI: reorder questions in a test and tests in a set: drag on desktop, up/down buttons everywhere (keyboard accessible).

## Test that proves it
PGlite: reorder keeps numbers 1..n with no gaps; wrong id list refused; another teacher's test refused. Component test for up/down buttons. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No duplicate, move, bulk paste or autosave here. Do not edit package.json. Do not apply the migration live. Never edit an existing migration.

<!-- ralph 2026-11-18T08:20:02.621Z: no new commit -- slice unfinished -->
