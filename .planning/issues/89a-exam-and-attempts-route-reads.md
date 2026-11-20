---
id: 89a-exam-and-attempts-route-reads
status: done
type: afk
depends_on: [86-rest-readers-throw-on-http-error]
---
# Failed reads show Retry 1 of 2: exam page and attempts route (from the 86 review)

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Ticket 86 made the REST clients throw on HTTP errors, but some callers still swallow the throw. Slice of ticket 89 (89a exam page and attempts route, 89b attempts page and practice page).

Sites in this slice:
- `web/src/lib/exam/student-page.ts` (about 116 to 119): `findLatestExam(...).catch(() => null)` on the play load path, so a 401 or 500 shows an empty paper.
- `listAnswers(...).catch(() => new Map())` in `web/src/lib/exam/student-page.ts` (about 141) and `web/src/lib/attempts/attempts-route.ts` (about 127): a resumed sitting shows blank answers.

## Definition of done
1. Each site maps a failed read to the existing error / `readFailed` state with Retry (and the admin read alert where the page already files one). A real "nothing found" stays empty.
2. Tests use a real `Response` with status 500 for each of the three sites and fail on the old code.
3. These two files stay covered by `web/src/lib/__tests__/no-swallowed-student-reads.test.ts` (update its exact counts and reasons if they change).

## Scope guard
No migration. No UI redesign. Do not touch the attempts or practice `student-page.ts` (89b).

<!-- ralph 2026-11-18T09:31:14.929Z: committed + tests pass -->
