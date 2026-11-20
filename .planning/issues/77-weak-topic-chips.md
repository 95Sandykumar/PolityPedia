---
id: 77-weak-topic-chips
status: blocked
type: afk
depends_on: [70b-progress-in-me, 76b-topic-filter-ui-and-start]
---
# Weak-topic chips in progress

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, look and feel `web/DESIGN.md`. Evidence: walk persona-2 opportunity 7. DB tests use PGlite. Do not apply migrations to the live database; reuse the progress view from ticket 70 (70a) and the topic reader from ticket 76 and compute weak topics in the service; only if that is impossible, add a NEW migration at the next free number after 0069 at build time (check web/supabase/migrations), and never edit an existing migration. Strings in EN and HI.

## Definition of done
Me progress shows up to 3 weak topics: the lowest accuracy topics with at least 5 answered questions. Each chip reads like "Federalism 40%" and starts a 10 question topic practice. Fewer than 5 answered in every topic: the section is hidden.

## Vertical slice
- service: accuracy per topic for the caller (own rows)
- UI: chips and start action

## Test that proves it
PGlite fixture: threshold of 5, sort order, ties, ownership (student A never sees B). Component test. `npm test`, `npm run typecheck`, `npm run build` pass.

## Design constraints
B8: one query. Read only until the student taps a chip.

## Notes / scope guard
No teacher-side topic reports (teacher ticket 53 owns those).

<!-- ralph 2026-11-18T10:21:57.222Z: upstream 76b-topic-filter-ui-and-start blocked -->
