---
id: 70a-progress-schema
status: done
type: afk
depends_on: [69-continue-card]
---
# Progress and streak 1 of 2: the caller-only progress view or function

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, look and feel `web/DESIGN.md`. Evidence: walk persona-2 step 12 and gaps 2, 3. DB tests use PGlite. Do not apply migrations to the live database. Slice of ticket 70 (70a schema, 70b service and Me UI).

Today Me shows email, language and plan only. Attempts and scores are never summed up.

## Definition of done
A migration with a rollback note at the top. Number: the next free number after 0069 at build time (check `web/supabase/migrations`; this plan expects `0078`, file `0078_student_progress.sql`). One view or function that reads only the caller's own rows and returns: tests taken, overall accuracy, current streak (days in a row with at least one answered question, India time, Asia/Kolkata), and a 14 day activity strip. A new student gets zeros and an empty strip, not an error.

## Vertical slice
- schema only: the view or function and its tests

## Test that proves it
PGlite: attempts across several days give the right streak and accuracy; a gap day resets the streak; a streak that includes today and one that ended yesterday are both right; day boundary at midnight IST; student A cannot read student B's numbers; empty result for a new student. `npm test`, `npm run typecheck`, `npm run build` pass.

## Design constraints
B8: one query for the whole section. Check existing indexes on attempts and attempt answers before adding any.

## Notes / scope guard
No service code, no UI (70b). No leaderboard, no goals, no topic split (ticket 77). Never edit an existing migration.

<!-- ralph 2026-11-18T10:06:48.668Z: committed + tests pass -->
