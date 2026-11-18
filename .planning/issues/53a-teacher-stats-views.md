---
id: 53a-teacher-stats-views
status: done
type: afk
depends_on: [49-subjects-and-topics]
---
# Teacher analytics 1 of 3: owner-only stats views

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` section 4. DB tests use PGlite. Slice of ticket 53. Slices: 53a views, 53b teacher home tiles, 53c batch Insights tab. Existing views: `batch_report_tests`, `batch_report_scores` (`0020_batch_reports.sql`), helper `owns_batch()` (`0019_batches.sql`).

## What to build
Migration with a rollback note at the top. Number: the next free number after 0069 at build time (check `web/supabase/migrations`; this plan expects `0077`, file `0077_teacher_stats.sql`). Security_barrier views, owner-only:
- `teacher_follower_counts` (teacher sees own count and 7-day change)
- `batch_activity_7d` (members, active in 7 days, attempts in 7 days)
- `batch_topic_accuracy` (per topic: answers, percent right; uses the ticket 49 tags)
- `batch_not_attempted` (members with no submitted attempt on a given test)
Add index `attempts(test_id, user_id)` if missing (check existing indexes first).

## Test that proves it
PGlite: a teacher cannot read another teacher's batch stats or follower counts; topic accuracy math on a fixture; not-attempted list excludes submitted members; 7-day windows at the boundary. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No UI in this slice. No per-student timeline, CSV export, percentile prediction (Upcoming). Do not apply the migration live. Never edit an existing migration.

<!-- ralph 2026-11-18T08:41:10.108Z: committed + tests pass -->
