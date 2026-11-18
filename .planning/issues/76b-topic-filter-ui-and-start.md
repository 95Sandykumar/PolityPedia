---
id: 76b-topic-filter-ui-and-start
status: blocked
type: afk
depends_on: [76a-topic-list-reader]
---
# Practise by topic 2 of 2: filter UI and start action

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, look and feel `web/DESIGN.md`. Evidence: walk persona-1 gap 9, persona-2 gap 5. DB tests use PGlite. Do not apply migrations to the live database. Strings in EN and HI. Slice of ticket 76. 76a added the topic list reader.

## Definition of done
The mock list and the Practice hub show a topic filter fed by 76a. Choosing a topic and tapping Start begins a topic practice sitting through the existing topic path in practice mode, using only that topic's questions. No dead dropdown: with no topics, the filter is hidden.

## Vertical slice
- UI: filter on the mock list and Practice hub, Start action
- i18n: EN and HI

## Test that proves it
Component tests: filter hidden with no topics; shown with topics and counts; Start passes the chosen topic. PGlite/route: the sitting uses only that topic's questions. `npm test`, `npm run typecheck`, `npm run build` pass.

## Design constraints
A page view must not write: the sitting starts on a Start tap.

## Notes / scope guard
No migration. No weak-topic logic (ticket 77).

<!-- ralph 2026-11-18T10:21:57.219Z: no new commit -- slice unfinished -->
