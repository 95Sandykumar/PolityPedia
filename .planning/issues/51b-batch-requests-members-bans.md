---
id: 51b-batch-requests-members-bans
status: blocked
type: afk
depends_on: [51a-batch-invites-schema-and-join]
---
# Batch invites 2 of 5: approve requests, remove or ban members, leave

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` sections 4, 5, 7. DB tests use PGlite. Slice of ticket 51. 51a added the invite tables, bans, requests and `join_by_invite`. Existing sync triggers (`0019_batches.sql`) keep `set_access`.

## What to build
1. Migration with a rollback note at the top. Number: the next free number after 0069 at build time (check `web/supabase/migrations`; this plan expects `0075`, file `0075_batch_member_actions.sql`). Functions (SECURITY DEFINER, owner checks inside):
   - `decide_join_request(id, approve bool)`: owner only; approve adds the member (respecting the cap) so set access follows; reject closes the request.
   - `remove_member(batch, user, ban bool)`: owner only; with `ban` also inserts into `batch_bans`.
   - `leave_batch(batch)`: the student removes themselves.
2. Add a `last_active_at`-style read (view or function, owner only) only if the Members tab needs one and none exists; otherwise reuse `attempts`.

## Test that proves it
PGlite: approval flow grants set access only after approve; non-owner refused on all three; ban blocks rejoin through any link; revoke (from 51a) does not remove existing members; leave removes access; approve respects the cap. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No UI in this slice. Helper/co-teacher role is Upcoming. Do not apply the migration live. Never edit an existing migration (51a's included).

<!-- ralph 2026-11-18T08:20:02.625Z: upstream 50a-mock-editor-reorder blocked -->
