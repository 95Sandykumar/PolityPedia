-- 0071_teacher_stats.sql  (issue 53a-teacher-stats-views, slice 1 of 3 of ticket 53)
--
-- (design.md section 4 calls this file 0048_teacher_stats. Numbers 0048 and
-- 0070 were taken by other tickets before this one was built, so it ships as
-- 0071. Nothing else about the design moved.)
--
-- ROLLBACK NOTE (read this first). Nothing here is applied to the live
-- database by this ticket. To undo, in this order:
--   1. drop view if exists public.batch_not_attempted;
--   2. drop view if exists public.batch_topic_accuracy;
--   3. drop view if exists public.batch_activity_7d;
--   4. drop view if exists public.teacher_follower_counts;
--   5. drop index if exists public.attempts_test_user_idx;
-- Nothing else is touched: this file adds NO policy, changes NO policy, and
-- alters NO table. Dropping the four views and the index puts the database
-- back exactly where 0070 left it.
--
-- WHAT THIS IS. Ticket 53 is teacher analytics. design.md section 4, row
-- `0048_teacher_stats`:
--
--   "Views: `teacher_follower_counts`, `batch_activity_7d`,
--    `batch_topic_accuracy`, `batch_not_attempted`. Owner-only via
--    security_barrier + `owns_batch()`."
--
-- Slice 53a is those four views and nothing else. 53b draws the teacher home
-- tiles, 53c the batch Insights tab.
--
-- WHY VIEWS AND NOT POLICIES. 0013_attempts.sql set the terms, and
-- 0020_batch_reports.sql kept them:
--
--   "PRIVACY. An attempt is a student's score. NOBODY else reads it: not
--    another student, and not the teacher who owns the paper. Teacher
--    reporting over batches is a later issue and will go through an
--    owner-rights view, the way `teachers_public` does in 0005, never by
--    widening these policies."
--
-- A statistic is reporting, so it goes the same way: an OWNER-RIGHTS VIEW.
-- `follows` is the same shape of problem from the other side: its only select
-- policy is `auth.uid() = user_id`, so a teacher cannot read the rows that
-- point AT them, and a follower count has to come out of a view too.
--
-- WHY NO `security_invoker`. Without it a view runs with the OWNER's rights,
-- so `attempts_select_own` and `follows_select_own` do not apply inside it.
-- That is the whole point: a teacher must count a sitting they can never read
-- as a row. DO NOT add `with (security_invoker = true)` here; every one of
-- these views would return nothing at all, with no error, and the teacher
-- screens would quietly go blank.
--
-- WHAT STOPS IT LEAKING is the `= auth.uid()` inside each definition, plus
-- `security_barrier`, which keeps the planner from pushing a caller's cheap
-- function past that filter. Each view carries its own filter, so "my batch
-- only" is a fact in Postgres and not a filter a route could forget. That is
-- also why `owns_batch()` is NOT called here: `b.teacher_id = auth.uid()` on
-- the batch row the view is already reading is the same test without a
-- function call per row, and it leaves the filter visible in the definition.
--
-- OWN TESTS ONLY, everywhere. Every number below counts sittings on tests
-- inside a set the BATCH'S OWN TEACHER owns (F-B4, the rule 0020 follows). A
-- member of my batch who sits another teacher's test is that teacher's
-- business, not mine, and the count would leak where my student studies.
--
-- ARCHIVED ROWS (0041) are NOT filtered out, which is what
-- `batch_report_tests` does today as well. An archived test still shows in
-- these numbers; the screen filters it. Keeping the two report families
-- consistent matters more here than hiding a row, and archive behaviour
-- belongs to ticket 45.
--
-- NO UI in this slice, and no row is written: four read-only views and one
-- index.

-- --------------------------------------------------------------------------
-- 1. The index these views read `attempts` by
-- --------------------------------------------------------------------------
--
-- Every existing index on `attempts` leads with `user_id` (0013, 0017, 0018,
-- 0066), because every existing read is "this student's sittings". These
-- views read the other way round: `batch_not_attempted` asks "did ANY of
-- these members submit THIS test", one test at a time. A (test_id, user_id)
-- index answers that with an index-only lookup instead of a scan per member.
create index if not exists attempts_test_user_idx
  on public.attempts (test_id, user_id)
  where test_id is not null;

comment on index public.attempts_test_user_idx is
  'The teacher-side read of attempts: given a test, which members sat it. Every other index on this table leads with user_id, which is the student-side read. Issue 53a-teacher-stats-views.';

-- --------------------------------------------------------------------------
-- 2. teacher_follower_counts
-- --------------------------------------------------------------------------
--
-- One row for the signed-in teacher, or no row at all for anybody else. The
-- 7-day change is a GAIN and not a net change on purpose: `follows` keeps no
-- history, so an unfollow removes the row and leaves nothing to subtract.
-- `followers_7d_ago` is therefore "followers who were already here a week
-- ago", which is the number a tile needs to draw "+1 this week".
--
-- `left join`, so a teacher nobody follows yet reads 0 and not an empty list:
-- a tile with no row cannot tell "zero followers" from "failed to load".
create or replace view public.teacher_follower_counts with (security_barrier = true) as
select
  t.user_id                      as teacher_id,
  count(f.user_id)::int          as followers,
  count(f.user_id) filter (
    where f.created_at < now() - interval '7 days'
  )::int                         as followers_7d_ago,
  count(f.user_id) filter (
    where f.created_at >= now() - interval '7 days'
  )::int                         as gained_7d
from public.teachers t
left join public.follows f
  on f.teacher_id = t.user_id
where t.user_id = auth.uid()
group by t.user_id;

comment on view public.teacher_follower_counts is
  'The signed-in teacher''s own follower count and the last 7 days of it (gained_7d + followers_7d_ago = followers). Owner-rights view: follows_select_own lets a teacher read none of the rows that point at them, so the count has to come from here. One row, or none for a non-teacher. Issue 53a-teacher-stats-views.';

revoke all on public.teacher_follower_counts from anon, authenticated;
grant select on public.teacher_follower_counts to authenticated;

-- --------------------------------------------------------------------------
-- 3. batch_activity_7d
-- --------------------------------------------------------------------------
--
-- One row per batch the signed-in teacher owns: how many members, how many of
-- them did anything in the last 7 days, and how many sittings that was.
--
-- `started_at` and not `submitted_at` is the activity clock: a student who
-- opened a test yesterday and has not finished is active, and a teacher
-- chasing a quiet batch needs to see that.
--
-- All three joins are LEFT joins, so a batch with no members and a batch with
-- no activity both read 0 rather than vanishing from the list.
create or replace view public.batch_activity_7d with (security_barrier = true) as
select
  b.id                           as batch_id,
  count(distinct m.user_id)::int as members,
  count(distinct a.user_id)::int as active_7d,
  count(distinct a.id)::int      as attempts_7d
from public.batches b
left join public.batch_members m
  on m.batch_id = b.id
left join public.attempts a
  on a.user_id = m.user_id
 and a.test_id is not null
 and a.started_at >= now() - interval '7 days'
 -- OWN TESTS ONLY (see the header): a sitting on another teacher's test is
 -- not this batch's activity, and counting it would say where my student
 -- studies.
 and exists (
   select 1
   from public.mock_tests t
   join public.mock_sets s
     on s.id = t.set_id
   where t.id = a.test_id
     and s.teacher_id = b.teacher_id
 )
where b.teacher_id = auth.uid()
group by b.id;

comment on view public.batch_activity_7d is
  'Per batch of the signed-in teacher: members, members who started a sitting on one of that teacher''s own tests in the last 7 days, and how many sittings that was. Counts from started_at, so an open sitting is activity. Owner-rights view, filtered by teacher_id = auth.uid(). Read it as ?batch_id=eq.<id>. Issue 53a-teacher-stats-views.';

revoke all on public.batch_activity_7d from anon, authenticated;
grant select on public.batch_activity_7d to authenticated;

-- --------------------------------------------------------------------------
-- 4. batch_topic_accuracy
-- --------------------------------------------------------------------------
--
-- One row per batch per topic: how many answers the batch gave on that topic
-- and how many were right. This is where the ticket 49 tags earn their keep.
--
-- The topic of an ANSWER is `questions.topic_id`, not the test's: a full-length
-- paper spans ten units, so the question's own tag is the only honest grain.
-- `coalesce(q.topic_id, t.topic_id)` falls back to the test's tag for a topic
-- test whose questions were never tagged one by one, which is the common shape
-- of a 10-minute topic drill. A question with neither tag is simply not in the
-- report (an inner join), because "untagged" is not a topic.
--
-- Only SUBMITTED sittings, and only rows with a chosen option: a question left
-- marked-for-later has `chosen_idx` null and is not a wrong answer. `is_correct
-- is true` and not `is_correct`, so an unmarked verdict (null) counts as an
-- answer given but never as a right one.
--
-- `answers` and `right_answers` ship beside `percent_right` on purpose: the
-- percent is rounded to a whole number for a tile, and a screen that needs
-- "3 of 5" must not have to reverse the rounding to get it.
create or replace view public.batch_topic_accuracy with (security_barrier = true) as
select
  b.id          as batch_id,
  tp.id         as topic_id,
  tp.subject_id as subject_id,
  tp.name_en    as topic_name,
  count(*)::int as answers,
  count(*) filter (where aa.is_correct is true)::int as right_answers,
  round(
    100.0 * count(*) filter (where aa.is_correct is true) / count(*)
  )::int        as percent_right
from public.batches b
join public.batch_members m
  on m.batch_id = b.id
join public.attempts a
  on a.user_id = m.user_id
 and a.test_id is not null
 and a.submitted_at is not null
join public.mock_tests t
  on t.id = a.test_id
-- OWN TESTS ONLY (see the header).
join public.mock_sets s
  on s.id = t.set_id
 and s.teacher_id = b.teacher_id
join public.attempt_answers aa
  on aa.attempt_id = a.id
 and aa.chosen_idx is not null
join public.questions q
  on q.id = aa.question_id
join public.topics tp
  on tp.id = coalesce(q.topic_id, t.topic_id)
where b.teacher_id = auth.uid()
group by b.id, tp.id, tp.subject_id, tp.name_en;

comment on view public.batch_topic_accuracy is
  'Per batch of the signed-in teacher, per ticket-49 topic: answers given, answers right, and percent right rounded to a whole number. The topic is the QUESTION''s tag, falling back to the test''s for an untagged topic test. Submitted sittings on the teacher''s own tests only; a question left marked-for-later is not an answer. Owner-rights view, filtered by teacher_id = auth.uid(). Issue 53a-teacher-stats-views.';

revoke all on public.batch_topic_accuracy from anon, authenticated;
grant select on public.batch_topic_accuracy to authenticated;

-- --------------------------------------------------------------------------
-- 5. batch_not_attempted
-- --------------------------------------------------------------------------
--
-- "Who has not done this test yet": one row per (batch, test, member) where
-- that member has no SUBMITTED sitting of that test. Read it for one test as
-- `?batch_id=eq.<id>&test_id=eq.<id>`.
--
-- The tests are the ones the batch GETS FREE (`batch_sets`), which is the work
-- the teacher handed out and so the only list worth chasing. A member who
-- started the test and has not finished is still on the list: an open sitting
-- is not a submit, and 0020's report would show them no score either.
create or replace view public.batch_not_attempted with (security_barrier = true) as
select
  b.id      as batch_id,
  t.id      as test_id,
  m.user_id as user_id
from public.batches b
join public.batch_members m
  on m.batch_id = b.id
join public.batch_sets bs
  on bs.batch_id = b.id
-- OWN TESTS ONLY (see the header). A batch cannot hand out another teacher's
-- set today, and this join makes that true in the view as well.
join public.mock_sets s
  on s.id = bs.set_id
 and s.teacher_id = b.teacher_id
join public.mock_tests t
  on t.set_id = s.id
where b.teacher_id = auth.uid()
  and not exists (
    select 1
    from public.attempts a
    where a.test_id = t.id
      and a.user_id = m.user_id
      and a.submitted_at is not null
  );

comment on view public.batch_not_attempted is
  'Per batch of the signed-in teacher: which members have NO submitted sitting of which test, over the tests the batch gets free. An open sitting still counts as not attempted. Owner-rights view, filtered by teacher_id = auth.uid(). Read it as ?batch_id=eq.<id>&test_id=eq.<id>. Issue 53a-teacher-stats-views.';

revoke all on public.batch_not_attempted from anon, authenticated;
grant select on public.batch_not_attempted to authenticated;
