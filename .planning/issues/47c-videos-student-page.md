---
id: 47c-videos-student-page
status: blocked
type: afk
depends_on: [47b-videos-teacher-page]
---
# Videos 3 of 3: student page filters and outbound links

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` section 4. DB tests use PGlite. Slice of ticket 47. 47a added the schema and parser, 47b the teacher side.

Today: student page `/t/[teacherId]/videos`.

## What to build
1. Student page reads only visible videos (`is_visible`) in the teacher's order and shows the same filter chips (All / YouTube / Shorts / Instagram).
2. A YouTube card opens youtube.com, an Instagram card opens instagram.com, both in a new tab (`rel="noopener noreferrer"`). No embeds.
3. Strings in EN and HI. An empty filter shows a short empty state.

## Test that proves it
Reader test: hidden videos are not returned; order respected. Component test: chips filter correctly; link hrefs and `rel` are right for each platform. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No embeds, no new migration, no teacher-side changes. Do not edit package.json.

<!-- ralph 2026-11-18T09:33:29.917Z: upstream 47b-videos-teacher-page blocked -->
