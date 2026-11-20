---
id: 48b-news-composer-and-api
status: blocked
type: afk
depends_on: [48a-news-schema-and-link-preview]
---
# News v2 2 of 3: teacher composer, save path and link preview

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` sections 4 and 7. DB tests use PGlite; fetch is injected and faked in tests. Slice of ticket 48. 48a added the migration and `src/lib/news/link-preview.ts`.

Today: teacher page `/teacher/posts`, API `/api/teacher/posts`, notifications from ticket 09.

## What to build
1. API: on save, or when the link changes, run the 48a fetcher once and store `link_title`, `link_image`, `link_site` on the row. Students never trigger a fetch. Fetch failure = post saves without a card. Set `edited_at` on edit. A "Preview" endpoint for the composer button (teacher only, same fetcher).
2. Composer on `/teacher/posts`: heading, body (plain text, line breaks kept, links auto-detected and rendered safely, no HTML), optional link with a live "Preview" button, exam tag, pin toggle, priority. Edited posts show "edited". Delete is hard delete.
3. "Voice note: coming soon" hint in the composer (EN + HI).

## Test that proves it
Route tests with fake fetcher: preview stored on save; link unchanged on edit means no refetch; fetch failure still saves; other teacher cannot edit; body with HTML renders as text. Component test for the composer states. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No student page changes (48c). No audio upload. No rich text editor dependency. No new migration. Do not edit package.json.

<!-- ralph 2026-11-18T10:42:13.792Z: no new commit -- slice unfinished -->
