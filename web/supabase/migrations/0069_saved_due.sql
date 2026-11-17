-- 0069_saved_due.sql  (issue 74-spaced-repetition)
--
-- ROLLBACK NOTE (read this first). Nothing here is applied to the live
-- database by this ticket. To undo, in this order:
--   1. drop index if exists public.saved_questions_due_idx;
--   2. drop policy if exists saved_questions_update_own on public.saved_questions;
--   3. revoke update (due_at, interval_days, repetitions)
--        on public.saved_questions from authenticated;
--      (0014 left no update policy, so with the policy gone the table is back to
--      "no student update at all", which is how it started.)
--   4. alter table public.saved_questions drop constraint if exists saved_questions_schedule_check;
--   5. alter table public.saved_questions
--        drop column if exists due_at,
--        drop column if exists interval_days,
--        drop column if exists repetitions;
-- Dropping the columns loses every schedule. The saved questions themselves
-- are untouched. The old comment "NO SPACED REPETITION" in 0014 is history and
-- is not edited.
--
-- WHAT THIS IS. A wrong answer in the Saved list gets a due date. The rule
-- (1 day after a wrong answer, then 3, then 7 for each right one, back to 1 on
-- a wrong one) lives in ONE place, the pure function `nextSchedule()` in
-- `src/lib/saved/schedule.ts`. This file only STORES what it returns and
-- refuses a value that is not on the ladder, so the database stays the gate
-- without holding a second copy of the rule.
--
-- THE COLUMNS.
--   due_at         the India midnight that starts the due day. Null for a
--                  Marked row: only wrong answers are scheduled.
--   interval_days  the gap that produced due_at: 1, 3 or 7.
--   repetitions    right answers in a row since the last wrong one.
-- `due_at` and `interval_days` are set together or not at all.
--
-- WHO MAY WRITE THEM. 0014 had no update policy because all three of its
-- columns are the key. Now a student may UPDATE their own row, but only the
-- three schedule columns: the privilege is column level, so `tag`,
-- `question_id`, `user_id` and `created_at` (the "first saved" date the list
-- order depends on) stay unchangeable. The row filter is the same
-- `auth.uid() = user_id` as every other policy on this table.
--
-- NO ANSWER KEY IS INVOLVED (0030, 0066). The schedule holds a date and two
-- counters, never a verdict the server worked out from `correct_idx`. The
-- caller says "I got it right", exactly as the player already says it by
-- writing `attempt_answers.is_correct`, so this cannot be used to learn the
-- answer to a question the student may not read.

alter table public.saved_questions
  add column if not exists due_at timestamptz,
  add column if not exists interval_days integer,
  add column if not exists repetitions integer not null default 0;

alter table public.saved_questions
  drop constraint if exists saved_questions_schedule_check;
alter table public.saved_questions
  add constraint saved_questions_schedule_check check (
    repetitions >= 0
    and (interval_days is null or interval_days in (1, 3, 7))
    and ((due_at is null) = (interval_days is null))
    and (tag = 'wrong' or due_at is null)
  );

comment on column public.saved_questions.due_at is
  'When the question is due for review: the India midnight that starts the due day. Null for a Marked row. Written by the app from nextSchedule() in src/lib/saved/schedule.ts. Issue 74-spaced-repetition.';
comment on column public.saved_questions.interval_days is
  'The review gap in days that produced due_at: 1, 3 or 7. Set together with due_at.';
comment on column public.saved_questions.repetitions is
  'Right answers in a row since the last wrong answer. A wrong answer resets it to 0.';

-- Wrong questions saved before this ticket are due now: the student has never
-- reviewed them, so the first look is owed.
update public.saved_questions
set due_at = now(), interval_days = 1, repetitions = 0
where tag = 'wrong' and due_at is null;

-- The badge and the due-first order ask "my wrong rows, due soonest first".
create index if not exists saved_questions_due_idx
  on public.saved_questions (user_id, due_at)
  where tag = 'wrong';

-- The 3 schedule columns only. Anything else on the row stays frozen.
revoke update on public.saved_questions from authenticated, anon;
grant update (due_at, interval_days, repetitions)
  on public.saved_questions to authenticated;

create policy saved_questions_update_own on public.saved_questions
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
