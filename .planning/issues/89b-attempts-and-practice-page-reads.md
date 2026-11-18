---
id: 89b-attempts-and-practice-page-reads
status: done
type: afk
depends_on: [89a-exam-and-attempts-route-reads]
---
# Failed reads show Retry 2 of 2: attempts page and practice page (from the 86 review)

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Ticket 86 made the REST clients throw on HTTP errors, but some callers still swallow the throw. Slice of ticket 89. 89a fixed the exam page and attempts route and shows the pattern to copy.

Sites in this slice: `listAnswers(...).catch(() => new Map())` in `web/src/lib/attempts/student-page.ts` (about 89) and `web/src/lib/practice/student-page.ts` (about 163): a resumed sitting shows blank answers.

## Definition of done
1. Each site maps a failed read to the existing error / `readFailed` state with Retry (and the admin read alert where the page already files one). A real "nothing found" stays empty.
2. Tests use a real `Response` with status 500 for each site and fail on the old code.
3. These files stay covered by `web/src/lib/__tests__/no-swallowed-student-reads.test.ts` (update its exact counts and reasons if they change).

## Scope guard
No migration. No UI redesign. Do not touch the exam page or the attempts route (89a).

<!-- ralph 2026-11-18T10:36:53.449Z: committed + tests pass -->
