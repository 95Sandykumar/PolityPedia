---
id: 53c-batch-insights-tab
status: blocked
type: afk
depends_on: [53a-teacher-stats-views, 52b-announcements-teacher-tab]
---
# Teacher analytics 3 of 3: batch Insights tab

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` section 4. DB tests use PGlite. Slice of ticket 53. 53a added the views. This slice waits for 52b so the batch page tab structure is settled and "Send reminder" can post a batch announcement.

## What to build
1. Batch page "Insights" tab (simple bar lists, no chart library): per-test average, top 10, score spread, weakest 5 topics (from `batch_topic_accuracy`), "Not attempted" list (from `batch_not_attempted`).
2. "Send reminder" button on the Not attempted list: posts a batch announcement through the 52b path with a prefilled message.
3. Empty states that say what will appear and when. Strings in EN and HI.

## Test that proves it
Reader tests with a fixture: average, top 10 order, spread buckets, weakest 5, not-attempted list. Component tests: empty states, reminder button calls the announcement path. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No per-student timeline, CSV export, percentile prediction (Upcoming). No new migration. No chart library. Do not edit package.json.

<!-- ralph 2026-11-18T08:20:02.629Z: upstream 50a-mock-editor-reorder blocked -->
