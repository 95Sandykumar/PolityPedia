---
id: 50d-bulk-paste-ui
status: blocked
type: afk
depends_on: [50b-mock-editor-duplicate-and-move, 50c-bulk-question-parser]
---
# Mock editor 4 of 6: bulk paste box, preview table, save

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` sections 5 and 6. DB tests use PGlite. Slice of ticket 50. 50c added the pure `parseBulkQuestions`.

Today: `/teacher/mocks/[setId]`, API `/api/teacher/questions`.

## What to build
1. A "Paste questions" text box on a test in the editor. It runs `parseBulkQuestions` in the browser and shows a preview table with a per-row error.
2. "Save N valid rows" posts only the valid rows. The server re-parses/validates (never trusts the client), caps at 200, and inserts them as unchecked drafts at the end of the test in one request. Teacher-owned tests only.

## Test that proves it
Route test: valid rows saved unchecked and numbered after the existing ones; invalid rows not saved; 201 rows refused; another teacher's test refused. Component test: preview shows row errors and the Save count. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No new parser rules (50c owns them). No .docx import, no question bank, no AI writer (Upcoming). No new migration. Do not edit package.json.

<!-- ralph 2026-11-18T08:20:02.634Z: upstream 50a-mock-editor-reorder blocked -->
