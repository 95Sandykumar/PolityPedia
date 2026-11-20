---
id: 90-today-card-starts-due-questions
status: todo
type: afk
depends_on: [75-today-card]
---
# The Today card must start the questions that are due (from the 11-19 review of night 11-18)

## Context
`web/src/components/today-card.tsx` `start()` calls `sessions.start('wrong')`. That runs `start_saved_session('wrong')` (`web/supabase/migrations/0052_saved_session.sql` around line 139), which takes the newest 50 saved wrong questions. The card says "N questions due", but the sitting can hold none of them (60 saved, the 10 oldest due).

## Definition of done
1. Start opens a sitting made of the due questions (oldest due first), not the newest 50 wrong ones. Use a new migration (next free number: 0075) that orders by due date, or a function that takes the due ids.
2. The card count and the sitting size agree.
3. Test: 60 saved wrong questions, 10 due, the sitting holds those 10.

## Scope guard
Never edit an existing migration. Never apply live. A page view still must not write.
