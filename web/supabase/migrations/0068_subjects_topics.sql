-- 0068_subjects_topics.sql  (issue 49-subjects-and-topics)
--
-- Tag every mock test and every question with a subject and a topic, and let
-- a teacher override the marking of one test.
--
--   * `subjects` (the unit list of an exam) and `topics` (inside a subject).
--     `topics.teacher_id is null` is the platform list, every signed-in user
--     reads it. A set `teacher_id` is that teacher's own topic: only they see
--     it and only they may point a question or test at it.
--   * `questions.topic_id` (0011, was a bare uuid) now points at `topics`.
--     `questions.subject_id` is new.
--   * `mock_tests.kind` ('full' | 'subject' | 'topic'), `subject_id`,
--     `topic_id`, and nullable `marks_correct` / `marks_wrong` (null = the
--     exam's default, 0004).
--   * `score_attempt()` is redefined (create or replace) from the exact 0066
--     body, with ONE change: a mock test's own marks override the exam's.
--     The gate `attempt_may_mark()` (0066) and the 0031 score guard are
--     untouched.
--
-- Migration number note: this ticket was drafted as 0045. 0045 is not used;
-- 0068 is the slot this ticket owns. No existing migration is edited.
--
-- ROLLBACK (manual, in this order; nothing here is applied live by Ralph):
--   drop trigger  if exists mock_tests_taxonomy_guard on public.mock_tests;
--   drop trigger  if exists questions_taxonomy_guard  on public.questions;
--   drop function if exists public.taxonomy_guard();
--   alter table public.mock_tests drop column if exists kind, drop column if exists subject_id,
--     drop column if exists topic_id, drop column if exists marks_correct, drop column if exists marks_wrong;
--   alter table public.questions drop constraint if exists questions_topic_fkey,
--     drop constraint if exists questions_subject_fkey, drop column if exists subject_id;
--   drop table public.topics; drop table public.subjects;
--   then re-run the score_attempt() body of 0066 (create or replace).

-- --------------------------------------------------------------------------
-- A. subjects and topics
-- --------------------------------------------------------------------------
create table if not exists public.subjects (
  id        uuid    primary key default gen_random_uuid(),
  exam_id   uuid    not null references public.exams (id) on delete cascade,
  name_en   text    not null,
  name_hi   text,
  position  integer not null default 1,

  constraint subjects_name_check check (length(btrim(name_en)) between 1 and 120),
  constraint subjects_position_check check (position between 1 and 200),
  constraint subjects_exam_name_unique unique (exam_id, name_en)
);

comment on table public.subjects is
  'The subject (unit) list of one exam. RLS: readable by any signed-in user, written only by a migration or the service key. Issue 49-subjects-and-topics.';

create index if not exists subjects_exam_id_idx on public.subjects (exam_id, position);

create table if not exists public.topics (
  id         uuid    primary key default gen_random_uuid(),
  subject_id uuid    not null references public.subjects (id) on delete cascade,
  -- null = the platform list. Set = that teacher's own topic.
  teacher_id uuid    references public.teachers (user_id) on delete cascade,
  name_en    text    not null,
  name_hi    text,
  position   integer not null default 1,

  constraint topics_name_check check (length(btrim(name_en)) between 1 and 120),
  constraint topics_position_check check (position between 1 and 500)
);

comment on table public.topics is
  'A topic inside a subject. teacher_id null = platform list (everyone reads); set = that teacher''s own topic (only they read and use it). Issue 49-subjects-and-topics.';

-- One name once per subject and owner. The platform list has no owner, so the
-- all-zero uuid stands in for null (a plain unique treats nulls as distinct).
create unique index if not exists topics_subject_owner_name_unique
  on public.topics (
    subject_id,
    coalesce(teacher_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(name_en)
  );
create index if not exists topics_subject_id_idx on public.topics (subject_id, position);
create index if not exists topics_teacher_id_idx on public.topics (teacher_id) where teacher_id is not null;

alter table public.subjects enable row level security;
alter table public.topics   enable row level security;

create policy subjects_select_all on public.subjects
  for select to authenticated
  using (true);

create policy topics_select_visible on public.topics
  for select to authenticated
  using (teacher_id is null or teacher_id = auth.uid());

-- A teacher writes only their own topics (never the platform list), and only
-- while approved. `teachers_public` already filters status = 'approved' (0005).
create policy topics_insert_own on public.topics
  for insert to authenticated
  with check (
    teacher_id = auth.uid()
    and exists (select 1 from public.teachers_public tp where tp.user_id = auth.uid())
  );

create policy topics_update_own on public.topics
  for update to authenticated
  using (teacher_id = auth.uid())
  with check (teacher_id = auth.uid());

create policy topics_delete_own on public.topics
  for delete to authenticated
  using (teacher_id = auth.uid());

-- --------------------------------------------------------------------------
-- B. the columns on questions and mock_tests
-- --------------------------------------------------------------------------
alter table public.questions
  add column if not exists subject_id uuid;

-- 0011 left topic_id as a bare uuid, so any value already there points at
-- nothing. Clear strays so the new FK can attach.
update public.questions
set topic_id = null
where topic_id is not null
  and not exists (select 1 from public.topics t where t.id = questions.topic_id);

alter table public.questions
  add constraint questions_topic_fkey
    foreign key (topic_id) references public.topics (id) on delete set null,
  add constraint questions_subject_fkey
    foreign key (subject_id) references public.subjects (id) on delete set null;

create index if not exists questions_topic_id_idx   on public.questions (topic_id)   where topic_id is not null;
create index if not exists questions_subject_id_idx on public.questions (subject_id) where subject_id is not null;

alter table public.mock_tests
  add column if not exists kind          text    not null default 'full',
  add column if not exists subject_id    uuid    references public.subjects (id) on delete set null,
  add column if not exists topic_id      uuid    references public.topics   (id) on delete set null,
  add column if not exists marks_correct numeric(5, 2),
  add column if not exists marks_wrong   numeric(5, 2);

alter table public.mock_tests
  add constraint mock_tests_kind_check check (kind in ('full', 'subject', 'topic')),
  -- A full paper carries no tag, a subject test no topic. (Presence is an app
  -- rule, not a CHECK: deleting a topic sets topic_id null and must not fail.)
  add constraint mock_tests_kind_tags_check check (
    (kind = 'full' and subject_id is null and topic_id is null)
    or (kind = 'subject' and topic_id is null)
    or kind = 'topic'
  ),
  -- The same sign rules score_attempt() enforces, so a bad override never lands.
  add constraint mock_tests_marks_correct_check check (marks_correct is null or marks_correct > 0),
  add constraint mock_tests_marks_wrong_check   check (marks_wrong is null or marks_wrong <= 0);

comment on column public.mock_tests.kind is
  'full | subject | topic. Default full. Issue 49-subjects-and-topics.';
comment on column public.mock_tests.marks_correct is
  'Marks for a right answer in THIS test. null = the exam default (exams.marks_correct). Must be above zero. Issue 49-subjects-and-topics.';
comment on column public.mock_tests.marks_wrong is
  'Marks for a wrong answer in THIS test, zero or negative. null = the exam default (exams.marks_wrong); 0 = no negative marking even when the exam has some. Issue 49-subjects-and-topics.';

create index if not exists mock_tests_kind_subject_idx on public.mock_tests (kind, subject_id);

-- --------------------------------------------------------------------------
-- C. the trigger: a tag must be one the question's / test's teacher may use
-- --------------------------------------------------------------------------
-- A foreign key alone would let teacher A point a question at teacher B's
-- private topic (the FK sees every row, RLS or not). SECURITY DEFINER so the
-- check reads `topics` whatever the caller's policies say.
create or replace function public.taxonomy_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  owner        uuid;
  topic_owner  uuid;
  topic_subject uuid;
begin
  if tg_table_name = 'questions' then
    owner := new.teacher_id;
  else
    select s.teacher_id into owner from public.mock_sets s where s.id = new.set_id;
  end if;

  if new.topic_id is not null then
    select t.teacher_id, t.subject_id
      into topic_owner, topic_subject
    from public.topics t
    where t.id = new.topic_id;

    if not found then
      raise exception 'topic not found' using errcode = 'foreign_key_violation';
    end if;

    if topic_owner is not null and topic_owner is distinct from owner then
      raise exception 'topic belongs to another teacher'
        using errcode = 'insufficient_privilege';
    end if;

    -- The topic fixes the subject: fill it in, or refuse a mismatch.
    if new.subject_id is null then
      new.subject_id := topic_subject;
    elsif new.subject_id <> topic_subject then
      raise exception 'topic is not in that subject'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

comment on function public.taxonomy_guard() is
  'Trigger on questions and mock_tests: topic_id must be a platform topic or one owned by the question''s / test''s teacher, and subject_id must match the topic''s subject (filled in when empty). Issue 49-subjects-and-topics.';

revoke all on function public.taxonomy_guard() from public, anon, authenticated;

create trigger questions_taxonomy_guard
  before insert or update of topic_id, subject_id on public.questions
  for each row execute function public.taxonomy_guard();

create trigger mock_tests_taxonomy_guard
  before insert or update of topic_id, subject_id on public.mock_tests
  for each row execute function public.taxonomy_guard();

-- --------------------------------------------------------------------------
-- D. seed: UGC NET and CUET PG Political Science units
-- --------------------------------------------------------------------------
-- UNVERIFIED syllabus list. No syllabus file is in the repo (research/ and
-- web/papers-import/ hold none), so these unit names are from memory, not from
-- the NTA / UGC document. Units only, Hindi names left null. Check against the
-- official PDF before a teacher relies on them. `on conflict do nothing` keeps
-- a re-run harmless.
insert into public.subjects (id, exam_id, name_en, position)
values
  -- UGC NET Political Science, Paper 2 (10 units)
  ('a6800001-0000-4000-8000-000000000001', 'a4000001-0000-4000-8000-000000000001', 'Political Theory', 1),
  ('a6800001-0000-4000-8000-000000000002', 'a4000001-0000-4000-8000-000000000001', 'Political Thought', 2),
  ('a6800001-0000-4000-8000-000000000003', 'a4000001-0000-4000-8000-000000000001', 'Indian Political Thought', 3),
  ('a6800001-0000-4000-8000-000000000004', 'a4000001-0000-4000-8000-000000000001', 'Comparative Political Analysis', 4),
  ('a6800001-0000-4000-8000-000000000005', 'a4000001-0000-4000-8000-000000000001', 'International Relations', 5),
  ('a6800001-0000-4000-8000-000000000006', 'a4000001-0000-4000-8000-000000000001', 'India''s Foreign Policy', 6),
  ('a6800001-0000-4000-8000-000000000007', 'a4000001-0000-4000-8000-000000000001', 'Political Institutions in India', 7),
  ('a6800001-0000-4000-8000-000000000008', 'a4000001-0000-4000-8000-000000000001', 'Political Processes in India', 8),
  ('a6800001-0000-4000-8000-000000000009', 'a4000001-0000-4000-8000-000000000001', 'Public Administration', 9),
  ('a6800001-0000-4000-8000-000000000010', 'a4000001-0000-4000-8000-000000000001', 'Governance and Public Policy in India', 10),
  -- CUET PG Political Science (HUQP18), short list
  ('a6800002-0000-4000-8000-000000000001', 'a4000001-0000-4000-8000-000000000002', 'Political Theory', 1),
  ('a6800002-0000-4000-8000-000000000002', 'a4000001-0000-4000-8000-000000000002', 'Political Thought', 2),
  ('a6800002-0000-4000-8000-000000000003', 'a4000001-0000-4000-8000-000000000002', 'Comparative Politics', 3),
  ('a6800002-0000-4000-8000-000000000004', 'a4000001-0000-4000-8000-000000000002', 'International Relations', 4),
  ('a6800002-0000-4000-8000-000000000005', 'a4000001-0000-4000-8000-000000000002', 'Indian Government and Politics', 5),
  ('a6800002-0000-4000-8000-000000000006', 'a4000001-0000-4000-8000-000000000002', 'Public Administration', 6)
on conflict (id) do nothing;

-- --------------------------------------------------------------------------
-- E. score_attempt(): the 0066 body, with the test's own marks preferred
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
  test_right  numeric;
  test_wrong  numeric;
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

  -- ISSUE 49: the test's own marks, when the teacher set them, beat the exam's
  -- (a 10-minute topic test can be +1 / 0 inside a +4 / -1 exam). Null means
  -- "use the exam default" and a past paper has no test row, so it never
  -- reaches here with a value. The same safety rules apply to the override:
  -- a right mark of zero or less is one mark, a positive wrong mark is no
  -- penalty. A wrong override of 0 is a real choice (no negative marking).
  select t.marks_correct, t.marks_wrong
    into test_right, test_wrong
  from public.attempts a
  join public.mock_tests t on t.id = a.test_id
  where a.id = score_attempt.attempt_id;

  if test_right is not null then
    marks_right := case when test_right > 0 then test_right else 1 end;
  end if;
  if test_wrong is not null then
    marks_wrong := case when test_wrong < 0 then test_wrong else 0 end;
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
  'Mark and close one sitting on the SERVER: reads questions.correct_idx itself, marks with the test''s own marks_correct / marks_wrong when set, else the exam''s (F-E6), then sets submitted_at and score once. Marks only rows whose question the caller may read (attempt_may_mark); every other row keeps the verdict it already has (NULL for a planted row) and so scores nothing. Returns the stored score unchanged when called again, so a retry cannot re-mark a closed sitting. SECURITY DEFINER, so a student never needs to read the answer key (F-E5) and an auto-submit still works after the deadline. Issues 18-exam-mode, 85-score-attempt-key-oracle, 49-subjects-and-topics.';

grant execute on function public.score_attempt(uuid) to authenticated;
