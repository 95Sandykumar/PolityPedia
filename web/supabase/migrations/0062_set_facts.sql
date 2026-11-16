-- 0062_set_facts.sql  (issue 62-prepay-card-and-my-purchases)
--
-- One number a student needs BEFORE paying and cannot read: how many questions
-- a mock set holds in all.
--
-- WHY A FUNCTION. The mock paywall (`questions_mock_needs_access`, 0016) hides
-- every question of a test the student has not paid for, so a student looking
-- at a locked set counts zero rows even though the set has hundreds. Loosening
-- that policy would hand out the questions themselves. A SECURITY DEFINER
-- function that returns only a COUNT leaks nothing a price card does not
-- already say: "this set has 300 questions".
--
-- WHAT IT COUNTS. The same rows the student will be able to sit once they pay:
-- LIVE questions of a LIVE, not-archived set of an APPROVED teacher, on tests
-- that are not archived. It answers nothing for a draft or archived set, so a
-- teacher's unfinished work stays private (the row is simply absent).
--
-- BOUNDED. At most 50 set ids per call (`for_sets[1:50]`), so a caller cannot
-- ask for the whole catalogue in one request. A teacher portfolio page holds
-- 20 sets at most.
--
-- READ-ONLY. No table is written. Nothing here touches purchases, set_access
-- or the grant, so the money path is unchanged.
--
-- ROLLBACK: drop function public.mock_set_question_counts(uuid[]);

create or replace function public.mock_set_question_counts(for_sets uuid[])
returns table (set_id uuid, question_count integer)
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select
    s.id as set_id,
    count(q.id)::integer as question_count
  from public.mock_sets s
  join public.teachers_public tp on tp.user_id = s.teacher_id
  left join public.mock_tests t
    on t.set_id = s.id
   and t.archived_at is null
  left join public.questions q
    on q.test_id = t.id
   and q.status = 'live'
  where s.id = any (for_sets[1:50])
    and s.status = 'live'
    and s.archived_at is null
  group by s.id
$$;

comment on function public.mock_set_question_counts(uuid[]) is
  'How many live questions each LIVE mock set holds, for the pre-pay facts card. SECURITY DEFINER because the paywall hides the questions of a set the student has not paid for; it returns a count and nothing else. At most 50 sets per call. Issue 62-prepay-card-and-my-purchases.';

-- Supabase's default privileges have already granted EXECUTE to anon and
-- authenticated; say who may call it out loud. A signed-in student only: the
-- facts card sits behind sign-in.
revoke all on function public.mock_set_question_counts(uuid[]) from public, anon, authenticated;
grant execute on function public.mock_set_question_counts(uuid[]) to authenticated;
