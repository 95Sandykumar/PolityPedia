---
id: 51c-batch-links-tab
status: blocked
type: afk
depends_on: [51b-batch-requests-members-bans]
---
# Batch invites 3 of 5: teacher Links tab

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` sections 4, 5, 7. DB tests use PGlite. Slice of ticket 51. 51a/51b added the schema and functions.

Today: pages `/teacher/batches`, `/teacher/batches/[batchId]`.

## What to build
1. API: create, list and revoke invite links for a batch the caller owns.
2. Batch page "Links" tab: create with label, expiry (1 day / 7 days / 30 days / never), use limit, open or ask-to-join (default open); list with uses and status; copy; share to WhatsApp and Telegram via `https://wa.me/?text=` and `https://t.me/share/url?url=`; QR code drawn locally without a new dependency if possible, else show the link only; revoke. Strings in EN and HI.

## Test that proves it
Route tests: owner creates, lists and revokes; non-owner refused; token is 16+ URL-safe chars; defaults are open join. Component test: share hrefs are exact, revoke updates the list. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No Requests/Members/Settings tabs (51d), no student page (51e). No new migration. Do not edit package.json (no QR library).

<!-- ralph 2026-11-18T08:20:02.632Z: upstream 50a-mock-editor-reorder blocked -->
