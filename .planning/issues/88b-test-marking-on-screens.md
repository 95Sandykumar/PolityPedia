---
id: 88b-test-marking-on-screens
status: blocked
type: afk
depends_on: [88a-test-marking-function-and-pages]
---
# Test marks override 2 of 2: start screen, player score and result page use it (from the 1117 review M3)

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. 88a added the one marking function for a test and made the page loaders hand the per-test marking to the screens. Screens: `web/src/components/exam-start.tsx` (about 108 to 127), `web/src/components/question-player.tsx` (`scoreAnswers`, about 337 and 596), and the result page.

## Definition of done
1. The start screen, the player's running score (`scoreAnswers`) and the result page all use the per-test marking from 88a, never the exam's marking directly.
2. Tests: a +1/0 test inside a +4/-1 exam shows +1/0 on the start screen, in the running score and on the result page, and the on-screen score equals the stored score. The comment in `web/src/lib/attempts/supabase-attempts-client.ts` (about 360) and the contract in `web/src/lib/practice/types.ts` stay true.

## Scope guard
No migration. No change to `score_attempt`. No change to the 88a function's rules. No UI redesign.

<!-- ralph 2026-11-18T10:25:12.223Z: hit the 60-turn cap before committing -- slice too big, split it -->
