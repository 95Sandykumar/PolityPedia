---
id: 76a-topic-list-reader
status: done
type: afk
depends_on: [68-free-test-card-and-mock-list-cleanup, 49-subjects-and-topics]
---
# Practise by topic 1 of 2: topic list reader with counts

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, look and feel `web/DESIGN.md`. Evidence: walk persona-1 gap 9, persona-2 gap 5. Ticket 49 (done) added the subjects and topics tables in migration 0068. This slice reads them and adds no migration. DB tests use PGlite. Do not apply migrations to the live database. Slice of ticket 76 (76a reader, 76b UI and start).

## Definition of done
A service function returns the topics (with their subject) that have questions in live, non-archived sets the student can read, with a question count per topic. Topics from draft or archived sets are excluded. With none, it returns an empty list.

## Vertical slice
- service: topic list reader with question counts (own token, RLS decides rows, throws on HTTP error)

## Test that proves it
PGlite: topics from draft or archived sets are excluded; counts are right; a set the student cannot read is excluded; empty case. A real `Response` with status 500 makes the reader throw. `npm test`, `npm run typecheck`, `npm run build` pass.

## Design constraints
Reuse the topics read rules from 0068. Read only.

## Notes / scope guard
No UI (76b). No migration. No weak-topic logic (ticket 77).

<!-- ralph 2026-11-18T09:00:05.437Z: committed + tests pass -->
