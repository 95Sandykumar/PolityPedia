---
id: 47b-videos-teacher-page
status: blocked
type: afk
depends_on: [47a-videos-schema-and-url-parser]
---
# Videos 2 of 3: teacher page and API (paste a link, manage videos)

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` section 4. DB tests use PGlite; outside services faked (fetch injected). Slice of ticket 47. 47a already added the migration and the URL parser.

Today: teacher page `/teacher/videos`, API `/api/teacher/videos`, YouTube oEmbed helper `src/lib/videos/oembed-video-meta.ts`.

## What to build
1. API: add a video from a pasted URL using the 47a parser. YouTube: oEmbed for title + thumb. Instagram: no oEmbed call (needs a Meta app token); the teacher types an optional title; the card shows an Instagram-styled placeholder with the teacher's handle from ticket 46.
2. Teacher page: one "Paste a link" box that detects the platform; filter chips All / YouTube / Shorts / Instagram; edit title, exam tag, show/hide toggle, reorder (up/down buttons, keyboard accessible), delete (hard delete, no dependents).
3. "Coming soon" note: "Auto-import from your channel is coming." (EN + HI).

## Test that proves it
Route tests with a fake oEmbed fetch (youtube ok, youtube oEmbed failure still saves, instagram with and without title, rejected URL message, other teacher cannot edit or delete). Component test for chips and reorder. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No student page changes (47c). No YouTube Data API, no Instagram Graph API, no scraping. No new migration. Do not edit package.json.

<!-- ralph 2026-11-18T09:33:29.914Z: no new commit -- slice unfinished -->
