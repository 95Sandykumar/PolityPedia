---
id: 50b-mock-editor-duplicate-and-move
status: blocked
type: afk
depends_on: [50a-mock-editor-reorder]
---
# Mock editor 2 of 6: duplicate a question or test, move a question

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` sections 5 and 6. DB tests use PGlite. Slice of ticket 50. 50a added `reorder_questions` and the reorder UI.

Today: `/teacher/mocks/[setId]`, APIs under `/api/teacher/mock-sets/...` and `/api/teacher/questions`. `publish_mock_set()` refuses unchecked questions.

## What to build
1. Migration with a rollback note at the top, for atomic copy and move. Number: the next free number after 0069 at build time (check `web/supabase/migrations`; this plan expects `0073`, file `0073_duplicate_and_move.sql`). Functions: `duplicate_question(id)`, `duplicate_test(id)` (new draft test, all questions copied unchecked), `move_question(id, to_test_id)` (same set only; appends to the end of the target, closes the gap in the source). Owner only.
2. API + UI: "Duplicate" on a question and on a test, "Move to test" on a question.

## Test that proves it
PGlite: duplicate test copies questions unchecked and numbered 1..n; duplicate question lands next to the original unchecked; move closes the source gap and appends in the target; moving to another teacher's test or another set refused. Component test for the menu actions. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No bulk paste, no autosave. Do not edit package.json. Do not apply the migration live. Never edit an existing migration.

<!-- ralph 2026-11-18T08:20:02.623Z: upstream 50a-mock-editor-reorder blocked -->
