---
id: 86-rest-readers-throw-on-http-error
status: done
type: afk
depends_on: []
---
# Student REST readers must throw on a non-ok reply (from the 1116 combined review)

## Context
PolityPedia is a Next.js web app in `web/`. The 1116 combined review (2026-11-16) found that three REST clients return `[]` or null on any non-ok HTTP status, so the new error states never show.

## The bug
- `web/src/lib/exam/supabase-exam-client.ts` (rows helper, about line 89)
- `web/src/lib/attempts/supabase-attempts-client.ts` (about line 173)
- `web/src/lib/saved-session/supabase-session-client.ts` (about lines 53 to 62)

A 401 or 5xx on the open-sitting look-up returns null. A student with an open exam sees Start instead of Resume. The saved practise page shows "not available" instead of `failed` with Retry. Tests fake failure with a thrown Error, which hides it.

## Definition of done
1. These three clients throw on `!res.ok` (keep a 404-means-empty only where the endpoint really means empty).
2. Tests fake a real `Response` with status 401 and 500 and prove the error state shows.
3. `saved-session/*` files are added to the FILES list of `no-swallowed-student-reads.test.ts`.
4. Add a DO block at the top of `web/supabase/migrations/0066_score_attempt_key_oracle.sql` that raises if `information_schema.columns` has no `attempts.source` (0052 missing). 0066 is NOT live yet, so editing it is allowed. Never apply live. Do not edit any other migration.

## Scope guard
No UI redesign. Do not touch practice_verdict or start race (separate follow-ups).

<!-- ralph 2026-11-17T10:13:09.396Z: committed + tests pass -->
