-- 0072_news_v2.sql
-- Issue 48a-news-schema-and-link-preview (slice 1 of 3 of ticket 48).
--
-- (design.md section 4 calls this file 0044_news_v2. Numbers 0041 to 0071 were
-- taken by other tickets before this one was built, so it ships as 0072.
-- Nothing else about the design moved.)
--
-- ROLLBACK (run by hand, in this order; the trigger goes first, because it
-- reads the column that the last statement drops):
--   drop trigger if exists teacher_posts_pin_cap on public.teacher_posts;
--   drop function if exists public.teacher_posts_pin_cap();
--   drop index if exists public.teacher_posts_pinned_idx;
--   alter table public.teacher_posts
--     drop constraint if exists teacher_posts_body_check,
--     drop constraint if exists teacher_posts_link_title_check,
--     drop constraint if exists teacher_posts_link_image_check,
--     drop constraint if exists teacher_posts_link_site_check;
--   alter table public.teacher_posts
--     drop column if exists body,
--     drop column if exists exam_id,
--     drop column if exists pinned_at,
--     drop column if exists link_title,
--     drop column if exists link_image,
--     drop column if exists link_site,
--     drop column if exists edited_at;
--
-- WHAT THIS ADDS (design.md section 4, row `0044_news_v2`)
--   body        the notice itself, up to 2000 characters. OPTIONAL.
--   exam_id     optional tag: which exam this notice is about
--   pinned_at   when the teacher pinned it. NULL = not pinned. Max 3 per teacher
--   link_title  cached og:title of the pasted link
--   link_image  cached og:image, https only
--   link_site   cached og:site_name ("NTA")
--   edited_at   when the teacher last changed it (D1 option A, design.md s5)
--
-- DECISION D2 (blocker H6, Boss 2026-11-06): option A, written text plus a
-- link preview. A VOICE NOTE IS UPCOMING, so there is no audio column here
-- and 0025_revision_audio.sql is untouched.
--
-- THE HEADING STAYS REQUIRED. v2 adds a body, it does not replace the
-- headline: the Notifications tile and the Home feed both paint one line per
-- post, and a post with 2000 characters and no headline has nothing to show
-- there. `teacher_posts_heading_check` from 0009 is left exactly as it is.
--
-- 0009 STAYS UNTOUCHED. It is shipped history. Its `link` column, its
-- http-or-https CHECK, its priority check and all six of its policies still
-- apply, so nothing here needs to repeat them:
--
--   * WHO MAY WRITE: nobody new. `teacher_posts_update_own` has a USING and a
--     WITH CHECK on `auth.uid() = teacher_id`, so another teacher's attempt to
--     write a body, a pin, or a preview this server never fetched changes 0
--     rows. That is why this file adds no policy at all.
--   * WHO MAY READ: unchanged. Any signed-in user reads an approved teacher's
--     posts, and a teacher always reads their own.
--
-- THE PREVIEW FIELDS ARE A CACHE, NOT INPUT. `src/lib/news/link-preview.ts`
-- fetches the pasted link ONCE on our server at save time (design.md s7 row
-- B1: one call per save, never per view) and these three columns hold what it
-- found. The CHECKs below are the last gate: the fetcher already refuses an
-- `og:image` that is not https, and Postgres refuses it again, because
-- `link_image` becomes an `<img src>` on a student's page and a
-- `javascript:` or `data:` value there is a script waiting for a tap.

alter table public.teacher_posts
  add column if not exists body       text,
  add column if not exists exam_id    uuid references public.exams (id) on delete set null,
  add column if not exists pinned_at  timestamptz,
  add column if not exists link_title text,
  add column if not exists link_image text,
  add column if not exists link_site  text,
  add column if not exists edited_at  timestamptz;

alter table public.teacher_posts
  -- A paragraph, not an essay. NULL is how a post says "heading only"; a
  -- string of spaces is not a second way of saying it, because then the page
  -- would paint an empty card. Mirrors MAX_BODY_LENGTH in src/lib/news/types.ts.
  --
  -- "Not blank" is asked as a regex, not with `btrim(x)`: plain `btrim`
  -- trims SPACES ONLY, so a body of newlines would slip past it. (0009 has
  -- the plain form on `heading`; that is shipped history and this file does
  -- not edit it.)
  add constraint teacher_posts_body_check
    check (
      body is null
      or (body !~ '^[[:space:]]*$' and length(body) <= 2000)
    ),

  -- Foreign text from somebody else's page, so it is capped here as well as
  -- in the fetcher. Mirrors MAX_LINK_TITLE_LENGTH.
  add constraint teacher_posts_link_title_check
    check (
      link_title is null
      or (link_title !~ '^[[:space:]]*$' and length(link_title) <= 200)
    ),

  -- https ONLY, and no whitespace. This one is security, not tidiness: see
  -- the note above about `<img src>`. Mirrors MAX_LINK_IMAGE_LENGTH.
  add constraint teacher_posts_link_image_check
    check (
      link_image is null
      or (link_image ~ '^https://[^[:space:]]+$' and length(link_image) <= 500)
    ),

  -- Mirrors MAX_LINK_SITE_LENGTH.
  add constraint teacher_posts_link_site_check
    check (
      link_site is null
      or (link_site !~ '^[[:space:]]*$' and length(link_site) <= 100)
    );

-- The student read is "this teacher's pinned posts first". A partial index, so
-- it stays the size of the pins and not the size of the board.
create index if not exists teacher_posts_pinned_idx
  on public.teacher_posts (teacher_id, pinned_at desc)
  where pinned_at is not null;

-- ---------------------------------------------------------------------------
-- AT MOST 3 PINNED POSTS PER TEACHER (design.md section 4).
--
-- A pin means "read this first". A board where everything is pinned says
-- nothing, so the cap is part of the product, which is why it lives in
-- Postgres and not only in the composer: the composer is one caller, and the
-- route, a repaired script and a future batch import are others.
--
-- It cannot be a CHECK (a CHECK sees one row) and it cannot be a unique index
-- (the three pins are not numbered), so it is a BEFORE trigger.
--
-- SECURITY DEFINER on purpose. The count has to be the truth about the
-- teacher's board, not the caller's view of it. Today the owner can read every
-- row of their own (`teacher_posts_select_own`, 0009) so the two agree, but a
-- cap that silently depends on a SELECT policy staying generous is a cap that
-- breaks the day somebody tightens the policy. `set search_path` is pinned for
-- the same reason every definer function in this repo pins it.
--
-- No REVOKE block, unlike the money functions in 0027 and 0040: Postgres
-- refuses to run a trigger function from a plain call ("trigger functions can
-- only be called as triggers"), so an EXECUTE grant on it buys an attacker
-- nothing.
--
-- RACE. Two concurrent 3rd pins in READ COMMITTED can both see 2 and both
-- commit, which would leave 4. Accepted: the writer is one teacher tapping
-- their own phone, the damage is one extra pin on their own board, and the fix
-- (SELECT ... FOR UPDATE over the board, or an advisory lock) would serialise
-- every post a teacher writes. 0055_order_race_lock.sql is where that cost IS
-- worth paying, because the row there is money.
-- ---------------------------------------------------------------------------
create or replace function public.teacher_posts_pin_cap()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  already integer;
begin
  -- Not a pin: nothing to count.
  if new.pinned_at is null then
    return new;
  end if;

  -- Already pinned and staying with the same teacher: this write is an edit
  -- (a new heading, a fixed body, a re-pin), so it adds no pin and must not be
  -- refused when the board is full.
  if tg_op = 'UPDATE' and old.pinned_at is not null and old.teacher_id = new.teacher_id then
    return new;
  end if;

  select count(*)
    into already
  from public.teacher_posts p
  where p.teacher_id = new.teacher_id
    and p.pinned_at is not null
    and p.id <> new.id;         -- the row itself, on an UPDATE

  if already >= 3 then
    raise exception 'a teacher may keep at most 3 pinned posts'
      using errcode = '23514';  -- check_violation: the app reads it as "refused"
  end if;

  return new;
end;
$$;

comment on function public.teacher_posts_pin_cap() is
  'Refuses a 4th pinned post for one teacher, on insert and on update. SECURITY DEFINER so the count is the whole board, not the caller''s view of it. Issue 48a-news-schema-and-link-preview.';

drop trigger if exists teacher_posts_pin_cap on public.teacher_posts;

create trigger teacher_posts_pin_cap
  before insert or update on public.teacher_posts
  for each row
  execute function public.teacher_posts_pin_cap();

comment on table public.teacher_posts is
  'Teacher news posts: heading, optional body, optional link with a cached preview, optional exam tag, up to 3 pinned per teacher. Pinned first, then highest priority, then newest. RLS: own rows for writes, approved teachers readable by any signed-in user. Issues 09-teacher-notifications, 48a-news-schema-and-link-preview.';
comment on column public.teacher_posts.body is
  'The notice itself, up to 2000 characters. Optional: the heading is the required part. Decision D2 option A (Boss 2026-11-06): written text, no voice note in v1.';
comment on column public.teacher_posts.exam_id is
  'Optional: which exam this notice is about, so a student can filter. ON DELETE SET NULL, because losing the exam row must not lose the notice.';
comment on column public.teacher_posts.pinned_at is
  'When the teacher pinned this post. NULL = not pinned. At most 3 per teacher, enforced by teacher_posts_pin_cap().';
comment on column public.teacher_posts.link_title is
  'Cached og:title (or <title>) of `link`, fetched once at save time by src/lib/news/link-preview.ts. Never fetched on a student view (design.md s7 B1).';
comment on column public.teacher_posts.link_image is
  'Cached og:image of `link`. https only, checked here as well as in the fetcher, because it is rendered as an <img src>.';
comment on column public.teacher_posts.link_site is
  'Cached og:site_name of `link` ("NTA"), so the card can say where the notice came from.';
comment on column public.teacher_posts.edited_at is
  'When the teacher last changed the post. NULL = never edited. design.md section 5, decision D1 option A: an edit is allowed and is shown as edited.';
