---
id: 79c-display-name-in-reports
status: blocked
type: afk
depends_on: [79a-display-name-schema, 53c-batch-insights-tab]
---
# Student display name 3 of 3: names in batch reports and Insights

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, look and feel `web/DESIGN.md`. Evidence: walk persona-3 gap 8 and step 17. DB tests use PGlite. Do not apply migrations to the live database. Strings in EN and HI. Slice of ticket 79. 79a added the owner-only name read; 53c added the Insights tab.

## Definition of done
The teacher's batch report and the Insights lists from teacher ticket 53 (top 10, not attempted) show the student's name for members of that teacher's own batches only. When a student has no name, show "Student" and the short id.

## Vertical slice
- service: join the owner-only name read into the report and Insights readers
- UI: name column or label in those lists

## Test that proves it
Reader tests: name shown, no-name fallback "Student" plus short id, a teacher never receives names for another teacher's batches. Component test for the fallback label. `npm test`, `npm run typecheck`, `npm run build` pass.

## Design constraints
The name is never shown to other students.

## Notes / scope guard
No migration. Do not change `teachers_public`. No avatars.

<!-- ralph 2026-11-18T08:20:02.630Z: upstream 50a-mock-editor-reorder blocked -->
