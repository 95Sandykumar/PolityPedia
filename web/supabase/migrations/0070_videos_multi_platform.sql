-- 0070_videos_multi_platform.sql
-- Issue 47a-videos-schema-and-url-parser (slice 1 of 3 of ticket 47).
--
-- (design.md section 4 calls this file 0043_videos_multi_platform. That number
-- was taken by another ticket before this one was built, so it ships as 0070.
-- Nothing else about the design moved.)
--
-- ROLLBACK (run by hand, in this order; revert the readers first, because a
-- reader that selects `platform` breaks the moment the column goes):
--   drop policy if exists teacher_videos_select_visible on public.teacher_videos;
--   create policy teacher_videos_select_visible on public.teacher_videos
--     for select to authenticated
--     using (exists (select 1 from public.teachers_public tp
--                    where tp.user_id = teacher_videos.teacher_id
--                      and tp.videos_visible));
--   drop index if exists public.teacher_videos_unique_per_teacher_platform;
--   drop index if exists public.teacher_videos_teacher_visible_idx;
--   delete from public.teacher_videos where platform = 'instagram';  -- no id to keep
--   alter table public.teacher_videos
--     drop constraint if exists teacher_videos_platform_check,
--     drop constraint if exists teacher_videos_kind_check,
--     drop constraint if exists teacher_videos_url_https_check,
--     drop constraint if exists teacher_videos_platform_identity_check,
--     drop constraint if exists teacher_videos_instagram_url_check;
--   alter table public.teacher_videos alter column youtube_id set not null;
--   alter table public.teacher_videos
--     drop column if exists platform,
--     drop column if exists kind,
--     drop column if exists url,
--     drop column if exists exam_id,
--     drop column if exists is_visible;
--
-- WHAT THIS ADDS (design.md section 4)
--   platform    'youtube' or 'instagram'
--   kind        'video', 'short' or 'reel'
--   url         the canonical link, which is the ONLY id an Instagram reel has
--   exam_id     optional tag: which exam this video is for
--   is_visible  per-video Show / No show, next to the teacher-wide switch
-- and `youtube_id` becomes NULLABLE, because a reel does not have one.
--
-- 0008 STAYS UNTOUCHED. It is shipped history. Its 11-character
-- `teacher_videos_youtube_id_check` still applies whenever `youtube_id` is not
-- null (a CHECK passes on NULL), so a crafted id is still refused.
--
-- WHO MAY WRITE. Nobody new: the four owner policies from 0008 are unchanged.
--
-- WHO MAY READ. One policy changes. A student now needs BOTH switches on: the
-- teacher-wide `teachers.videos_visible` (PRD F-C2) and this row's own
-- `is_visible`. Both are evaluated in Postgres, so a page bug cannot leak a
-- video the teacher hid. The owner keeps reading every row of their own,
-- hidden ones included, because otherwise they could not switch one back on.
--
-- THE APP SIDE. `src/lib/videos/video-url.ts` is the one parser that produces
-- these values, and it produces nothing these CHECKs refuse. The database is
-- the last gate, so a hand-made request gets a 4xx instead of a stored row
-- that later lands in an <a href>.

alter table public.teacher_videos
  add column if not exists platform   text,
  add column if not exists kind       text,
  add column if not exists url        text,
  add column if not exists exam_id    uuid references public.exams (id) on delete set null,
  add column if not exists is_visible boolean not null default true;

-- BACKFILL. Every row written before today came from the YouTube-only form
-- (0008), so it is a plain YouTube video. The columns are added NULL and
-- filled here, instead of relying on a column default, so the backfill is a
-- real statement a test can prove (test/videos-multi-platform.test.ts).
update public.teacher_videos
set platform = coalesce(platform, 'youtube'),
    kind     = coalesce(kind, 'video')
where platform is null
   or kind is null;

-- Now they can be NOT NULL, and the defaults carry the same answer for any
-- insert that does not name them.
alter table public.teacher_videos
  alter column platform set default 'youtube',
  alter column platform set not null,
  alter column kind     set default 'video',
  alter column kind     set not null;

-- An Instagram reel has no 11-character id. This is the one line that makes
-- the table multi-platform; `teacher_videos_platform_identity_check` below is
-- what stops it from becoming a hole.
alter table public.teacher_videos
  alter column youtube_id drop not null;

alter table public.teacher_videos
  add constraint teacher_videos_platform_check
    check (platform in ('youtube', 'instagram')),

  add constraint teacher_videos_kind_check
    check (kind in ('video', 'short', 'reel')),

  -- Any stored link is rendered as a plain <a href>, so https-only is what
  -- keeps a `javascript:` URL out of a tile. The length cap matches the
  -- MAX_INPUT of the parser.
  add constraint teacher_videos_url_https_check
    check (url is null or (url ~ '^https://' and length(url) <= 500)),

  -- EVERY ROW MUST BE IDENTIFIABLE. A youtube row carries the id, an
  -- instagram row carries the url. Without this, dropping NOT NULL above
  -- would allow a row that points at no video at all.
  add constraint teacher_videos_platform_identity_check
    check (
      (platform = 'youtube'   and youtube_id is not null)
      or
      (platform = 'instagram' and url is not null)
    ),

  -- The instagram url shape from design.md, anchored at both ends (the design
  -- line left the tail open; anchoring it stops a `/../` or a second path
  -- segment riding along). Same pattern as INSTAGRAM_URL_DB_PATTERN in
  -- src/lib/videos/video-url.ts.
  add constraint teacher_videos_instagram_url_check
    check (
      platform <> 'instagram'
      or url ~ '^https://(www\.)?instagram\.com/(reel|p)/[\w-]+/?$'
    );

-- ONE VIDEO ONCE PER TEACHER, on either platform. `coalesce(youtube_id, url)`
-- is the key design.md names: the id for YouTube, the link for Instagram. It
-- is an expression, so it is a unique INDEX and not a table constraint.
--
-- It also means the same YouTube video pasted twice, once as a watch link and
-- once as a Shorts link, is refused: it is one video. The 0008 constraint
-- `teacher_videos_unique_per_teacher (teacher_id, youtube_id)` stays as it is
-- and agrees with this one. Two teachers may both post the same video, like
-- past papers (PRD F-D1).
create unique index if not exists teacher_videos_unique_per_teacher_platform
  on public.teacher_videos (teacher_id, platform, (coalesce(youtube_id, url)));

-- The student read is "this teacher's VISIBLE videos, in order", so index
-- exactly that. The owner read still uses the 0008 index.
create index if not exists teacher_videos_teacher_visible_idx
  on public.teacher_videos (teacher_id, "position")
  where is_visible;

-- ---------------------------------------------------------------------------
-- The student policy, re-stated with the per-video switch.
--
-- Replacing it is the whole point of this block: the 0008 version asked only
-- the teacher-wide switch, so a hidden video would still be readable. Both
-- gates now have to be open. The owner's own SELECT policy
-- (`teacher_videos_select_own`) is NOT touched, and Postgres ORs the two, so
-- the teacher still sees everything of theirs.
-- ---------------------------------------------------------------------------
drop policy if exists teacher_videos_select_visible on public.teacher_videos;

create policy teacher_videos_select_visible on public.teacher_videos
  for select to authenticated
  using (
    teacher_videos.is_visible
    and exists (
      select 1
      from public.teachers_public tp
      where tp.user_id = teacher_videos.teacher_id
        and tp.videos_visible
    )
  );

comment on table public.teacher_videos is
  'Videos one teacher shows on their portfolio: YouTube videos, Shorts and live links, plus Instagram reels and posts. RLS: the owner always; a student only while teachers.videos_visible AND this row''s is_visible are both true. Issues 08-videos-tile, 47a-videos-schema-and-url-parser.';
comment on column public.teacher_videos.platform is
  'youtube or instagram. Set by src/lib/videos/video-url.ts from the pasted link, never typed.';
comment on column public.teacher_videos.kind is
  'video, short or reel. A YouTube Shorts link is a short; a live link is a video once the stream has ended; every Instagram reel or post is a reel.';
comment on column public.teacher_videos.url is
  'The canonical link, tracking parameters already stripped. The ONLY identifier an Instagram row has, which is why youtube_id is nullable.';
comment on column public.teacher_videos.exam_id is
  'Optional: which exam this video is for, so a student can filter. ON DELETE SET NULL, because losing the exam row must not lose the video.';
comment on column public.teacher_videos.is_visible is
  'Per-video Show / No show. False hides this one video from students while teachers.videos_visible stays on for the rest. Never deletes anything.';
comment on column public.teacher_videos.youtube_id is
  'The 11-character YouTube video id, NULL for an Instagram row (0070). Parsed by src/lib/videos/video-url.ts.';
