-- 0066_score_attempt_key_oracle.sql  (issue 85-score-attempt-key-oracle)
--
-- ROLLBACK NOTE (read this first). Nothing here is applied to the live
-- database by this ticket. To undo, in this order:
--   0. drop index if exists public.attempts_one_open_exam_per_test_idx, public.attempts_one_open_exam_per_paper_idx;
--   1. drop policy if exists attempt_answers_insert_saved_own on public.attempt_answers;
--   2. drop policy if exists attempt_answers_update_saved_own on public.attempt_answers;
--   3. re-run the `create or replace function public.score_attempt` block of
--      0018_exam_mode.sql (it restores the unconditional marking run);
--   4. drop function if exists public.attempt_may_mark(uuid, uuid);
--   5. drop function if exists public.saved_sitting_allows(uuid, uuid);  (after 1 and 2)
-- Steps 1, 2 and 5 undo half B; steps 3 and 4 undo half A. The halves are independent.
--
-- THE HOLE (found by the 73 security review, 2026-11-16). `score_attempt()`
-- (0018) is SECURITY DEFINER and marked EVERY attempt_answers row of the
-- sitting from questions.correct_idx. The insert policy on attempt_answers
-- (0013) only asks that the sitting is the caller's own. So a student could:
--   1. insert their own attempt (paper practice, or a saved sitting),
--   2. insert attempt_answers rows for ANY question id with a guessed
--      chosen_idx,
--   3. call score_attempt() and read is_correct back.
-- Four tries reveal the key of a question in a set they never bought, of a
-- draft, or of a test whose exam they have open. That walks round 0030 (the
-- key lock) and 0037 (the open-exam leaks).
--
-- THE FIX, in two halves.
--   A. score_attempt() marks (and so counts) only a row whose question the
--      caller may read, through the one helper `attempt_may_mark()`. Any other
--      row is left as it is (NULL for any row a caller planted) and scores nothing.
--   B. A saved sitting only takes rows for the caller's own saved questions.
--
-- Everything else in score_attempt() is the 0018 body, unchanged: the closed
-- sitting returns its stored score, the marking scheme comes from the exam,
-- the close is write-once, and 0031 still owns attempts.score.

-- --------------------------------------------------------------------------
-- 0. PRECONDITION: 0052_saved_session.sql is applied (ticket 86)
-- --------------------------------------------------------------------------
-- Half B reads `attempts.source`, which 0052 adds. The numbering has gaps
-- (0033, 0042 to 0048, 0051, 0053, 0054 were never written), so a file number
-- is no proof that 0052 ever ran on a given database.
--
-- Without the column this file still APPLIES CLEANLY: plpgsql does not resolve
-- a column name until the function runs, so the break would surface later as
-- a failed answer insert on a saved sitting, which reads like a policy bug.
-- The check is here instead, before anything is replaced, so the migration
-- stops at once and names the file to apply first.
do $pre$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'attempts'
      and column_name = 'source'
  ) then
    raise exception
      'migration 0066 needs public.attempts.source; apply 0052_saved_session.sql first';
  end if;
end
$pre$;

-- --------------------------------------------------------------------------
-- A1. attempt_may_mark(): may the caller learn the verdict of this row?
-- --------------------------------------------------------------------------
-- The same read rules question_keys() (0030) and practice_verdict() (0036)
-- state, spelled out here because a definer function is not subject to the
-- questions policies:
--   * the caller's own question (a teacher trying out their own test), or
--   * a LIVE question of an approved teacher (teachers_public), and
--   * a mock question needs the test (has_test_access, 0016), and
--   * no unsubmitted exam of that test or paper is open for the caller
--     (has_open_exam_for_question, 0037).
--
-- ONE EXEMPTION, and it is narrow. An EXAM sitting marks the questions of its
-- OWN parent (its test, or its paper) without the access and open-exam
-- clauses: the open exam is that very sitting, so the open-exam rule would
-- refuse every honest exam, and a student whose set expired between start and
-- submit still gets the paper they sat marked. A PRACTICE sitting of the same
-- test gets no such pass, so starting a practice sitting and then an exam
-- cannot be used to read the keys of the exam.
--
-- Anything unreadable or unknown answers false, which fails closed.
create or replace function public.attempt_may_mark(for_attempt uuid, for_question uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  caller    uuid := auth.uid();
  a_user    uuid;
  a_mode    text;
  a_test    uuid;
  a_paper   uuid;
  q_teacher uuid;
  q_status  text;
  q_test    uuid;
  q_paper   uuid;
begin
  if caller is null then
    return false;
  end if;

  select a.user_id, a.mode, a.test_id, a.paper_id
    into a_user, a_mode, a_test, a_paper
  from public.attempts a
  where a.id = for_attempt;

  if not found or a_user is distinct from caller then
    return false;
  end if;

  select q.teacher_id, q.status, q.test_id, q.paper_id
    into q_teacher, q_status, q_test, q_paper
  from public.questions q
  where q.id = for_question;

  if not found then
    return false;
  end if;

  if q_teacher = caller then
    return true;
  end if;

  if q_status is distinct from 'live'
     or not exists (select 1 from public.teachers_public tp where tp.user_id = q_teacher) then
    return false;
  end if;

  -- The exemption holds only while this sitting is the ONLY open exam of its
  -- test or paper for the caller. A second open exam (a different topic id
  -- slipped past 0017's index, which has topic_id in its key) would otherwise
  -- be a pass to read the key of the first one. With another exam open, the
  -- row falls through to the ordinary rules below, which refuse it.
  if a_mode = 'exam'
     and (
       (a_test is not null and q_test = a_test)
       or (a_paper is not null and q_paper = a_paper)
     )
     and not exists (
       select 1
       from public.attempts o
       where o.user_id = caller
         and o.mode = 'exam'
         and o.submitted_at is null
         and o.id <> for_attempt
         and (
           (a_test is not null and o.test_id = a_test)
           or (a_paper is not null and o.paper_id = a_paper)
         )
     ) then
    return true;
  end if;

  if q_test is not null and not public.has_test_access(q_test) then
    return false;
  end if;

  return not public.has_open_exam_for_question(for_question);
end;
$$;

comment on function public.attempt_may_mark(uuid, uuid) is
  'May the caller learn the verdict of this answer row? True for the caller''s own question, or a live question of an approved teacher that the caller may read (has_test_access) with no open exam of its test or paper. An exam sitting always marks the questions of its own test or paper. Returns a boolean, never the key. Used by score_attempt(). Issue 85-score-attempt-key-oracle.';

revoke all on function public.attempt_may_mark(uuid, uuid) from public, anon, authenticated;

-- --------------------------------------------------------------------------
-- A2. score_attempt(): the 0018 body, with the marking run gated
-- --------------------------------------------------------------------------
create or replace function public.score_attempt(attempt_id uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = public, auth, pg_temp
as $$
declare
  caller      uuid := auth.uid();
  owner       uuid;
  submitted   timestamptz;
  stored      integer;
  exam        uuid;
  -- The FALLBACK marking: one mark a question, no negative marking. PGT and
  -- TGT have no published scheme (PRD section 6), and scoring an unknown
  -- scheme at zero would hand a student 0 out of 0 for a paper they got right.
  marks_right numeric := 1;
  marks_wrong numeric := 0;
  found_right numeric;
  found_wrong numeric;
  total       numeric;
  final       integer;
begin
  if caller is null then
    raise exception 'not signed in'
      using errcode = 'insufficient_privilege';
  end if;

  select a.user_id, a.submitted_at, a.score
    into owner, submitted, stored
  from public.attempts a
  where a.id = score_attempt.attempt_id;

  if owner is null then
    raise exception 'attempt not found'
      using errcode = 'no_data_found';
  end if;

  if owner <> caller then
    raise exception 'attempt belongs to another student'
      using errcode = 'insufficient_privilege';
  end if;

  -- Already closed: hand back the number the student has seen, and touch
  -- nothing. This is the whole of "safe to call twice".
  if submitted is not null then
    return stored;
  end if;

  -- The exam behind this sitting: through the mock set for a mock test, or
  -- straight off the paper for a past paper. Exactly one of the two is set
  -- (`attempts_one_parent_check`), so at most one branch returns a row.
  select coalesce(
    (
      select s.exam_id
      from public.attempts a
      join public.mock_tests t on t.id = a.test_id
      join public.mock_sets  s on s.id = t.set_id
      where a.id = score_attempt.attempt_id
    ),
    (
      select p.exam_id
      from public.attempts a
      join public.papers p on p.id = a.paper_id
      where a.id = score_attempt.attempt_id
    )
  ) into exam;

  -- The same three refusals as `markingOf()` in `src/lib/practice/types.ts`,
  -- so a score never depends on which side worked it out:
  --   marks_correct of zero or less  -> one mark  (a zero scheme scores nothing)
  --   marks_wrong above zero         -> no penalty (never PAY for a wrong answer)
  --   anything missing               -> the fallback
  if exam is not null then
    select e.marks_correct, e.marks_wrong
      into found_right, found_wrong
    from public.exams e
    where e.id = exam;

    if found_right is not null and found_right > 0 then
      marks_right := found_right;
    end if;
    if found_wrong is not null and found_wrong < 0 then
      marks_wrong := found_wrong;
    end if;
  end if;

  -- The marking run. `correct_idx` is read HERE and nowhere else, so the
  -- verdict owes nothing to the phone. An answer with no chosen option is left
  -- alone: "marked for later, not answered" is not a wrong answer.
  --
  -- ISSUE 85: a row whose question the caller may not read (a set they did
  -- not buy, a draft, a test with their exam open) is NOT marked here: it
  -- keeps the verdict it already has. That is NULL for every row a caller
  -- could plant, because the 0036 trigger writes a practice verdict only for
  -- a readable question and refuses any verdict on an exam row, so an
  -- unreadable row scores nothing. A non-NULL verdict was written by that
  -- trigger while the question was readable, so keeping it reveals nothing
  -- new, and a practice sitting whose access lapsed before submit keeps its
  -- score. Without the gate an inserted row for any question id turned this
  -- function into an answer-key oracle.
  update public.attempt_answers aa
  set is_correct = case
        when public.attempt_may_mark(aa.attempt_id, aa.question_id)
          then (q.correct_idx = aa.chosen_idx)
        else aa.is_correct
      end
  from public.questions q
  where q.id = aa.question_id
    and aa.attempt_id = score_attempt.attempt_id
    and aa.chosen_idx is not null;

  select coalesce(
    sum(
      case
        when aa.is_correct is true  then marks_right
        when aa.is_correct is false then marks_wrong
        else 0
      end
    ),
    0
  ) into total
  from public.attempt_answers aa
  where aa.attempt_id = score_attempt.attempt_id;

  -- `attempts.score` is an integer column, so a third-of-a-mark scheme is
  -- rounded to a whole mark, exactly as `scoreAnswers()` does in TypeScript.
  final := round(total)::integer;

  -- `submitted_at is null` makes the close WRITE-ONCE even under two requests
  -- that arrive together.
  update public.attempts
  set submitted_at = now(),
      score        = final
  where id = score_attempt.attempt_id
    and submitted_at is null;

  if not found then
    -- The other request got there first. Its score is the one the student has
    -- seen, so that is the one to return.
    select a.score into final
    from public.attempts a
    where a.id = score_attempt.attempt_id;
  end if;

  return final;
end;
$$;

comment on function public.score_attempt(uuid) is
  'Mark and close one sitting on the SERVER: reads questions.correct_idx itself, marks with the exam''s marks_correct / marks_wrong (F-E6), then sets submitted_at and score once. Marks only rows whose question the caller may read (attempt_may_mark); every other row keeps the verdict it already has (NULL for a planted row) and so scores nothing. Returns the stored score unchanged when called again, so a retry cannot re-mark a closed sitting. SECURITY DEFINER, so a student never needs to read the answer key (F-E5) and an auto-submit still works after the deadline. Issues 18-exam-mode, 85-score-attempt-key-oracle.';

grant execute on function public.score_attempt(uuid) to authenticated;

-- --------------------------------------------------------------------------
-- B. A saved sitting takes only the student's own saved questions
-- --------------------------------------------------------------------------
-- A saved sitting (0052, attempts.source = 'saved') has no parent paper or
-- test, so no policy ties its rows to anything the student may read. Its rows
-- are written by start_saved_session(), from the caller's own saved_questions.
-- This pair of RESTRICTIVE policies, ANDed with the 0013 and 0018 ones, keeps
-- it that way: a row of a saved sitting must be for
--   * a question in the caller's own saved_questions, or
--   * a question the sitting ALREADY holds a row for.
-- The second clause is what keeps the player working if the student unsaves a
-- question in the middle of a sitting: its upsert re-sends the row the sitting
-- was started with. It cannot be abused, because every row the sitting holds
-- passed this same check when it was written.
--
-- The check lives in a SECURITY DEFINER function, not in the policy text: the
-- second clause reads attempt_answers itself, and a policy on a table that
-- selects from the same table is "infinite recursion detected in policy".
-- The function answers a boolean about ids the caller already holds, so there
-- is no row to leak. A sitting of any other source is not narrowed at all.
--
-- The UPDATE policy matters as much as the insert one: without it a student
-- could `update attempt_answers set question_id = <foreign>` on a seeded row
-- and walk round the insert check.
create or replace function public.saved_sitting_allows(for_attempt uuid, for_question uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  caller uuid := auth.uid();
  a_user uuid;
  a_source text;
begin
  if caller is null then
    return false;
  end if;

  select a.user_id, a.source into a_user, a_source
  from public.attempts a
  where a.id = for_attempt;

  if not found or a_user is distinct from caller then
    return false;
  end if;

  if a_source is distinct from 'saved' then
    return true;
  end if;

  return exists (
           select 1 from public.saved_questions sq
           where sq.user_id = caller and sq.question_id = for_question
         )
      or exists (
           select 1 from public.attempt_answers aa
           where aa.attempt_id = for_attempt and aa.question_id = for_question
         );
end;
$$;

comment on function public.saved_sitting_allows(uuid, uuid) is
  'May this answer row exist in this sitting? True for any sitting that is not a saved one. For a saved sitting (0052): only a question in the caller''s own saved_questions, or one the sitting already holds a row for. SECURITY DEFINER so the policy that calls it does not recurse into attempt_answers. Issue 85-score-attempt-key-oracle.';

revoke all on function public.saved_sitting_allows(uuid, uuid) from public, anon;
grant execute on function public.saved_sitting_allows(uuid, uuid) to authenticated;

create policy attempt_answers_insert_saved_own on public.attempt_answers
  as restrictive
  for insert to authenticated
  with check (public.saved_sitting_allows(attempt_answers.attempt_id, attempt_answers.question_id));

create policy attempt_answers_update_saved_own on public.attempt_answers
  as restrictive
  for update to authenticated
  using (public.saved_sitting_allows(attempt_answers.attempt_id, attempt_answers.question_id))
  with check (public.saved_sitting_allows(attempt_answers.attempt_id, attempt_answers.question_id));

comment on policy attempt_answers_insert_saved_own on public.attempt_answers is
  'A saved sitting takes rows only for the caller''s own saved questions (or ones it already holds). RESTRICTIVE, so it narrows attempt_answers_insert_own. Issue 85-score-attempt-key-oracle.';

comment on policy attempt_answers_update_saved_own on public.attempt_answers is
  'The same rule on a CHANGE, so a seeded row cannot be repointed at a foreign question. Issue 85-score-attempt-key-oracle.';

-- --------------------------------------------------------------------------
-- C. One open EXAM per test, and per past paper, whatever the topic
-- --------------------------------------------------------------------------
-- 0017's attempts_one_open_per_test_idx has topic_id in its key, and topic_id
-- is a free uuid (no foreign key). So a student with an open exam E1 of a test
-- could open E2 of the same test with any other topic id. 0030 already says a
-- topic-only exam locks the key of the WHOLE test ("THE TOPIC IS IGNORED"),
-- and has_open_exam() counts both, so two open exams are one lock held twice.
-- 0017's index never covered past papers at all (it says `test_id is not
-- null`). These two indexes put the topic out of the key and add the paper.
-- Practice keeps 0017's per-topic rule untouched.
--
-- The app reads the newest open sitting before it inserts one (see 0017), so
-- an honest client never reaches the second insert.
--
-- IF THIS BLOCK RAISES: the database already holds two open exam sittings of
-- one test or paper for one student. Create-index would fail on them anyway,
-- and closing one would score it, so this migration does neither. Look at the
-- rows named in the message, decide with the student which sitting stands, and
-- submit or delete the other (an unsubmitted exam sitting is undeletable by
-- its student, 0037, so do it as the owner), then run this migration again.
do $$
declare
  dup record;
begin
  select user_id, test_id, paper_id, count(*) as n
    into dup
  from public.attempts
  where mode = 'exam' and submitted_at is null
  group by user_id, test_id, paper_id
  having count(*) > 1
  limit 1;

  if found then
    raise exception
      '0066: user % holds % open exam sittings of test % / paper %. Submit or delete the extra ones first (see the note above section C), then re-run.',
      dup.user_id, dup.n, dup.test_id, dup.paper_id;
  end if;
end
$$;

create unique index if not exists attempts_one_open_exam_per_test_idx
  on public.attempts (user_id, test_id)
  where mode = 'exam' and submitted_at is null and test_id is not null;

create unique index if not exists attempts_one_open_exam_per_paper_idx
  on public.attempts (user_id, paper_id)
  where mode = 'exam' and submitted_at is null and paper_id is not null;
