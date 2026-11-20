---
id: 48c-news-student-page
status: blocked
type: afk
depends_on: [48b-news-composer-and-api]
---
# News v2 3 of 3: student news page (pinned first, cards, exam filter)

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` section 4. DB tests use PGlite. Slice of ticket 48. 48a added the schema, 48b the teacher side that stores the preview.

Today: student page `/t/[teacherId]/news`.

## What to build
1. Reader returns posts pinned first, then newest first, with the stored preview fields (no live fetch).
2. Page: card with image (https only, from the stored field), title and site; body as safe text with auto-links; link opens in a new tab with `rel="noopener noreferrer"`; filter by exam (chips). Strings in EN and HI.

## Test that proves it
Reader test: pinned before newer unpinned; exam filter; no network call happens on read. Component test: card with and without preview, HTML in body shown as text. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
Read only: students never trigger a fetch. No new migration. Do not edit package.json.

<!-- ralph 2026-11-18T10:42:13.794Z: upstream 48b-news-composer-and-api blocked -->
