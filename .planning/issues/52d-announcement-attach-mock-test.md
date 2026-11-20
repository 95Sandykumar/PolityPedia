---
id: 52d-announcement-attach-mock-test
status: blocked
type: afk
depends_on: [52b-announcements-teacher-tab, 52c-announcements-student-side]
---
# Batch announcements 4 of 4: attach a mock test to a post

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` section 4. DB tests use PGlite. Slice of ticket 52. `batch_posts.test_id` exists from 52a.

## What to build
1. Composer option "Attach a mock test": a picker listing tests from the batch's sets only; saves `test_id`.
2. Student post renders a Start button for the attached test (opens the normal start screen for that test; access rules unchanged). If the test is no longer readable by the student, show the post without the button.

## Test that proves it
Route test: a test outside the batch's sets is refused; detaching works. Component test: Start button href is right and hidden when the test is not accessible. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No new migration. No change to set access rules. Do not edit package.json.

<!-- ralph 2026-11-18T08:20:02.628Z: upstream 50a-mock-editor-reorder blocked -->
