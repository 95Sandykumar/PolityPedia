---
id: 89-no-swallowed-exam-and-answer-reads
status: blocked
type: afk
depends_on: [86-rest-readers-throw-on-http-error]
---
> Split for run size (60 turns, 200k context): 89a-exam-and-attempts-route-reads, 89b-attempts-and-practice-page-reads. Do not build this file; the slices carry the work.
# A failed exam or answers read shows Retry, never an empty paper (from the 86 review)

## Context
PolityPedia is a Next.js web app in `web/`. Ticket 86 made the REST clients throw on HTTP errors, but some callers still swallow the throw:
- `web/src/lib/exam/student-page.ts` (about 116 to 119): `findLatestExam(...).catch(() => null)` on the play load path, so a 401 or 500 shows an empty paper.
- `listAnswers(...).catch(() => new Map())` in `web/src/lib/attempts/attempts-route.ts` (about 127), `web/src/lib/attempts/student-page.ts` (about 89), `web/src/lib/practice/student-page.ts` (about 163), `web/src/lib/exam/student-page.ts` (about 141): a resumed sitting shows blank answers.

## Definition of done
1. Each site maps a failed read to the existing error / `readFailed` state with Retry (and the admin read alert where the page already files one). A real "nothing found" stays empty.
2. Tests use a real `Response` with status 500 for each site and fail on the old code.
3. These files are covered by `web/src/lib/__tests__/no-swallowed-student-reads.test.ts`.

## Scope guard
No migration. No UI redesign.

<!-- ralph 2026-11-18T09:15:16.952Z: stuck: already split on unmerged ralph/night-2026-11-18-59536 -- merge it to advance the board -->
