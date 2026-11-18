/**
 * Videos on more than one platform (issue 47a-videos-schema-and-url-parser).
 *
 * design.md section 4, row `0043_videos_multi_platform`, shipped as
 * `0070_videos_multi_platform.sql`: `teacher_videos` grows `platform`, `kind`,
 * `url`, `exam_id` and `is_visible`, and `youtube_id` becomes nullable because
 * an Instagram reel has no 11-character id.
 *
 * What Postgres has to guarantee, not a page:
 *  1. a youtube row with no `youtube_id` is REFUSED.
 *  2. an instagram row with no `url`, or a `url` that is not a reel or post
 *     link, is REFUSED.
 *  3. the same video twice for one teacher is REFUSED, on either platform,
 *     while two teachers may both post it.
 *  4. a video with `is_visible = false` returns 0 ROWS to a student and still
 *     reads back for its owner.
 *  5. rows written before this migration come out as
 *     `platform = 'youtube', kind = 'video'`, visible, with no url.
 *
 * Seed with `db.admin` (bypasses RLS), assert a student read with `db.asUser`
 * (Postgres evaluates every policy for real).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './db';

/** The last migration before this slice. The backfill test starts here. */
const BEFORE_THIS_SLICE = '0069_saved_due.sql';
const THIS_SLICE = '0070_videos_multi_platform.sql';

const REEL_URL = 'https://www.instagram.com/reel/Cx1_ab-23/';
const POST_URL = 'https://www.instagram.com/p/Cx1_ab-23/';

let db: TestDb;
/** Approved teacher, videos_visible true. The happy path. */
let teacher: string;
/** A second approved teacher: proves one video may belong to two of them. */
let other: string;
let student: string;
let examId: string;

async function addTeacher(userId: string, alias: string): Promise<void> {
  await db.admin.query(
    `insert into public.teachers (user_id, identity_mode, alias, status, videos_visible)
     values ($1, 'alias', $2, 'approved', true)`,
    [userId, alias],
  );
}

interface VideoRow {
  teacherId: string;
  platform?: string;
  kind?: string;
  youtubeId?: string | null;
  url?: string | null;
  examId?: string | null;
  isVisible?: boolean;
  position?: number;
}

/** Insert one row as the owner of the database. Throws what Postgres says. */
async function addVideo(row: VideoRow): Promise<string> {
  const res = await db.admin.query<{ id: string }>(
    `insert into public.teacher_videos
       (teacher_id, platform, kind, youtube_id, url, exam_id, is_visible, "position")
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     returning id`,
    [
      row.teacherId,
      row.platform ?? 'youtube',
      row.kind ?? 'video',
      row.youtubeId ?? null,
      row.url ?? null,
      row.examId ?? null,
      row.isVisible ?? true,
      row.position ?? 0,
    ],
  );
  return res.rows[0].id;
}

/** The message Postgres refused an insert with. Fails the test if it allowed it. */
async function refused(row: VideoRow): Promise<string> {
  try {
    await addVideo(row);
  } catch (cause) {
    return (cause as Error).message;
  }
  throw new Error(`the database ACCEPTED ${JSON.stringify(row)}`);
}

/** What a signed-in student really gets back for one teacher. */
function studentSees(teacherId: string): Promise<string[]> {
  return db.asUser(student, async (sql) => {
    const res = await sql.query<{ label: string }>(
      `select coalesce(youtube_id, url) as label
       from public.teacher_videos
       where teacher_id = $1
       order by "position" asc`,
      [teacherId],
    );
    return res.rows.map((r) => r.label);
  });
}

/** What the teacher themselves reads back. No show rows included. */
function ownerSees(teacherId: string): Promise<string[]> {
  return db.asUser(teacherId, async (sql) => {
    const res = await sql.query<{ label: string }>(
      `select coalesce(youtube_id, url) as label
       from public.teacher_videos
       where teacher_id = $1
       order by "position" asc`,
      [teacherId],
    );
    return res.rows.map((r) => r.label);
  });
}

beforeAll(async () => {
  db = await createTestDb();
  teacher = await db.createUser();
  other = await db.createUser();
  student = await db.createUser();
  await addTeacher(teacher, 'Teacher One');
  await addTeacher(other, 'Teacher Two');
  const exam = await db.admin.query<{ id: string }>(
    `insert into public.exams (code, name_en, name_hi) values ('VID-TEST', 'Videos exam', 'Videos exam')
     returning id`,
  );
  examId = exam.rows[0].id;
});

afterAll(async () => {
  await db.close();
});

describe('the migration', () => {
  it('runs after 0008 and after 0069, and leaves 0008 alone', () => {
    expect(db.migrations).toContain(THIS_SLICE);
    expect(db.migrations.indexOf(THIS_SLICE)).toBeGreaterThan(
      db.migrations.indexOf('0008_videos.sql'),
    );
    expect(db.migrations.indexOf(THIS_SLICE)).toBeGreaterThan(
      db.migrations.indexOf(BEFORE_THIS_SLICE),
    );
  });

  it('adds the five columns design.md names', async () => {
    const res = await db.admin.query<{ column_name: string; is_nullable: string }>(
      `select column_name, is_nullable
       from information_schema.columns
       where table_schema = 'public' and table_name = 'teacher_videos'`,
    );
    const names = res.rows.map((r) => r.column_name);
    for (const column of ['platform', 'kind', 'url', 'exam_id', 'is_visible']) {
      expect(names).toContain(column);
    }
    // An Instagram reel has no 11-character id, so this column had to open up.
    expect(res.rows.find((r) => r.column_name === 'youtube_id')?.is_nullable).toBe('YES');
  });
});

describe('a platform row needs the field that identifies it', () => {
  it('refuses a youtube row with no youtube_id', async () => {
    expect(await refused({ teacherId: teacher, platform: 'youtube', youtubeId: null })).toMatch(
      /teacher_videos_platform_identity_check/,
    );
  });

  it('refuses an instagram row with no url', async () => {
    expect(
      await refused({ teacherId: teacher, platform: 'instagram', kind: 'reel', url: null }),
    ).toMatch(/teacher_videos_platform_identity_check/);
  });

  it('refuses an instagram row whose url is not a reel or a post link', async () => {
    for (const url of [
      'https://www.instagram.com/politypedia/',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'http://www.instagram.com/reel/Cx1_ab-23/',
    ]) {
      expect(
        await refused({ teacherId: teacher, platform: 'instagram', kind: 'reel', url }),
      ).toMatch(/teacher_videos_instagram_url_check|teacher_videos_url_https_check/);
    }
  });

  it('refuses a platform and a kind outside the lists', async () => {
    expect(
      await refused({ teacherId: teacher, platform: 'tiktok', youtubeId: 'dQw4w9WgXcQ' }),
    ).toMatch(/teacher_videos_platform_check/);
    expect(
      await refused({ teacherId: teacher, kind: 'livestream', youtubeId: 'dQw4w9WgXcQ' }),
    ).toMatch(/teacher_videos_kind_check/);
  });

  it('takes a youtube video, a short and an instagram reel', async () => {
    const ids = [
      await addVideo({ teacherId: other, youtubeId: 'aaaaaaaaaaa', position: 0 }),
      await addVideo({ teacherId: other, kind: 'short', youtubeId: 'bbbbbbbbbbb', position: 1 }),
      await addVideo({
        teacherId: other,
        platform: 'instagram',
        kind: 'reel',
        url: REEL_URL,
        position: 2,
      }),
    ];
    expect(new Set(ids).size).toBe(3);
  });
});

describe('one video appears once per teacher', () => {
  it('refuses the same youtube id twice, even as a different kind', async () => {
    await addVideo({ teacherId: teacher, youtubeId: 'ccccccccccc' });
    expect(await refused({ teacherId: teacher, youtubeId: 'ccccccccccc' })).toMatch(
      /teacher_videos_unique/,
    );
    expect(await refused({ teacherId: teacher, kind: 'short', youtubeId: 'ccccccccccc' })).toMatch(
      /teacher_videos_unique/,
    );
  });

  it('refuses the same instagram url twice', async () => {
    await addVideo({ teacherId: teacher, platform: 'instagram', kind: 'reel', url: POST_URL });
    expect(
      await refused({ teacherId: teacher, platform: 'instagram', kind: 'reel', url: POST_URL }),
    ).toMatch(/teacher_videos_unique/);
  });

  it('lets a second teacher post the same video, like past papers', async () => {
    await expect(addVideo({ teacherId: other, youtubeId: 'ccccccccccc' })).resolves.toBeTypeOf(
      'string',
    );
    await expect(
      addVideo({ teacherId: other, platform: 'instagram', kind: 'reel', url: POST_URL }),
    ).resolves.toBeTypeOf('string');
  });
});

describe('is_visible hides one video without hiding the list', () => {
  let hiddenTeacher: string;

  beforeAll(async () => {
    hiddenTeacher = await db.createUser();
    await addTeacher(hiddenTeacher, 'Teacher Three');
    await addVideo({ teacherId: hiddenTeacher, youtubeId: 'ddddddddddd', position: 0 });
    await addVideo({
      teacherId: hiddenTeacher,
      youtubeId: 'eeeeeeeeeee',
      isVisible: false,
      position: 1,
    });
  });

  it('keeps a hidden video out of the student read', async () => {
    expect(await studentSees(hiddenTeacher)).toEqual(['ddddddddddd']);
  });

  it('still shows the owner both of them, so they can switch one back on', async () => {
    expect(await ownerSees(hiddenTeacher)).toEqual(['ddddddddddd', 'eeeeeeeeeee']);
  });

  it('still obeys the teacher-wide switch: No show hides even visible videos', async () => {
    await db.admin.query('update public.teachers set videos_visible = false where user_id = $1', [
      hiddenTeacher,
    ]);
    expect(await studentSees(hiddenTeacher)).toEqual([]);
    await db.admin.query('update public.teachers set videos_visible = true where user_id = $1', [
      hiddenTeacher,
    ]);
    expect(await studentSees(hiddenTeacher)).toEqual(['ddddddddddd']);
  });
});

describe('exam_id tags a video with one exam', () => {
  it('stores the tag and refuses an exam that does not exist', async () => {
    const id = await addVideo({ teacherId: other, youtubeId: 'fffffffffff', examId });
    const res = await db.admin.query<{ exam_id: string }>(
      'select exam_id from public.teacher_videos where id = $1',
      [id],
    );
    expect(res.rows[0].exam_id).toBe(examId);

    await expect(
      addVideo({
        teacherId: other,
        youtubeId: 'ggggggggggg',
        examId: '00000000-0000-4000-8000-000000000000',
      }),
    ).rejects.toThrow(/exam_id|foreign key/i);
  });
});

describe('rows written before this migration', () => {
  it('come out as a visible youtube video with no url', async () => {
    // A database stopped at 0069: `teacher_videos` is still the 0008 shape.
    const old = await createTestDb({ stopAfter: BEFORE_THIS_SLICE });
    try {
      const legacyTeacher = await old.createUser();
      await old.admin.query(
        `insert into public.teachers (user_id, identity_mode, alias, status, videos_visible)
         values ($1, 'alias', 'Legacy', 'approved', true)`,
        [legacyTeacher],
      );
      await old.admin.query(
        `insert into public.teacher_videos (teacher_id, youtube_id, title, thumb_url, "position")
         values ($1, 'hhhhhhhhhhh', 'Old class', 'https://i.ytimg.com/vi/hhhhhhhhhhh/hqdefault.jpg', 0)`,
        [legacyTeacher],
      );
      expect(old.migrations).not.toContain(THIS_SLICE);

      const applied = await old.applyMigrationsAfter(BEFORE_THIS_SLICE);
      expect(applied).toContain(THIS_SLICE);

      const res = await old.admin.query<{
        platform: string;
        kind: string;
        url: string | null;
        is_visible: boolean;
        youtube_id: string;
      }>('select platform, kind, url, is_visible, youtube_id from public.teacher_videos');

      expect(res.rows).toHaveLength(1);
      expect(res.rows[0]).toMatchObject({
        youtube_id: 'hhhhhhhhhhh',
        platform: 'youtube',
        kind: 'video',
        url: null,
        is_visible: true,
      });
    } finally {
      await old.close();
    }
  });
});
