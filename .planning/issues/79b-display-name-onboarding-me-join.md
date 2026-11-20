---
id: 79b-display-name-onboarding-me-join
status: blocked
type: afk
depends_on: [79a-display-name-schema]
---
# Student display name 2 of 3: onboarding field, Me edit, join page line

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, look and feel `web/DESIGN.md`. Evidence: walk persona-3 gap 8 and step 17. DB tests use PGlite. Do not apply migrations to the live database. Strings in EN and HI. Slice of ticket 79. 79a added `profiles.display_name`.

## Definition of done
1. Onboarding asks for a name (2 to 40 characters). It can be skipped.
2. The student can edit it in Me. Saving validates length on the client and the server.
3. The join page line reads "Your teacher will see your name and scores." (EN and HI).

## Vertical slice
- service: save name (own row only)
- UI: onboarding field with Skip, Me edit, join page text
- i18n: EN and HI

## Test that proves it
Route/service tests: valid name saved, 1 and 41 characters refused, skip leaves it empty, a student cannot write another's name. Component tests: onboarding Skip path, Me edit, the join page line. `npm test`, `npm run typecheck`, `npm run build` pass.

## Design constraints
Privacy: ask for nothing else (no phone, no email, no photo).

## Notes / scope guard
No migration. No report changes (79c). Do not change `teachers_public`. No avatars.

<!-- ralph 2026-11-18T10:49:32.580Z: hit the 60-turn cap before committing -- slice too big, split it -->
