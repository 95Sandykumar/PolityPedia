---
id: 53b-teacher-home-tiles
status: blocked
type: afk
depends_on: [53a-teacher-stats-views]
---
# Teacher analytics 2 of 3: follower and batch tiles on teacher home

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` section 4. DB tests use PGlite. Slice of ticket 53. 53a added `teacher_follower_counts` and `batch_activity_7d`.

## What to build
1. Reader for the two views (own rows only, throws on HTTP error like the other readers).
2. Teacher home: a follower count tile with the 7-day change (closes the open design call from the UI round) and a batches tile with the active-this-week number.
3. Empty states that say what will appear and when. Strings in EN and HI.

## Test that proves it
Reader tests: zero followers, some followers with a change, no batches, batches with activity; a failed read shows the existing read-error state, not zeros. Component test for the tiles. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No Insights tab (53c). No new migration. No chart library. Do not edit package.json.

<!-- ralph 2026-11-18T09:45:09.858Z: hit the 60-turn cap before committing -- slice too big, split it -->
