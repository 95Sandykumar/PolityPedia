/**
 * News v2: the teacher_posts columns (issue 48a-news-schema-and-link-preview).
 *
 * Decision D2 (H6, Boss 2026-11-06): a news post is written text plus a link
 * preview. A voice note is Upcoming, so nothing about audio is here.
 *
 * design.md section 4, row `0044_news_v2`, shipped as `0072_news_v2.sql`:
 * `teacher_posts` grows `body`, `exam_id`, `pinned_at`, `link_title`,
 * `link_image`, `link_site` and `edited_at`, and a trigger caps the pins at 3
 * per teacher.
 *
 * What POSTGRES has to guarantee, so that no page, route or composer can break
 * it later:
 *
 *  1. a 4th pinned post is REFUSED, on insert and on update, per teacher.
 *  2. a body over 2000 characters is REFUSED, and a blank one too.
 *  3. the heading is STILL required: v2 adds a body, it does not replace it.
 *  4. another teacher cannot edit the row (0 rows changed, nothing stored),
 *     pins included.
 *  5. the cached preview fields are capped, and `link_image` is https only,
 *     because it becomes an `<img src>` on a student's page.
 *  6. losing an exam row must not lose the post (`exam_id` goes null).
 *
 * Seed with `db.admin` (bypasses RLS, triggers still fire), assert a teacher's
 * own write with `db.asUser` (Postgres evaluates every policy for real).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './db';

const THIS_SLICE = '0072_news_v2.sql';

let db: TestDb;
/** The author in nearly every test. */
let teacherA: string;
/** A second approved teacher: the attacker, and the proof pins are per teacher. */
let teacherB: string;
let examId: string;

beforeAll(async () => {
  db = await createTestDb();

  teacherA = await db.createUser();
  teacherB = await db.createUser();

  await db.admin.query(
    `insert into public.teachers (user_id, identity_mode, alias, status)
     values ($1, 'alias', 'Polity Guru', 'approved'),
            ($2, 'alias', 'Second Guru', 'approved')`,
    [teacherA, teacherB],
  );

  const exam = await db.admin.query<{ id: string }>(
    `insert into public.exams (code, name_en, name_hi)
     values ('NEWS-TEST', 'News exam', 'News exam')
     returning id`,
  );
  examId = exam.rows[0].id;
});

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.admin.query('delete from public.teacher_posts');
});

interface PostRow {
  teacherId: string;
  heading?: string | null;
  body?: string | null;
  examId?: string | null;
  pinnedAt?: string | null;
  linkTitle?: string | null;
  linkImage?: string | null;
  linkSite?: string | null;
}

/** Insert past RLS, as the database owner. Throws what Postgres says. */
async function addPost(row: PostRow): Promise<string> {
  const res = await db.admin.query<{ id: string }>(
    `insert into public.teacher_posts
       (teacher_id, heading, body, exam_id, pinned_at, link_title, link_image, link_site)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     returning id`,
    [
      row.teacherId,
      row.heading === undefined ? 'A notice' : row.heading,
      row.body ?? null,
      row.examId ?? null,
      row.pinnedAt ?? null,
      row.linkTitle ?? null,
      row.linkImage ?? null,
      row.linkSite ?? null,
    ],
  );
  return res.rows[0].id;
}

/** The message Postgres refused the insert with. Fails if it allowed it. */
async function refused(row: PostRow): Promise<string> {
  try {
    await addPost(row);
  } catch (cause) {
    return (cause as Error).message;
  }
  throw new Error(`the database ACCEPTED ${JSON.stringify(row)}`);
}

async function readPost(id: string): Promise<Record<string, unknown>> {
  const res = await db.admin.query<Record<string, unknown>>(
    'select * from public.teacher_posts where id = $1',
    [id],
  );
  return res.rows[0];
}

describe('0072_news_v2 migration', () => {
  it('ran, and left 0009 in place', () => {
    expect(db.migrations).toContain(THIS_SLICE);
    expect(db.migrations).toContain('0009_teacher_posts.sql');
    expect(db.migrations.indexOf('0009_teacher_posts.sql')).toBeLessThan(
      db.migrations.indexOf(THIS_SLICE),
    );
  });

  it('adds the seven columns, all empty by default', async () => {
    const id = await addPost({ teacherId: teacherA, heading: 'Exam date out' });

    expect(await readPost(id)).toMatchObject({
      heading: 'Exam date out',
      body: null,
      exam_id: null,
      pinned_at: null,
      link_title: null,
      link_image: null,
      link_site: null,
      edited_at: null,
    });
  });
});

describe('the body', () => {
  it('stores 2000 characters', async () => {
    const body = 'क'.repeat(2000);
    const id = await addPost({ teacherId: teacherA, body });

    expect(await readPost(id)).toMatchObject({ body });
  });

  it('REFUSES 2001 characters', async () => {
    expect(await refused({ teacherId: teacherA, body: 'x'.repeat(2001) })).toMatch(
      /teacher_posts_body_check/,
    );
  });

  it('REFUSES a blank body, because null is how you say "no body"', async () => {
    expect(await refused({ teacherId: teacherA, body: '   \n  ' })).toMatch(
      /teacher_posts_body_check/,
    );
  });

  it('keeps the heading REQUIRED', async () => {
    expect(await refused({ teacherId: teacherA, heading: null })).toMatch(/heading/);
    expect(await refused({ teacherId: teacherA, heading: '  ', body: 'Long text here' })).toMatch(
      /teacher_posts_heading_check/,
    );
  });
});

describe('the cached link preview', () => {
  it('stores a title, an https image and a site name', async () => {
    const id = await addPost({
      teacherId: teacherA,
      linkTitle: 'UGC NET December 2026 notice',
      linkImage: 'https://nta.ac.in/banner.jpg',
      linkSite: 'NTA',
    });

    expect(await readPost(id)).toMatchObject({
      link_title: 'UGC NET December 2026 notice',
      link_image: 'https://nta.ac.in/banner.jpg',
      link_site: 'NTA',
    });
  });

  it('REFUSES an image that is not https, whatever the app did', async () => {
    for (const linkImage of [
      'http://nta.ac.in/banner.jpg',
      'javascript:alert(1)',
      'data:image/svg+xml,<svg onload=alert(1)>',
      '/banner.jpg',
    ]) {
      expect(await refused({ teacherId: teacherA, linkImage }), linkImage).toMatch(
        /teacher_posts_link_image_check/,
      );
    }
  });

  it('REFUSES an over-long preview field', async () => {
    expect(await refused({ teacherId: teacherA, linkTitle: 't'.repeat(201) })).toMatch(
      /teacher_posts_link_title_check/,
    );
    expect(await refused({ teacherId: teacherA, linkSite: 's'.repeat(101) })).toMatch(
      /teacher_posts_link_site_check/,
    );
    expect(
      await refused({
        teacherId: teacherA,
        linkImage: `https://nta.ac.in/${'a'.repeat(500)}.jpg`,
      }),
    ).toMatch(/teacher_posts_link_image_check/);
  });
});

describe('the exam tag', () => {
  it('keeps the post when the exam row goes', async () => {
    const id = await addPost({ teacherId: teacherA, examId });
    expect(await readPost(id)).toMatchObject({ exam_id: examId });

    await db.admin.query('delete from public.exams where id = $1', [examId]);

    expect(await readPost(id)).toMatchObject({ exam_id: null });

    // Put it back for the tests that run after this one.
    const again = await db.admin.query<{ id: string }>(
      `insert into public.exams (code, name_en, name_hi)
       values ('NEWS-TEST', 'News exam', 'News exam') returning id`,
    );
    examId = again.rows[0].id;
  });

  it('REFUSES an exam id that does not exist', async () => {
    expect(
      await refused({ teacherId: teacherA, examId: '00000000-0000-0000-0000-0000000000ff' }),
    ).toMatch(/exam/i);
  });
});

describe('at most 3 pinned posts per teacher', () => {
  const PIN = '2026-11-18T10:00:00Z';

  async function pinnedCount(teacherId: string): Promise<number> {
    const res = await db.admin.query<{ n: number }>(
      'select count(*)::int as n from public.teacher_posts where teacher_id = $1 and pinned_at is not null',
      [teacherId],
    );
    return res.rows[0].n;
  }

  it('allows 3 and REFUSES the 4th on insert', async () => {
    for (const n of [1, 2, 3]) {
      await addPost({ teacherId: teacherA, heading: `Pinned ${n}`, pinnedAt: PIN });
    }
    expect(await pinnedCount(teacherA)).toBe(3);

    expect(await refused({ teacherId: teacherA, heading: 'Pinned 4', pinnedAt: PIN })).toMatch(
      /3 pinned/i,
    );
    expect(await pinnedCount(teacherA)).toBe(3);
  });

  it('REFUSES the 4th pin that arrives as an UPDATE', async () => {
    for (const n of [1, 2, 3]) {
      await addPost({ teacherId: teacherA, heading: `Pinned ${n}`, pinnedAt: PIN });
    }
    const spare = await addPost({ teacherId: teacherA, heading: 'Not pinned' });

    await expect(
      db.admin.query('update public.teacher_posts set pinned_at = now() where id = $1', [spare]),
    ).rejects.toThrow(/3 pinned/i);

    expect(await readPost(spare)).toMatchObject({ pinned_at: null });
    expect(await pinnedCount(teacherA)).toBe(3);
  });

  it('frees a slot when one is unpinned', async () => {
    const first = await addPost({ teacherId: teacherA, heading: 'Pinned 1', pinnedAt: PIN });
    await addPost({ teacherId: teacherA, heading: 'Pinned 2', pinnedAt: PIN });
    await addPost({ teacherId: teacherA, heading: 'Pinned 3', pinnedAt: PIN });

    await db.admin.query('update public.teacher_posts set pinned_at = null where id = $1', [first]);
    const fourth = await addPost({ teacherId: teacherA, heading: 'Pinned 4', pinnedAt: PIN });

    expect(await readPost(fourth)).toMatchObject({ heading: 'Pinned 4' });
    expect(await pinnedCount(teacherA)).toBe(3);
  });

  it('leaves a re-pin of an already pinned row alone', async () => {
    const first = await addPost({ teacherId: teacherA, heading: 'Pinned 1', pinnedAt: PIN });
    await addPost({ teacherId: teacherA, heading: 'Pinned 2', pinnedAt: PIN });
    await addPost({ teacherId: teacherA, heading: 'Pinned 3', pinnedAt: PIN });

    await db.admin.query(
      `update public.teacher_posts set heading = 'Pinned 1 fixed' where id = $1`,
      [first],
    );

    expect(await readPost(first)).toMatchObject({ heading: 'Pinned 1 fixed' });
    expect(await pinnedCount(teacherA)).toBe(3);
  });

  it('counts per teacher, so B still has their own 3', async () => {
    for (const n of [1, 2, 3]) {
      await addPost({ teacherId: teacherA, heading: `A ${n}`, pinnedAt: PIN });
    }
    for (const n of [1, 2, 3]) {
      await addPost({ teacherId: teacherB, heading: `B ${n}`, pinnedAt: PIN });
    }

    expect(await pinnedCount(teacherA)).toBe(3);
    expect(await pinnedCount(teacherB)).toBe(3);
    expect(await refused({ teacherId: teacherB, heading: 'B 4', pinnedAt: PIN })).toMatch(
      /3 pinned/i,
    );
  });
});

describe('who may write the new columns', () => {
  it('lets the owner write a body, a tag, a pin and edited_at', async () => {
    const id = await addPost({ teacherId: teacherA, heading: 'Draft' });

    const changed = await db.asUser(teacherA, async (sql) => {
      const res = await sql.query(
        `update public.teacher_posts
            set body = $2, exam_id = $3, pinned_at = now(), edited_at = now()
          where id = $1`,
        [id, 'The full notice text.', examId],
      );
      return res.affectedRows ?? 0;
    });

    expect(changed).toBe(1);
    const stored = await readPost(id);
    expect(stored).toMatchObject({ body: 'The full notice text.', exam_id: examId });
    expect(stored.pinned_at).not.toBeNull();
    expect(stored.edited_at).not.toBeNull();
  });

  it('REFUSES another teacher: 0 rows changed, nothing stored', async () => {
    const id = await addPost({ teacherId: teacherA, heading: 'A notice', body: 'Mine.' });

    const changed = await db.asUser(teacherB, async (sql) => {
      const res = await sql.query(
        `update public.teacher_posts set body = $2, pinned_at = now() where id = $1`,
        [id, 'Hijacked.'],
      );
      return res.affectedRows ?? 0;
    });

    expect(changed).toBe(0);
    expect(await readPost(id)).toMatchObject({ body: 'Mine.', pinned_at: null });
  });

  it('REFUSES another teacher a cached preview they did not fetch', async () => {
    const id = await addPost({ teacherId: teacherA, heading: 'A notice' });

    const changed = await db.asUser(teacherB, async (sql) => {
      const res = await sql.query(
        `update public.teacher_posts set link_title = $2, link_image = $3 where id = $1`,
        [id, 'Free money', 'https://evil.example.com/x.jpg'],
      );
      return res.affectedRows ?? 0;
    });

    expect(changed).toBe(0);
    expect(await readPost(id)).toMatchObject({ link_title: null, link_image: null });
  });
});
