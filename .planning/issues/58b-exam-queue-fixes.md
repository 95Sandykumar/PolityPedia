---
id: 58b-exam-queue-fixes
status: blocked
type: afk
depends_on: [58-exam-answer-queue]
---
# Exam answer queue: two bugs a reviewer found

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`. Ticket 58 added an answer queue (`web/src/lib/exam/exam-answer-queue.ts`) and wired it into `web/src/components/exam-player.tsx`. A reviewer found two real bugs. Fix only these two. Do not redesign the queue.

## Review round 2 (2026-11-14): an earlier build of this ticket was HELD. Do these two rules too.
A first build exists on branch `ralph/night-2026-11-11-8404` (commits c5c0575, 1828ae6, 947b71c). It is NOT merged. A reviewer found two faults in it. You may read that branch for ideas, but build on trunk.
- **R1 (HIGH, data loss).** Dropping an answer on "any 4xx except 408/429" also drops it on 401 and 403. `exam-route.ts` (line 94 area) returns 401 when the session cookie is missing or expired. A student who is signed out for a moment would lose every held answer from the phone and storage, and manual Submit would then score a paper with answers missing. Rule: 401 and 403 are HELD, never dropped. Drop only on a status the answer route uses for a final refusal of that one answer. Read `web/src/lib/exam/exam-route.ts` to list those statuses and write them down in the code comment.
- **R2 (MEDIUM).** `handleExamAnswer` turns the Postgres "after the deadline" refusal into a 502, not a 4xx, so the drop rule never fires for the deadline case. The deadline case is solved by item 1 below (auto-submit bypasses the held-answer gate), not by the drop. Write the test against the REAL route reply (the real 502), not a faked 4xx. After the sitting is submitted, clear held answers from storage.
- Test for R1: a 401 reply keeps the answer and `flush()` returns 1.

## Definition of done
1. **Deadline must not be gated by the queue.** Today `submit()` in `exam-player.tsx` (near lines 258 to 275) returns false when `queue.flush()` still holds an answer. The server refuses answers after the deadline (`web/supabase/migrations/0018_exam_mode.sql`, line 94 area) but `score_attempt` still works after the deadline so an auto-submit still works (line 290 area). So a held answer that the server refuses blocks Submit and auto-submit for good, and the sitting is never scored. Fix: when the time is up (`left === 0`, the auto-submit path), do not gate on held answers: try one flush, then submit anyway. For the manual Submit button before the deadline, keep the gate. Also make the queue drop an answer the server refuses permanently (a 4xx), so it cannot sit there forever. A network failure or a 5xx stays held.
2. **`queue.stop()` must be reversible.** Today `stop()` sets `stopped = true` for good and runs in the mount effect cleanup (near line 385). `next.config.ts` has `reactStrictMode: true`, so in dev React runs mount, cleanup, mount on the same queue and after that no answer is ever sent. Fix: build the queue inside the effect, or add a `start()` that clears `stopped` and call it on mount. Production behaviour must not change.
3. The 10 second retry timer (near line 400) must stop when nothing is held and must not run forever once the sitting is submitted.

## Test that proves it
- Unit test on the queue: a 4xx reply drops the answer and `flush()` returns 0. A 5xx or a thrown fetch keeps it.
- Component test: time reaches 0 while one answer is held and the server refuses it. The sitting is still submitted and the score shows.
- Component test: render `ExamPlayer` inside `<React.StrictMode>`, tap an answer, and see the answer sent.
- Existing 58 tests still pass. `npm test`, `npm run typecheck`, `npm run build` pass.

## Design constraints
0031 score guard: the score still comes from `client.submit`, never from the browser. A manual Submit before the deadline must still refuse to score over a held answer.

## Notes / scope guard
No migration. No new i18n unless a message is truly needed. 3 files at most plus tests.

## Start here (file map, read ONLY these, use `sed -n` ranges, never `cat` a whole file)
- `web/src/lib/exam/exam-answer-queue.ts` lines 200 to 295 (`sendAll`, `flush`, `stop`)
- `web/src/components/exam-player.tsx` lines 215 to 225 (queue is built), 255 to 285 (`submit`), 375 to 410 (mount effect and retry timer)
- `web/src/lib/exam/browser-exam-client.ts` (how a failed save is reported: find the status code)
- Tests: `web/src/lib/exam/__tests__/exam-answer-queue.test.ts`, `web/src/components/__tests__/exam-player-queue.test.tsx`
- Do not open other migrations. Do not grep the whole repo.
- Work order (commit after each step): 1) 4xx drop plus test, 2) deadline path plus test, 3) StrictMode plus test, 4) timer check, 5) full checks.

<!-- ralph 2026-11-14T19:01:38.001Z: stuck: already done on unmerged ralph/night-2026-11-14-69924 -- committed + tests pass -- merge it to advance the board -->

<!-- 2026-11-16 session: held from Ralph, built by a builder agent in session (Boss chose A). 58b was never built with R1 R2. -->
