---
id: 70b-progress-in-me
status: done
type: afk
depends_on: [70a-progress-schema]
---
# Progress and streak 2 of 2: reader and "Your progress" in Me

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, look and feel `web/DESIGN.md`. Evidence: walk persona-2 step 12 and gaps 2, 3. DB tests use PGlite. Do not apply migrations to the live database. Strings in EN and HI. Slice of ticket 70. 70a added the progress view or function.

## Definition of done
Me shows "Your progress": tests taken, overall accuracy, current streak and a 14 day activity strip, read through one query. A new student sees a friendly empty state. A failed read shows the existing read-error state with Retry, not zeros.

## Vertical slice
- service: progress reader (own token, throws on HTTP error)
- UI: progress section in Me
- i18n: EN and HI

## Test that proves it
Reader tests: mapping of the view's row, empty student, HTTP 500 throws. Component test: numbers, 14-day strip, empty state. `npm test`, `npm run typecheck`, `npm run build` pass.

## Design constraints
B8: one query for the section. Read only.

## Notes / scope guard
No migration. No leaderboard, no goals, no topic split (ticket 77).

<!-- ralph 2026-11-18T10:59:54.992Z: committed + tests pass -->
