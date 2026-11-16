-- 0065_join_preview.sql  (issue 65-join-link-survives-sign-in)
--
-- join_preview(code): what the join page may show BEFORE the student joins.
--
-- A teacher's WhatsApp link opens `/join/<code>`. Until now the page never said
-- whose batch it was, so a student could not tell the right link from a
-- forwarded wrong one. The page now names the batch, the teacher and the free
-- sets, and says "Your teacher will see your scores."
--
-- WHY A FUNCTION. RLS hides a batch from a non-member
-- (`batches_select_own_or_member`), and it should: a batch list is not public.
-- The join code is the capability, exactly as it is for `join_batch()`, so the
-- read is also by code. SECURITY DEFINER lets it see the row; everything it
-- RETURNS is the whole of what the code holder learns.
--
-- WHAT IT RETURNS, checked field by field:
--   * batch_name    what the teacher called it.
--   * teacher_id    the teacher's `/t/<id>` page. Public already.
--   * teacher_name  `teachers_public.display_name`: the alias unless the teacher
--                   chose `public`, so `real_name` follows the v0 privacy rule.
--   * set_titles    titles of LIVE, NON-ARCHIVED sets the batch gives away.
--                   No set id, no price, no draft.
-- NOT returned: any member, any student id, a count of students, the join code,
-- a draft set. There is no way to read another student through this.
--
-- AN ARCHIVED BATCH ANSWERS LIKE AN UNKNOWN CODE: zero rows, the same as a code
-- nobody has. So does a batch whose teacher is not approved (they are not in
-- `teachers_public`). The page then falls back to the plain join form it has
-- today, and `join_batch()` stays the only writer of `batch_members`.
--
-- GRANT: `authenticated` only. The join page sends a signed-out student to
-- sign-in first, so there is no need to open this to `anon`, and a code cannot
-- be probed without an account. (`join_batch()` is granted the same way.)
--
-- ROLLBACK (nothing is dropped from any table, so no data is lost):
--   drop function if exists public.join_preview(text);

create or replace function public.join_preview(for_code text)
returns table (
  batch_name   text,
  teacher_id   uuid,
  teacher_name text,
  set_titles   text[]
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    b.name,
    b.teacher_id,
    tp.display_name,
    coalesce(
      (
        select array_agg(s.title order by s.title)
          from public.batch_sets bs
          join public.mock_sets s on s.id = bs.set_id
         where bs.batch_id = b.id
           and s.status = 'live'
           and s.archived_at is null
      ),
      '{}'::text[]
    )
  from public.batches b
  join public.teachers_public tp on tp.user_id = b.teacher_id
  where b.join_code = upper(btrim(coalesce(for_code, '')))
    and b.archived_at is null;
$$;

comment on function public.join_preview(text) is
  'The join page''s read before a student joins: batch name, the teacher''s public name, titles of the live free sets. Zero rows for an unknown code, an archived batch or an unapproved teacher. Returns no member and no set id. Issue 65-join-link-survives-sign-in.';

revoke all on function public.join_preview(text) from public, anon, authenticated;
grant execute on function public.join_preview(text) to authenticated;
