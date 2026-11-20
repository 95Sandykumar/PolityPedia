---
id: 53-teacher-basic-analytics
status: blocked
type: afk
depends_on: [49-subjects-and-topics]
---
> Split for run size (60 turns, 200k context): 53a-teacher-stats-views, 53b-teacher-home-tiles, 53c-batch-insights-tab. Do not build this file; the slices carry the work.
# Basic student analytics for teachers

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` section 4. DB tests use PGlite. This ticket owns migration the migration number given in the slices only. Existing views: `batch_report_tests`, `batch_report_scores` (`0020_batch_reports.sql`), helper `owns_batch()` (`0019_batches.sql`).

## What to build
1. `(number: see slices)_teacher_stats.sql` (rollback note), security_barrier views, owner-only: `teacher_follower_counts` (teacher sees own count and 7-day change), `batch_activity_7d` (members, active in 7 days, attempts in 7 days), `batch_topic_accuracy` (per topic: answers, percent right; needs ticket 49 tags), `batch_not_attempted` (members with no submitted attempt on a given test). Add index `attempts(test_id, user_id)` if missing.
2. Teacher home: follower count tile (closes the open design call from the UI round), batches tile with active-this-week number.
3. Batch page Insights tab: per test average, top 10, score spread (simple bar list, no chart library), weakest 5 topics, "Not attempted" list with a "Send reminder" button that posts a batch announcement if ticket 52 exists, else copies a message.
4. Empty states that say what will appear and when.

## Test that proves it
PGlite: a teacher cannot read another teacher's batch stats; topic accuracy math on a fixture; not-attempted list excludes submitted members. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No per-student timeline, CSV export, percentile prediction (Upcoming). Do not apply the migration live.

<!-- ralph 2026-11-18T08:23:37.953Z: stuck: already split on unmerged ralph/night-2026-11-18-59536 -- merge it to advance the board -->
