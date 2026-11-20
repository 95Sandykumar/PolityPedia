---
id: 87-alias-teacher-photo-privacy
status: done
type: afk
depends_on: [46-teacher-setup-checklist]
---
# An alias teacher's photo must not be fetchable (privacy, from the 1117 review M2)

## Context
PolityPedia is a Next.js web app in `web/`. Ticket 46 added a public `avatars` bucket (`web/supabase/storage-setup.sql`) and a photo upload (`web/src/lib/teacher-setup/photo-route.ts`, `web/src/components/teacher-setup.tsx`). The object path is `avatars/<user_id>/avatar.webp`, and `teachers_public` exposes `user_id`. So an alias-mode teacher's uploaded face is readable by anyone who builds the URL, while `teacher-avatar.tsx` promises "the real photo is not even fetchable".

## Definition of done
1. The photo upload is refused (clear message, EN and HI) unless the teacher's `identity_mode` is `public`. The setup screen hides or explains the photo step for alias teachers.
2. AND the object name is unguessable (random id per upload, stored in `photo_path`), so a past upload cannot be found from `user_id`. Old file deleted on replace.
3. Tests: the route refuses an alias teacher; the stored path is not derivable from the user id.

## Scope guard
No migration unless needed (next free number after 0069). Never edit an existing migration. Never apply live.

<!-- ralph 2026-11-18T09:18:22.544Z: committed + tests pass -->
