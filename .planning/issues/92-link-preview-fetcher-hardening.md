---
id: 92-link-preview-fetcher-hardening
status: todo
type: afk
depends_on: [48a-news-schema-and-link-preview]
---
# Close the link-preview fetcher gaps before 48b wires a route to it (from the 11-19 review)

## Context
`web/src/lib/news/link-preview.ts`. Nothing calls it yet, so there is no live exposure. Gaps found:
- DNS rebinding: `fetch` resolves the name again after the check (documented at lines 32-38). Close it with connect-time pinning (an undici `Agent` with a validating `lookup`).
- `await resolveDns` (around line 239) is outside the 3 second abort. A hung lookup runs longer than 3 seconds.
- The IPv6 allow-list (around lines 312-314) accepts all of 2000::/3. That includes 6to4 (2002::/16) and Teredo (2001::/32), which embed IPv4 addresses.

## Definition of done
1. Connect-time pinning so the checked address is the connected address.
2. One total time cap covers DNS and fetch.
3. 6to4 and Teredo are refused (or their embedded IPv4 is checked).
4. Tests for each of the three.

## Scope guard
Do not wire a route in this ticket. That stays in 48b.
