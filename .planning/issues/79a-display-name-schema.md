---
id: 79a-display-name-schema
status: done
type: afk
depends_on: [53a-teacher-stats-views]
---
# Student display name 1 of 3: schema and owner-only name read

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, look and feel `web/DESIGN.md`. Evidence: walk persona-3 gap 8 and step 17. DB tests use PGlite. Do not apply migrations to the live database. Slice of ticket 79 (79a schema, 79b onboarding and Me edit and join text, 79c reports). Depends on 53a so migration numbers stay in order.

Today the teacher's batch report shows a short user id because the app never collects a name.

## Definition of done
A migration with a rollback note at the top. Number: the next free number after 0069 at build time (check `web/supabase/migrations`; this plan expects `0079`, file `0079_student_display_name.sql`).
1. `profiles.display_name` (null allowed, 2 to 40 characters when set, trimmed).
2. A security_barrier view or function, owner-only, that returns `display_name` for members of the calling teacher's OWN batches only.
3. Students can set and edit their own name; no other student can read it.

## Test that proves it
PGlite: a teacher sees names only for members of their own batches; another teacher and other students do not; length validation (1 char, 41 chars refused; 2 and 40 ok); null name allowed. `npm test`, `npm run typecheck`, `npm run build` pass.

## Design constraints
Privacy: ask for nothing else (no phone, no email, no photo). The name is never shown to other students.

## Notes / scope guard
No UI, no service code (79b, 79c). Do not change `teachers_public`. No avatars. Never edit an existing migration.

<!-- ralph 2026-11-18T09:58:16.528Z: committed + tests pass -->

<!-- 2026-11-19 review: migration renamed 0072 -> 0074_student_display_name.sql (clash with 0072_news_v2). -->
