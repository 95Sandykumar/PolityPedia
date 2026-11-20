-- 0073_student_progress.sql  (issue 70a-progress-schema, slice 1 of 2 of ticket 70)
--
-- (The plan for ticket 70 named this file `0078_student_progress`. Numbers
-- 0073 to 0077 were still free when this slice was built, so it ships as
-- 0073. Nothing else about the design moved.)
--
-- ROLLBACK NOTE (read this first). Nothing here is applied to the live
-- database by this ticket. To undo:
--   1. drop function if exists public.student_progress();
-- That is the whole list. This file adds NO table, NO column, NO index and NO
-- policy, and it changes none that exist. Dropping the one function puts the
-- database back exactly where 0072 left it.
--
-- WHAT THIS IS. Today Me shows email, language and plan. Nothing anywhere
-- sums a student's own work up (persona-2 walk, step 12: "There is no
-- progress anywhere: no tests taken, accuracy, streak"). This function is the
-- numbers behind the "Your progress" section. Slice 70a is the function and
-- its tests; 70b is the reader and the Me UI.
--
-- ONE CALL FOR THE WHOLE SECTION (B8). Four numbers and a 14-day strip come
-- back as ONE ROW of one call, so the Me page cannot turn one section into
-- five round trips. The strip is `jsonb`, oldest day first, because a
-- 14-element array of a composite type is painful to read over PostgREST and
-- the screen wants `[{ day, answered }, ...]` exactly as it draws it.
--
-- ALWAYS EXACTLY ONE ROW, zeros included. Every number is an aggregate, so a
-- brand new student gets a row of zeros and 14 zero days rather than no row
-- at all. That is deliberate: `0 rows` and `failed to load` look the same to
-- a screen, and 70b has to show a friendly empty state for one and the
-- read-error state with Retry for the other. An empty strip here means
-- "14 days, all zero", not "no array": the component draws 14 cells either
-- way.
--
-- WHY A FUNCTION AND NOT A VIEW. A view would have to hang off a one-row-per
-- -user table (`profiles`) to give a new student a row at all, and the 14-day
-- strip needs a `generate_series` per caller. A function says "the caller's
-- own progress" in its name and takes no argument that could point at
-- somebody else.
--
-- WHY NO `security definer`. Nothing here is hidden from the caller: a
-- student may already read every row this counts (`attempts_select_own` and
-- `attempt_answers_select_own`, 0013). So the function runs with INVOKER
-- rights and RLS applies inside it, exactly as it would to the same query
-- from the browser. The `a.user_id = auth.uid()` filter below is therefore
-- the SECOND lock on the same door, not the only one: if a later ticket ever
-- widens an attempts policy (teacher reporting goes through owner-rights
-- views, 0071, so it should not), this function still answers for the caller
-- and nobody else. A service-role call has no `sub` claim, so `auth.uid()` is
-- NULL and it reads zeros; that is correct, because "my progress" is
-- meaningless without a "my".
--
-- NO NEW INDEX, on purpose (the issue asks for the check). Every read below
-- is "this student's sittings", and `attempts` already has four indexes that
-- lead with `user_id` (0013 x2, 0017, 0018). The two in 0013 are partial on
-- `paper_id is not null` and `test_id is not null`, and `attempts_one_parent
-- _check` makes exactly one of those true for EVERY row, so the pair covers
-- the whole table with no gap. `attempt_answers` is reached by its primary
-- key prefix `(attempt_id)`. Adding a fifth index would cost every answer
-- write for nothing.
--
-- THE INDIA DAY. A streak is a run of CALENDAR days, and the calendar is the
-- student's: Asia/Kolkata. `public.ist_today()` (0022) and
-- `public.ist_date_of()` (0032) are the two expressions the rest of the app
-- already counts days with, so a day cannot start at one moment for the AI
-- cap and another for a streak. An answer at 20:00 UTC belongs to the NEXT
-- India day (01:30 IST), and this function puts it there.
--
-- WHAT COUNTS AS A DAY OF STREAK: at least one ANSWERED question, which is
-- `attempt_answers.chosen_idx is not null`. A question only marked for later
-- has no chosen option (0013) and is not work done. An OPEN sitting counts:
-- a student who answered 20 questions tonight and has not submitted has
-- practised today, and a streak that broke because the app was closed at
-- 23:58 would be a lie. `tests_taken` is the other way round, and submitted
-- only, because an open sitting is not a test taken.
--
-- THE STREAK IS ANCHORED TO TODAY **OR** YESTERDAY. Answered today: the run
-- ends today. Nothing today but something yesterday: the run ends yesterday
-- and is still ALIVE, because the day is not over and the student has not
-- missed anything yet. Nothing on either: the streak is 0. Without the
-- yesterday anchor the number would collapse to 0 at every midnight IST and
-- climb back at the first answer, which is the one thing a streak must never
-- do.
--
-- READ-ONLY. No row is written anywhere by this file.

create or replace function public.student_progress()
returns table (
  tests_taken      integer,
  answers_given    integer,
  answers_right    integer,
  accuracy_percent integer,
  current_streak   integer,
  activity         jsonb
)
language sql
stable
set search_path = public, pg_temp
as $$
  with my_attempts as (
    -- `= auth.uid()` as well as RLS: see the header. NULL uid reads nothing.
    select a.id, a.submitted_at
    from public.attempts a
    where a.user_id = auth.uid()
  ),
  my_answers as (
    -- One row per question this student really answered, on its India day.
    select
      aa.is_correct,
      public.ist_date_of(aa.answered_at) as day
    from public.attempt_answers aa
    join my_attempts a on a.id = aa.attempt_id
    where aa.chosen_idx is not null
  ),
  my_days as (
    select distinct day from my_answers
  ),
  anchor as (
    -- Today if there is an answer today, else yesterday if there is one
    -- yesterday, else NULL: the streak is over. Always exactly one row,
    -- because `max()` over no rows is NULL.
    select max(day) as day
    from my_days
    where day >= public.ist_today() - 1
  ),
  run as (
    -- Walk back from the anchor. `back` is 1 for the anchor day, 2 for the
    -- day before it, and so on.
    select
      d.day,
      anchor.day as anchor_day,
      row_number() over (order by d.day desc) as back
    from my_days d
    cross join anchor
    where anchor.day is not null
      and d.day <= anchor.day
  ),
  totals as (
    select
      (select count(*) from my_attempts where submitted_at is not null)::integer as tests_taken,
      (select count(*) from my_answers)::integer                                 as answers_given,
      (select count(*) from my_answers where is_correct is true)::integer        as answers_right,
      -- `anchor_day - day` is how many days back the row sits; `back - 1` is
      -- how many days back it WOULD sit with no gap. They agree for the
      -- unbroken run at the top and, once a day is missed, the difference
      -- only grows, so this counts the leading run and stops.
      (
        select count(*)
        from run
        where run.anchor_day - run.day = run.back - 1
      )::integer                                                                as current_streak
  ),
  strip as (
    -- The last 14 India days, today last. A day with no answer is a row with
    -- a zero, never a missing row: the screen draws 14 cells.
    select
      g.day::date as day,
      (select count(*) from my_answers m where m.day = g.day::date)::integer as answered
    from generate_series(
      (public.ist_today() - 13)::timestamp,
      (public.ist_today())::timestamp,
      interval '1 day'
    ) as g(day)
  )
  select
    t.tests_taken,
    t.answers_given,
    t.answers_right,
    -- 0 and not NULL when nothing is answered yet: the empty state is zeros.
    case
      when t.answers_given = 0 then 0
      else round(100.0 * t.answers_right / t.answers_given)::integer
    end as accuracy_percent,
    t.current_streak,
    (
      select jsonb_agg(
        jsonb_build_object('day', s.day, 'answered', s.answered)
        order by s.day
      )
      from strip s
    ) as activity
  from totals t
$$;

comment on function public.student_progress() is
  'The SIGNED-IN student''s own progress for "Your progress" in Me, one row always: tests_taken (submitted sittings), answers_given and answers_right (questions with a chosen option, open sittings included), accuracy_percent (rounded whole percent, 0 when nothing is answered), current_streak (India days in a row with at least one answered question, anchored to today or yesterday) and activity (jsonb, the last 14 India days oldest first, each { day, answered }). SECURITY INVOKER, so RLS applies, and filtered by auth.uid() on top of it. A new student reads zeros and 14 zero days, never no row. Issue 70a-progress-schema.';

-- Supabase's default privileges have already handed EXECUTE to anon and
-- authenticated by the time this line runs, so say who may call it out loud.
-- A signed-in student only: there is no "my progress" for a visitor.
revoke all on function public.student_progress() from public, anon, authenticated;
grant execute on function public.student_progress() to authenticated;
