---
id: 85-score-attempt-key-oracle
status: done
type: afk
depends_on: [73-practise-saved-session]
---
# score_attempt leaks answer keys (security, HIGH, pre-existing)

## Context
PolityPedia is a Next.js web app in `web/`. Found by the 73 security review on 2026-11-16. Not caused by 73, but a `source='saved'` attempt (0052) has no parent, so it also skips `attempts_mock_needs_access`.

## The hole
`score_attempt` (SECURITY DEFINER, `web/supabase/migrations/0018_exam_mode.sql`, the `update attempt_answers ... set is_correct = (q.correct_idx = aa.chosen_idx)` statement) marks every row in the attempt. The `attempt_answers` insert policy only checks that the attempt belongs to the caller. So a student can:
1. insert their own attempt (paper practice, or a saved sitting),
2. insert `attempt_answers` rows for ANY question id with a guessed `chosen_idx`,
3. call `score_attempt` and read `is_correct`.
Four tries reveal the key of a question in an unbought set, or in a test where the student has an exam open (bypasses 0030 key lock and 0037).

## Definition of done
1. `score_attempt` marks (and counts) only rows whose question the caller may read: question live, `has_test_access` true, `has_open_exam` false. Other rows get `is_correct = null` and score nothing.
2. A saved sitting (`attempts.source = 'saved'`) only accepts `attempt_answers` for questions in the caller's own `saved_questions` (restrictive insert policy).
3. Normal practice and exam scoring results are unchanged (all existing score tests pass, 0031 guard intact).

## Test that proves it
PGlite DB tests, run as an authenticated student via `asUser`:
- insert own attempt plus a row for a question of an unbought set, call `score_attempt`: `is_correct` is null and the score is 0.
- same for a question whose test has the student's open exam.
- saved sitting: insert of a foreign (not saved) question id is refused.
- an honest practice attempt and an honest exam still score exactly as before.

## Notes / scope guard
One new migration (next free number; write the file only, never apply live). No UI change. Do not edit old migrations.

Also open (from the same review, lower): `start_saved_session` has no server-side double-start guard (two tabs make two sittings); optionally reuse the caller's open saved sitting of the same tag.
