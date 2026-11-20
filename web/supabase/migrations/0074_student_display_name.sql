-- 0074_student_display_name.sql  (issue 79a-display-name-schema, slice 1 of 3 of ticket 79)
--
-- (The plan for ticket 79 calls this file 0079_student_display_name. The
-- numbers up to 0073 were taken by other tickets before this one was built, so
-- it ships as 0074, the next free number. It was first built as 0072, which
-- clashed with 0072_news_v2; the review of 2026-11-19 caught that and it moved
-- to 0074. It depends only on batches, batch_members and profiles, so running
-- after 0073 is safe. Nothing else about the plan moved.)
--
-- ROLLBACK NOTE (read this first). Nothing here is applied to the live
-- database by this ticket. To undo, in this order:
--   1. drop view if exists public.batch_member_names;
--   2. drop trigger if exists profiles_normalise_display_name on public.profiles;
--   3. drop function if exists public.profiles_normalise_display_name();
--   4. alter table public.profiles
--        drop constraint if exists profiles_display_name_check;
-- The COLUMN is 0002's and stays either way, so nothing a student typed is
-- lost by rolling back. This file adds NO policy, changes NO policy, adds no
-- column and drops none. Steps 1 to 4 put the database back where 0071 left it.
--
-- WHAT THIS IS. persona-3 gap 8 and step 17: the teacher's batch report shows
-- a short user id, because the app never collects a name. 0002 gave
-- `profiles.display_name` a column and nothing else: any length, any padding,
-- and no way at all for a teacher to read it. A teacher reading the roll
-- through `batch_members` gets uuids.
--
-- Two things, and only two:
--
--   1. the column becomes a NAME. Trimmed on write, 2 to 40 characters when
--      set, still null for a student who never gave one.
--   2. ONE owner-rights view, `batch_member_names`, so the batch's own teacher
--      can read the names of THEIR OWN members, and nobody else reads a name.
--
-- THE PRIVACY RULE (ticket 79 design constraint). The name is never shown to
-- another student, and the app asks for nothing else: no phone, no email, no
-- photo, no avatar. `profiles` keeps its 0002 policy (own row only), which is
-- what makes the view the only other door, and the view's filter is
-- `b.teacher_id = auth.uid()`. A student is nobody's `batches.teacher_id`, so
-- the view is empty for a student, including for their own name.
--
-- SCOPE. No UI and no service code (79b), no reports (79c). `teachers_public`
-- is not touched: a teacher's public name is a different thing, set in 0005
-- and 0067, and it is a different column on a different table.

-- ---------------------------------------------------------------------------
-- 1. The column becomes a name
-- ---------------------------------------------------------------------------
--
-- WHY A TRIGGER AND A CONSTRAINT, not one or the other.
--
-- The constraint is the TRUTH: a stored name is trimmed and 2 to 40
-- characters. It is checked on every write, from a screen, from a REST call or
-- from a psql session, so no client can store something else.
--
-- The trigger is the KINDNESS. The name arrives from a phone keyboard that
-- adds a space after a word, and `' Asha '` is the same name as `'Asha'`, not
-- an error to show a student who typed it correctly. BEFORE triggers run
-- before constraints are checked, so the trim happens first and the constraint
-- then judges the value that will really be stored.
--
-- Trimming to empty means CLEARING the name (`nullif`), because "I would
-- rather not say" is a real answer: the column allows null and the report
-- falls back to what it shows today.
--
-- `' A '` is still refused. Padding is forgiven; a one-character name is not a
-- name, and the report has to be readable by the teacher who is looking for a
-- student in it.

create or replace function public.profiles_normalise_display_name()
returns trigger
language plpgsql
-- No SECURITY DEFINER: it only rewrites the row being written, which the
-- caller already holds, and it reads nothing.
set search_path = public, pg_temp
as $$
begin
  -- Tabs and newlines as well as spaces: the name can arrive pasted.
  new.display_name := nullif(btrim(new.display_name, E' \t\r\n'), '');
  return new;
end;
$$;

comment on function public.profiles_normalise_display_name() is
  'Trims profiles.display_name on write and turns an all-space name into null (clearing it). Runs BEFORE profiles_display_name_check, so the constraint judges the value that is really stored. Issue 79a-display-name-schema.';

drop trigger if exists profiles_normalise_display_name on public.profiles;

-- Every insert and every update, not `update of display_name`: a legacy row
-- with untrimmed padding is then fixed the next time anything on it is saved.
create trigger profiles_normalise_display_name
  before insert or update on public.profiles
  for each row
  execute function public.profiles_normalise_display_name();

-- `add constraint` has no `if not exists` form, so drop then add: the file
-- stays re-runnable, which is what the PGlite harness and a repeated deploy
-- both need.
alter table public.profiles
  drop constraint if exists profiles_display_name_check;
alter table public.profiles
  add constraint profiles_display_name_check
    check (
      display_name is null
      or (
        display_name = btrim(display_name, E' \t\r\n')
        and char_length(display_name) between 2 and 40
      )
    );

comment on column public.profiles.display_name is
  'The student''s own name for a teacher''s roll and report (ticket 79). Null when they never gave one. Trimmed, 2 to 40 characters when set. Read by the owner through the profiles policy, and by the batch''s teacher through batch_member_names. NEVER readable by another student. Issue 79a-display-name-schema.';

-- ---------------------------------------------------------------------------
-- 2. batch_member_names: the one door for a teacher
-- ---------------------------------------------------------------------------
--
-- WHY A VIEW AND NOT A WIDER POLICY ON `profiles`. 0002 says "a user reads and
-- edits only their own row", and the whole privacy claim of this ticket rests
-- on that sentence staying true. A policy that let a teacher read other
-- `profiles` rows would hand them `role` and `lang` too, and would have to be
-- re-read by anybody auditing 0002 later. The view hands over ONE column, for
-- ONE relationship, and leaves 0002 untouched. Same shape as the promise 0013
-- made and 0020 kept.
--
-- WHY NO `security_invoker`. Without it the view runs with the OWNER's rights,
-- so `profiles_select_own` does not apply inside it. That is the point: a
-- teacher must read a name they can never read as a `profiles` row. DO NOT add
-- `with (security_invoker = true)`; the view would return nothing at all and
-- the roll would go blank with no error.
--
-- WHAT STOPS IT LEAKING is `where b.teacher_id = auth.uid()` plus the join
-- through `batch_members`. Two things have to be true before one name appears:
--
--   1. the caller owns the batch,
--   2. the student is a CURRENT member of it.
--
-- Drop either and the row disappears. Teacher B reading batch A fails (1). A
-- removed student fails (2), and leaves the roll with their name. A student
-- fails (1) even for their own name, which is the privacy rule in Postgres
-- rather than in a page.
--
-- `security_barrier` is on, as on `teachers_public` (0005) and the report
-- views (0020): it stops the cheap trick where a user-supplied function in the
-- caller's WHERE clause runs before the view's own filter and sees the rows it
-- was meant to hide.
--
-- LEFT JOIN on `profiles`, so a member whose profile row is somehow missing is
-- still on the roll with a null name. A roll that silently drops a student is
-- worse than a roll with a blank in it.
--
-- NO INDEX NEEDED: the join walks `batch_members` by its own primary-key
-- prefix (`batch_id`) and `profiles` by its primary key.

create or replace view public.batch_member_names with (security_barrier = true) as
select
  b.id           as batch_id,
  m.user_id      as user_id,
  p.display_name as display_name
from public.batches b
join public.batch_members m
  on m.batch_id = b.id
left join public.profiles p
  on p.id = m.user_id
where b.teacher_id = auth.uid();

comment on view public.batch_member_names is
  'The display_name of every CURRENT member of a batch the signed-in teacher owns, and nothing else (ticket 79). Owner-rights view filtered by teacher_id = auth.uid(), so a teacher reads a name they can never read as a profiles row, and a student reads no name at all, not even their own. Issue 79a-display-name-schema.';

-- Supabase's default privileges have already handed SELECT to anon and
-- authenticated by now, so the revoke is what makes the grant mean something.
-- A visitor who is not signed in gets `permission denied`, not an empty list.
revoke all on public.batch_member_names from anon, authenticated;
grant select on public.batch_member_names to authenticated;
