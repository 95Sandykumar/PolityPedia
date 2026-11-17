-- 0067_teacher_setup.sql
-- Issue 46-teacher-setup-checklist.
--
-- (The ticket calls this 0042. The number was taken by another ticket before
-- this one was built, so it ships as 0067. Nothing else about the design moved.)
--
-- ROLLBACK (run by hand, in this order; nothing in the app depends on the
-- columns existing once the readers are reverted):
--   create or replace view public.teachers_public with (security_barrier = true) as
--     select t.user_id, t.identity_mode,
--            case when t.identity_mode = 'public' then t.real_name  else t.alias        end as display_name,
--            case when t.identity_mode = 'public' then t.photo_path else t.alias_avatar end as avatar_path,
--            t.bio_en, t.bio_hi, t.videos_visible
--     from public.teachers t where t.status = 'approved';
--   alter table public.teachers
--     drop column if exists youtube_channel_url,
--     drop column if exists instagram_handle,
--     drop column if exists setup_done_at;
--
-- WHAT THIS ADDS
--   teachers.youtube_channel_url  https://[www.]youtube.com/@handle or /channel/UC<22>
--   teachers.instagram_handle     lowercase handle, 1 to 30 of a-z 0-9 . _
--   teachers.setup_done_at        set when the teacher finishes or taps "Done for now"
--
-- WHO MAY WRITE THEM. Nobody new. `teachers_update_own` (0005) already lets a
-- teacher update their own row and only theirs, and the
-- `teachers_block_admin_fields` trigger (0005) still blocks status,
-- revenue_share_pct and approved_by. This file does not touch either.
--
-- WHO MAY READ THEM. The two channel fields join `teachers_public`, the view a
-- student and the logged-out landing read, so they are visible for APPROVED
-- teachers only (the view's own WHERE). `setup_done_at` is the teacher's own
-- bookkeeping and is NOT in the view.
--
-- The CHECKs are the last gate. The app's normalisers
-- (src/lib/teacher-setup/channels.ts) produce values that satisfy the same
-- patterns, so the database only ever refuses something a hand-made request
-- tried to send. A stored link is rendered as a plain <a href>, so the
-- https-only pattern is what keeps a `javascript:` URL out.
--
-- Not applied to any live database by this ticket.

alter table public.teachers
  add column if not exists youtube_channel_url text,
  add column if not exists instagram_handle    text,
  add column if not exists setup_done_at       timestamptz;

alter table public.teachers drop constraint if exists teachers_youtube_channel_url_check;
alter table public.teachers
  add constraint teachers_youtube_channel_url_check
  check (youtube_channel_url is null
         or youtube_channel_url ~ '^https://(www\.)?youtube\.com/(@[A-Za-z0-9_.-]{3,30}|channel/UC[A-Za-z0-9_-]{22})$');

alter table public.teachers drop constraint if exists teachers_instagram_handle_check;
alter table public.teachers
  add constraint teachers_instagram_handle_check
  check (instagram_handle is null or instagram_handle ~ '^[a-z0-9._]{1,30}$');

comment on column public.teachers.youtube_channel_url is
  'Teacher''s YouTube channel link, https only. Shown to students through teachers_public. Issue 46-teacher-setup-checklist.';
comment on column public.teachers.instagram_handle is
  'Teacher''s Instagram handle, lowercase, no @. Shown to students through teachers_public. Issue 46-teacher-setup-checklist.';
comment on column public.teachers.setup_done_at is
  'When the teacher finished the setup checklist or tapped "Done for now". Null = show the Finish setup card. Teacher only, not in teachers_public. Issue 46-teacher-setup-checklist.';

-- New columns go at the END of the view: `create or replace view` cannot
-- reorder or drop columns, and `teacher_cards` (0050) selects from this view.
create or replace view public.teachers_public with (security_barrier = true) as
select
  t.user_id,
  t.identity_mode,
  case when t.identity_mode = 'public' then t.real_name  else t.alias        end as display_name,
  case when t.identity_mode = 'public' then t.photo_path else t.alias_avatar end as avatar_path,
  t.bio_en,
  t.bio_hi,
  t.videos_visible,
  t.youtube_channel_url,
  t.instagram_handle
from public.teachers t
where t.status = 'approved';

-- Read-only, as in 0005. A plain `create or replace` keeps the grants, this
-- spells them out again so a reader of this file does not have to trust that.
revoke all on public.teachers_public from anon, authenticated;
grant select on public.teachers_public to anon, authenticated;
