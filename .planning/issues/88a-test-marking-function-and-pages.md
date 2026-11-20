---
id: 88a-test-marking-function-and-pages
status: done
type: afk
depends_on: [49-subjects-and-topics]
---
# Test marks override 1 of 2: one marking function, used by the page loaders (from the 1117 review M3)

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Ticket 49 (migration 0068) lets a teacher set `mock_tests.marks_correct` / `marks_wrong`, and the server `score_attempt` uses them. The screens still use the exam's marking via `markingOf(exam)` (`web/src/lib/practice/types.ts` line about 75): `web/src/lib/exam/student-page.ts` (about lines 107 and 244), `web/src/lib/practice/student-page.ts` (about 131), and `web/src/lib/set-facts/types.ts` (about 139). A +1/0 topic test inside a +4/-1 exam shows "+4 per right" and an on-screen +4/-1 score, but the stored result is +1/0. Slice of ticket 88 (88a function and page loaders, 88b components and result page).

## Definition of done
1. One function (for example `markingOfTest(test, exam)` beside `markingOf`) decides a test's marking: test override when set (a null part falls back to the exam), else exam. It follows the same rules as 0068, including right <= 0 falls back to 1.
2. The page loaders in exam and practice `student-page.ts` (and set-facts if it reads the same marking) use it, so the `marking` they hand to the screens is the per-test marking. The loader selects the test's `marks_correct` / `marks_wrong`.
3. Tests: a +1/0 test inside a +4/-1 exam yields +1/0; null parts fall back to the exam; right <= 0 falls back to 1; a unit test that mirrors the 0068 rules so the client function and `score_attempt` cannot drift.

## Scope guard
No migration. No change to `score_attempt`. No component or result-page changes (88b).

<!-- ralph 2026-11-18T09:15:11.264Z: committed + tests pass -->
