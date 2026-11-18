---
id: 50f-autosave-and-live-set-edits
status: blocked
type: afk
depends_on: [50e-publish-checklist-and-preview]
---
# Mock editor 6 of 6: autosave and editing a live set

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` sections 5 and 6. DB tests use PGlite. Slice of ticket 50.

Today: answer-key changes after publish go through the key lock (`0030_exam_key_lock.sql`); keep that path. Removing a live question uses the archive path from ticket 45.

## What to build
1. Autosave of draft edits: debounced 1.5 s, one request per pause, a "Saved" indicator, and a visible error with Retry on failure.
2. Live set: editing stem, options or explanation of a live question is allowed (typo fix) and sets an `edited` mark; changing `correct_idx` goes through the key-lock flow; removing a live question uses the archive path from ticket 45.

## Test that proves it
Fake-timer test: ten edits inside 1.5 s send one request; a failed save shows Retry. PGlite/route: live typo fix sets the edited mark; `correct_idx` change without the key-lock flow refused; remove on a live question archives. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No new migration unless the `edited` mark has no column yet and cannot be derived; if one is strictly needed, use the next free number after 0069 at build time (check `web/supabase/migrations` for what is already taken) and say why in the header. No .docx import, no question bank, no AI writer. Do not edit package.json.

<!-- ralph 2026-11-18T08:20:02.636Z: upstream 50a-mock-editor-reorder blocked -->
