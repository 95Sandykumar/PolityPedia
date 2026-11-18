---
id: 88-test-marks-override-on-screen
status: blocked
type: afk
depends_on: [49-subjects-and-topics]
---
> Split for run size (60 turns, 200k context): 88a-test-marking-function-and-pages, 88b-test-marking-on-screens. Do not build this file; the slices carry the work.
# Show and use the per-test marks override on screen (from the 1117 review M3)

## Context
PolityPedia is a Next.js web app in `web/`. Ticket 49 (migration 0068) lets a teacher set `mock_tests.marks_correct` / `marks_wrong`, and the server `score_attempt` uses them. The screens still use the exam's marking via `markingOf(exam)`: `web/src/lib/exam/student-page.ts` (about lines 107 and 244), `web/src/lib/practice/student-page.ts` (about 131), `web/src/components/exam-start.tsx` (about 108 to 127), `web/src/components/question-player.tsx` (`scoreAnswers`, about 337 and 596). A +1/0 topic test inside a +4/-1 exam shows "+4 per right" and an on-screen +4/-1 score, but the stored result is +1/0.

## Definition of done
1. One function decides a test's marking: test override when set (null part falls back to the exam), else exam. The client and `score_attempt` agree (same rules as 0068, including right <= 0 falls back to 1).
2. The start screen, the player's running score and the result page all use it.
3. Tests: a +1/0 test inside a +4/-1 exam shows +1/0 everywhere and the on-screen score equals the stored score. The comment in `web/src/lib/attempts/supabase-attempts-client.ts` (about 360) and the contract in `web/src/lib/practice/types.ts` stay true.

## Scope guard
No migration. No change to `score_attempt`.

<!-- ralph 2026-11-18T09:00:14.801Z: stuck: already split on unmerged ralph/night-2026-11-18-59536 -- merge it to advance the board -->
