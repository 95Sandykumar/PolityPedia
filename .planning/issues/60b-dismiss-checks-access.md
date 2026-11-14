---
id: 60b-dismiss-checks-access
status: done
type: afk
depends_on: [60-after-pay-screen]
---
# Pay window closed: check access once before saying "you were not charged"

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, look and feel `web/DESIGN.md`. Ticket 60 added the after-pay screen in `web/src/components/mock-list.tsx` (near lines 287 to 293). A reviewer found one risk. Razorpay and the database are faked in tests. Do not apply migrations. Strings in EN and HI.

## The problem
When the student closes the Razorpay window, the screen says "Payment did not go through. You were not charged." at once, with no server check. If the money was captured but the success handler never fired (the phone lost network), the student is told they were not charged when they were. That is a false statement about money.

## Definition of done
On dismiss, do ONE read of the existing access check (`/api/me/set-access`, GET only, the reader in `web/src/lib/set-access/browser-access-reader.ts`) before showing any message.
- Access is true: open the set, show the normal paid state.
- Access is false: show "We could not confirm a payment. If money left your account, it will be checked and refunded or unlocked. Check again in a minute." plus the existing "Check again" button. Do NOT say "you were not charged".
- The read fails: show the same "could not confirm" text.
The "you were not charged" sentence must not appear anywhere any more.

## Test that proves it
- Component test: dismiss with access false shows the "could not confirm" text and no "not charged" text.
- Component test: dismiss with access true opens the set.
- Component test: dismiss with a failed read shows the "could not confirm" text.
- Existing ticket 60 tests are updated, not deleted. `npm test`, `npm run typecheck`, `npm run build` pass.

## Notes / scope guard
No migration. No new endpoint. Do not touch the checkout route. 2 files at most plus tests.

<!-- ralph 2026-11-14T19:40:56.698Z: committed + tests pass -->
