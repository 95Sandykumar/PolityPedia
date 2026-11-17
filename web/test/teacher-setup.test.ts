/**
 * Teacher setup checklist columns (issue 46-teacher-setup-checklist,
 * migration 0067_teacher_setup.sql).
 *
 *  1. a teacher sets their OWN channels and setup_done_at     -> saved.
 *  2. a teacher cannot write another teacher's row            -> 0 rows.
 *  3. a bad YouTube URL / Instagram handle                    -> refused by CHECK.
 *  4. teachers_public shows the channels for approved only    -> pending hidden.
 *  5. the 0005 admin-field trigger still blocks status/share  -> still refused.
 *
 * Seed with `db.admin` (bypasses RLS), assert through `db.asUser`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './db';

let db: TestDb;
let teacherA: string;
let teacherB: string;
let pending: string;
let student: string;

const UC = 'UC' + 'a'.repeat(22);
const YT = 'https://www.youtube.com/@polityguru';

beforeAll(async () => {
  db = await createTestDb();
  teacherA = await db.createUser();
  teacherB = await db.createUser();
  pending = await db.createUser();
  student = await db.createUser();
  await db.admin.query(
    `insert into public.teachers (user_id, identity_mode, alias, status)
     values ($1, 'alias', 'Polity Guru', 'approved'),
            ($2, 'alias', 'Other Guru', 'approved'),
            ($3, 'alias', 'Waiting Guru', 'pending')`,
    [teacherA, teacherB, pending],
  );
});

afterAll(async () => {
  await db.close();
});

describe('teachers setup columns', () => {
  it('a teacher sets their own channels and setup_done_at', async () => {
    const rows = await db.asUser(teacherA, async (sql) => {
      const r = await sql.query(
        `update public.teachers
            set youtube_channel_url = $1, instagram_handle = 'polity.guru',
                setup_done_at = now()
          where user_id = $2
        returning youtube_channel_url, instagram_handle, setup_done_at`,
        [YT, teacherA],
      );
      return r.rows as Array<Record<string, unknown>>;
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].youtube_channel_url).toBe(YT);
    expect(rows[0].instagram_handle).toBe('polity.guru');
    expect(rows[0].setup_done_at).not.toBeNull();
  });

  it('accepts the /channel/UC... form', async () => {
    const url = `https://youtube.com/channel/${UC}`;
    await db.asUser(teacherB, async (sql) => {
      await sql.query('update public.teachers set youtube_channel_url = $1 where user_id = $2', [
        url,
        teacherB,
      ]);
    });
    const r = await db.admin.query('select youtube_channel_url from public.teachers where user_id = $1', [
      teacherB,
    ]);
    expect((r.rows[0] as { youtube_channel_url: string }).youtube_channel_url).toBe(url);
  });

  it("a teacher cannot change another teacher's channels", async () => {
    const rows = await db.asUser(teacherA, async (sql) => {
      const r = await sql.query(
        `update public.teachers set instagram_handle = 'hijacked' where user_id = $1 returning user_id`,
        [teacherB],
      );
      return r.rows;
    });
    expect(rows).toHaveLength(0);
    const r = await db.admin.query('select instagram_handle from public.teachers where user_id = $1', [
      teacherB,
    ]);
    expect((r.rows[0] as { instagram_handle: string | null }).instagram_handle).toBeNull();
  });

  it('a student cannot write a teacher row at all', async () => {
    const rows = await db.asUser(student, async (sql) => {
      const r = await sql.query(
        `update public.teachers set instagram_handle = 'x' where user_id = $1 returning user_id`,
        [teacherA],
      );
      return r.rows;
    });
    expect(rows).toHaveLength(0);
  });

  it.each([
    ['http://www.youtube.com/@polityguru'],
    ['https://example.com/@polityguru'],
    ['https://www.youtube.com/watch?v=abcdefghijk'],
    ['https://www.youtube.com/@ab'],
    ['https://www.youtube.com/channel/UCshort'],
    ['javascript:alert(1)'],
  ])('refuses the YouTube value %s', async (bad) => {
    await expect(
      db.asUser(teacherA, (sql) =>
        sql.query('update public.teachers set youtube_channel_url = $1 where user_id = $2', [
          bad,
          teacherA,
        ]),
      ),
    ).rejects.toThrow(/teachers_youtube_channel_url_check/);
  });

  it.each([['Has Space'], ['UPPER'], ['bad!chars'], ['a'.repeat(31)], ['']])(
    'refuses the Instagram handle %j',
    async (bad) => {
      await expect(
        db.asUser(teacherA, (sql) =>
          sql.query('update public.teachers set instagram_handle = $1 where user_id = $2', [
            bad,
            teacherA,
          ]),
        ),
      ).rejects.toThrow(/teachers_instagram_handle_check/);
    },
  );

  it('a teacher can clear a channel back to null', async () => {
    await db.asUser(teacherA, async (sql) => {
      await sql.query('update public.teachers set instagram_handle = null where user_id = $1', [
        teacherA,
      ]);
    });
    const r = await db.admin.query('select instagram_handle from public.teachers where user_id = $1', [
      teacherA,
    ]);
    expect((r.rows[0] as { instagram_handle: string | null }).instagram_handle).toBeNull();
  });

  it('the admin-field trigger still blocks status and revenue share', async () => {
    await expect(
      db.asUser(teacherA, (sql) =>
        sql.query(`update public.teachers set revenue_share_pct = 99 where user_id = $1`, [teacherA]),
      ),
    ).rejects.toThrow(/only an admin/);
    await expect(
      db.asUser(pending, (sql) =>
        sql.query(`update public.teachers set status = 'approved' where user_id = $1`, [pending]),
      ),
    ).rejects.toThrow(/only an admin/);
  });
});

describe('teachers_public exposes channels for approved teachers only', () => {
  it('shows the channel fields of an approved teacher to anon and students', async () => {
    const asAnon = await db.asAnon(async (sql) => {
      const r = await sql.query(
        'select youtube_channel_url, instagram_handle from public.teachers_public where user_id = $1',
        [teacherB],
      );
      return r.rows as Array<Record<string, unknown>>;
    });
    expect(asAnon).toHaveLength(1);
    expect(asAnon[0].youtube_channel_url).toBe(`https://youtube.com/channel/${UC}`);

    const asStudent = await db.asUser(student, async (sql) => {
      const r = await sql.query(
        'select youtube_channel_url from public.teachers_public where user_id = $1',
        [teacherA],
      );
      return r.rows as Array<Record<string, unknown>>;
    });
    expect(asStudent[0].youtube_channel_url).toBe(YT);
  });

  it('never shows a pending teacher, channels or not', async () => {
    await db.admin.query(
      `update public.teachers set youtube_channel_url = $1, instagram_handle = 'waiting' where user_id = $2`,
      [YT, pending],
    );
    const rows = await db.asAnon(async (sql) => {
      const r = await sql.query('select user_id from public.teachers_public where user_id = $1', [
        pending,
      ]);
      return r.rows;
    });
    expect(rows).toHaveLength(0);
  });

  it('does not expose setup_done_at', async () => {
    await expect(
      db.asAnon((sql) => sql.query('select setup_done_at from public.teachers_public')),
    ).rejects.toThrow(/setup_done_at/);
  });
});
