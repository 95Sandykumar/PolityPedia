---
id: 48a-news-schema-and-link-preview
status: done
type: afk
depends_on: [H6-teacher-v11-picks, 47a-videos-schema-and-url-parser]
---
# News v2 1 of 3: schema and safe link-preview fetcher

Decision D2 (from H6): A, confirmed by Boss 2026-11-06. A = written text + link preview; voice note is Upcoming.

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` sections 4 and 7 (C: SSRF rules). DB tests use PGlite; fetch and DNS are injected and faked in tests. Slice of ticket 48. Slices: 48a schema + fetcher, 48b composer and API, 48c student page. This slice depends on 47a only so migration numbers stay in order.

Today: `teacher_posts` (`0009_teacher_posts.sql`) = heading + optional link + priority 0-2.

## What to build
1. Migration with a rollback note at the top. Number: the next free number after 0069 at build time (check `web/supabase/migrations`; this plan expects `0071`, file `0071_news_v2.sql`). Columns: `body` (<=2000 chars), `exam_id`, `pinned_at`, `link_title`, `link_image`, `link_site`, `edited_at`. Trigger: max 3 pinned per teacher. Heading stays required.
2. Link preview fetcher (server only, `src/lib/news/link-preview.ts`): https only; resolve DNS and refuse private, loopback, link-local and metadata IPs (also after each redirect, max 3 redirects); 3 s timeout; read at most 512 KB; parse `og:title`, `og:image` (https only), `og:site_name`, fallback `<title>`. Pure and injectable (fetch and DNS passed in).

## Test that proves it
Fetcher: private IP, `http://`, redirect to 169.254.169.254, oversize body, timeout, missing og tags, og:image over http dropped (all with fake fetch/DNS). PGlite: 4th pin refused, body over 2000 refused, other teacher cannot edit. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No UI and no API route in this slice. No audio upload. Do not edit package.json. Do not apply the migration live. Never edit an existing migration.

<!-- ralph 2026-11-18T09:52:49.538Z: committed + tests pass -->
