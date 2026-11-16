-- 0052_saved_session.sql  (issue 73-practise-saved-session)
--
-- ROLLBACK NOTE (read this first). Nothing here is applied to the live
-- database by this ticket. To undo, in this order:
--   1. delete from public.attempts where source = 'saved';
--      (attempt_answers go with them, on delete cascade)
--   2. drop function if exists public.start_saved_session(text);
--   3. alter table public.attempts drop constraint if exists attempts_parent_check;
--   4. alter table public.attempts add constraint attempts_one_parent_check
--        check ((paper_id is not null) <> (test_id is not null));
--   5. alter table public.attempts drop column if exists source;
-- Step 1 must come first: step 4 would fail on a saved sitting, which has no
-- parent.
--
-- WHAT THIS IS. "Practise these" on the Saved tab: ONE practice sitting made of
-- the student's own saved questions of one tag (Wrong or Marked), played in the
-- existing question player, scored by the existing `score_attempt()`.
--
-- WHY THE TABLE HAD TO CHANGE. 0013 says an attempt hangs on exactly one parent,
-- a paper or a mock test. Saved questions come from many papers and tests, so
-- no one parent fits. `source` says which kind of sitting a row is, and the
-- parent rule is now per source:
--   * 'set'   -- the old rule, untouched: exactly one of paper_id / test_id.
--   * 'saved' -- no parent at all, and always a plain practice sitting: no
--                topic, no deadline. A timer on a mixed bag of questions would
--                be a clock nobody promised (F-E4).
--
-- WHERE THE QUESTIONS LIVE. In `attempt_answers`, one row per question, written
-- when the sitting starts with `chosen_idx` and `is_correct` null ("not
-- answered", the same state 0013 uses for "marked for later"). So the list of
-- questions in a saved sitting is the rows it owns: no second table, and
-- `score_attempt()` (0018) already scores over those rows, with the default
-- one mark right and none off because there is no exam to read marks from.
--
-- WHO MAY SEE WHAT (0030, 0037). `start_saved_session()` is SECURITY INVOKER on
-- purpose. Every read inside it runs as the student, so the policies decide
-- which saved questions are readable (live, approved teacher, a paper not
-- archived, a locked mock refused by 0016). On top of that it states the two
-- rules the policies cannot see: the student must hold the test
-- (`has_test_access`, the one place that rule lives) and must not have an open
-- EXAM sitting of that test (`has_open_exam`, the answer-key lock). A question
-- that fails either is left out, so the sitting never carries a question whose
-- key or explanation the student may not read. The key itself is still handed
-- out only by `question_keys()` and the explanation by
-- `question_explanations()`, both of which refuse by themselves.
--
-- WRITES. A page view writes nothing: the sitting starts on a Start tap.
-- Starting is idempotent enough for a double tap only through the button being
-- disabled while the call is in flight; two taps are two sittings. `score`
-- and `submitted_at` stay server-owned (0031).

-- --------------------------------------------------------------------------
-- 1. attempts.source and the parent rule per source
-- --------------------------------------------------------------------------
alter table public.attempts
  add column if not exists source text not null default 'set';

alter table public.attempts
  drop constraint if exists attempts_source_check;
alter table public.attempts
  add constraint attempts_source_check check (source in ('set', 'saved'));

alter table public.attempts
  drop constraint if exists attempts_one_parent_check;
alter table public.attempts
  drop constraint if exists attempts_parent_check;
alter table public.attempts
  add constraint attempts_parent_check check (
    (
      source = 'set'
      and ((paper_id is not null) <> (test_id is not null))
    )
    or (
      source = 'saved'
      and paper_id is null
      and test_id is null
      and topic_id is null
      and mode = 'practice'
      and deadline_at is null
    )
  );

comment on column public.attempts.source is
  'set (a sitting of one past paper or one mock test: exactly one parent) or saved (a practice sitting of the student''s own saved questions: no parent, the questions are its attempt_answers rows). Issue 73-practise-saved-session.';

-- --------------------------------------------------------------------------
-- 2. start_saved_session(tag)
-- --------------------------------------------------------------------------
-- Returns the new attempt id, or NULL when there is nothing to practise (no
-- row is left behind). Raises for a tag that is not one of the two and for a
-- caller who is not signed in.
--
-- Fifty questions at most, the newest saved first: a sitting is bounded like
-- every list in this app, and a student with 400 wrong answers practises the
-- latest 50 and comes back for the rest.
create or replace function public.start_saved_session(for_tag text)
returns uuid
language plpgsql
volatile
security invoker
set search_path = public, auth, pg_temp
as $$
declare
  caller   uuid := auth.uid();
  sitting  uuid;
  inserted integer;
begin
  if caller is null then
    raise exception 'not signed in'
      using errcode = 'insufficient_privilege';
  end if;

  if for_tag is null or for_tag not in ('wrong', 'marked') then
    raise exception 'unknown saved tag'
      using errcode = 'invalid_parameter_value';
  end if;

  insert into public.attempts (user_id, source, mode)
  values (caller, 'saved', 'practice')
  returning id into sitting;

  insert into public.attempt_answers (attempt_id, question_id)
  select sitting, picked.question_id
  from (
    select sq.question_id
    from public.saved_questions sq
    join public.questions q on q.id = sq.question_id
    where sq.user_id = caller
      and sq.tag = for_tag
      and q.status = 'live'
      and (
        q.test_id is null
        or (
          public.has_test_access(q.test_id)
          and not public.has_open_exam(q.test_id)
        )
      )
    order by sq.created_at desc, sq.question_id
    limit 50
  ) picked;

  get diagnostics inserted = row_count;

  if inserted = 0 then
    delete from public.attempts where id = sitting;
    return null;
  end if;

  return sitting;
end;
$$;

comment on function public.start_saved_session(text) is
  'Start one practice sitting of the caller''s own saved questions of one tag (wrong or marked), at most 50, newest saved first. SECURITY INVOKER: the questions policies decide what is readable, and the function adds the set-access and open-exam rules. Returns the attempt id, or NULL (and writes nothing) when no saved question can be practised. Issue 73-practise-saved-session.';

revoke all on function public.start_saved_session(text) from public, anon;
grant execute on function public.start_saved_session(text) to authenticated;
