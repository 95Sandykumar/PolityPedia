---
id: 93-alias-teacher-old-photo-cleanup
status: todo
type: human
depends_on: [87-alias-teacher-photo-privacy]
---
# Old alias-teacher face photos are still public (from the 11-19 review)

## Context
Ticket 87 stops new alias uploads. A teacher who uploaded under ticket 46 still has a real face at the guessable URL `<uid>/avatar.webp` in the public `avatars` bucket. The cleanup in `web/src/lib/teacher-setup/photo-route.ts` only runs when that teacher posts a photo, and the setup screen now hides that step for alias teachers. A teacher who switches from public to alias leaves the file too.

## Definition of done (Boss runs it, not Ralph)
1. Write reviewed SQL or a script that lists then deletes `storage.objects` rows in `avatars` whose name matches `%/avatar.webp` for a teacher whose `identity_mode` is `alias`. List first, delete second.
2. Boss reads the list and runs the delete.
3. Also decide: when a teacher switches public to alias, delete the file in the same step.

## Scope guard
Never run live without Boss. Read-only list first.
