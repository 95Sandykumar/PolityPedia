---
id: 47a-videos-schema-and-url-parser
status: done
type: afk
depends_on: [46-teacher-setup-checklist]
---
# Videos 1 of 3: multi-platform schema and URL parser

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` section 4. DB tests use PGlite; outside services faked (fetch injected). Slice of ticket 47 (split for run size). Slices: 47a schema + parser, 47b teacher page and API, 47c student page.

Today: `teacher_videos` (`0008_videos.sql`) stores a YouTube id only; title and thumbnail come from YouTube oEmbed (`src/lib/videos/oembed-video-meta.ts`, no key).

## What to build
1. Migration for multi-platform videos, with a rollback note at the top. Number: the next free number after 0069 at build time (check `web/supabase/migrations`; this plan expects `0070`, file `0070_videos_multi_platform.sql`). Add `platform`, `kind`, `url`, `exam_id`, `is_visible`; make `youtube_id` nullable with the CHECKs in design.md. Backfill existing rows as `platform='youtube', kind='video'`.
2. URL parser (pure function in `src/lib/videos/`): accepts `youtube.com/watch?v=`, `youtu.be/`, `youtube.com/shorts/` (kind short), `youtube.com/live/`, `instagram.com/reel/`, `instagram.com/p/` (kind reel). Strips tracking params. Rejects everything else with a clear message.

## Test that proves it
Parser: 15+ URL cases. PGlite: instagram row without url refused, youtube row without id refused, duplicate refused, hidden video not visible to students, backfill sets platform/kind on old rows. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No UI, no API route in this slice. No YouTube Data API, no Instagram Graph API, no scraping. Do not apply the migration live. Never edit an existing migration.

<!-- ralph 2026-11-18T08:23:31.713Z: committed + tests pass -->
