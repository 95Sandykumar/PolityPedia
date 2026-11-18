---
id: 76-topic-filter
status: blocked
type: afk
depends_on: [68-free-test-card-and-mock-list-cleanup, 49-subjects-and-topics]
---
> Split for run size (60 turns, 200k context): 76a-topic-list-reader, 76b-topic-filter-ui-and-start. Do not build this file; the slices carry the work.
# Practise by topic

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, look and feel `web/DESIGN.md`. Evidence: walk persona-1 gap 9, persona-2 gap 5. Teacher ticket 49 adds the subjects and topics tables (migration (see slices)). This ticket reads them and adds no migration. DB tests use PGlite. Do not apply migrations to the live database. Strings in EN and HI.

## Definition of done
The mock list and Practice show a topic filter fed by the real subjects and topics, listing only topics that have questions in live, non-archived sets the student can read. Choosing a topic starts a topic practice sitting through the existing topic path in practice mode. No dead dropdown: with no topics, the filter is hidden.

## Vertical slice
- service: topic list reader with question counts
- UI: filter on the mock list and Practice hub, start action

## Test that proves it
PGlite: topics from draft or archived sets are excluded; counts are right; the sitting uses only that topic's questions. Component tests. `npm test`, `npm run typecheck`, `npm run build` pass.

## Design constraints
Reuse the topics read rules from (see slices). A page view must not write: the sitting starts on a Start tap.

## Notes / scope guard
No weak-topic logic (ticket 77).

<!-- ralph 2026-11-18T08:41:16.406Z: stuck: already split on unmerged ralph/night-2026-11-18-59536 -- merge it to advance the board -->
