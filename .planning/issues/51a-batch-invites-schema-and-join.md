---
id: 51a-batch-invites-schema-and-join
status: blocked
type: afk
depends_on: [H6-teacher-v11-picks, 50b-mock-editor-duplicate-and-move]
---
# Batch invites 1 of 5: invite tables and the join_by_invite function

Decision D3 (from H6): A, confirmed by Boss 2026-11-06. A = teacher picks per link: open join or "ask to join"; default open.

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` sections 4, 5, 7. DB tests use PGlite. Slice of ticket 51. Slices: 51a invite schema and `join_by_invite`, 51b request, member and ban functions, 51c teacher Links tab, 51d teacher Requests, Members and Settings tabs, 51e student join page. This slice depends on 50b only so migration numbers stay in order.

Today (`0019_batches.sql`): `batches.join_code` (6 chars), `join_batch(code)` is the only writer of `batch_members`, sync triggers keep `set_access`.

## What to build
1. Migration with a rollback note at the top. Number: the next free number after 0069 at build time (check `web/supabase/migrations`; this plan expects `0074`, file `0074_batch_invites.sql`). Tables: `batch_invites` (random 16+ char URL-safe token, label, `expires_at` null = never, `max_uses` null = no limit, `uses`, `needs_approval`, `revoked_at`), `batch_join_requests` (pending/approved/rejected, unique pending per user+batch), `batch_bans`; column `batches.member_cap` (null = none).
2. RPC `join_by_invite(token)` (SECURITY DEFINER, the only writer of new members through links): refuses revoked, expired, used-up, banned, over cap; open link -> member; approval link -> pending request. Increments `uses` safely under concurrency.
3. Rate limit `join_by_invite`: 10 per minute per user (reuse any existing limiter; otherwise a simple DB counter).
4. Old `join_batch(code)` keeps working (counts as an open link).

## Test that proves it
PGlite: each refusal case (revoked, expired, used up, banned, over cap, rate limit); open link joins; approval link creates a pending request and grants no set access; cap enforced under two concurrent joins; `join_batch(code)` still works. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No UI in this slice. No `decide_join_request`, `remove_member`, `leave_batch` (51b). No chat (D4). Do not apply the migration live. Never edit an existing migration.

<!-- ralph 2026-11-18T08:20:02.624Z: upstream 50a-mock-editor-reorder blocked -->
