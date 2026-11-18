---
id: 50e-publish-checklist-and-preview
status: blocked
type: afk
depends_on: [50d-bulk-paste-ui]
---
# Mock editor 5 of 6: publish checklist panel and preview as student

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` sections 5 and 6. DB tests use PGlite. Slice of ticket 50.

Today: `publish_mock_set()` refuses unchecked questions. The question player already has a practice mode.

## What to build
1. Publish checklist panel (pure function `publishChecklist(set)` plus a panel): question count, unchecked count, missing answer (hard errors), missing topic and duplicate stems (warnings only). The Publish button stays disabled while any hard error exists.
2. Preview as student: a teacher-only button that opens the existing player in read-only practice mode for the draft. Nothing is recorded (no attempt rows, no answers written).

## Test that proves it
Unit tests for `publishChecklist` (each hard error, each warning, clean set). Route/component test: preview route refuses a non-owner and writes no attempt rows. Component test: Publish disabled with a hard error, enabled with only warnings. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No new migration. No change to `publish_mock_set()` rules. Do not edit package.json.

<!-- ralph 2026-11-18T08:20:02.635Z: upstream 50a-mock-editor-reorder blocked -->
