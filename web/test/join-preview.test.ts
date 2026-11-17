/**
 * Issue 65-join-link-survives-sign-in: what the join page may show BEFORE the
 * student has joined.
 *
 * `join_preview(code)` is the only read a non-member gets of a batch: the batch
 * name, the teacher's PUBLIC name, and the titles of the sets it gives away.
 * RLS hides the batch from a non-member, so this is a SECURITY DEFINER read
 * and each of these facts is a leak if it goes wrong:
 *
 *   1. a code for an ARCHIVED batch answers like a code nobody has,
 *   2. an alias teacher never shows their real name,
 *   3. draft and archived sets are not listed,
 *   4. the answer holds no member, no other student, no id of a set,
 *   5. a visitor who is not signed in cannot call it,
 *   6. reading it joins nobody.
 *
 * Seed with `db.admin`, assert with `db.asUser`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './db';

let db: TestDb;
let teacher: string;
let student: string;
let batchId: string;
let code: string;

/** UGC NET, from the 0004 seed. */
const NET = 'a4000001-0000-4000-8000-000000000001';

interface Preview {
  batch_name: string;
  teacher_id: string;
  teacher_name: string;
  set_titles: string[];
}

async function insertSet(title: string, status = 'live'): Promise<string> {
  const res = await db.admin.query<{ id: string }>(
    `insert into public.mock_sets (teacher_id, exam_id, title, price_inr, status)
     values ($1, $2, $3, 399, $4) returning id`,
    [teacher, NET, title, status],
  );
  return res.rows[0].id;
}

async function give(setId: string): Promise<void> {
  await db.admin.query('insert into public.batch_sets (batch_id, set_id) values ($1, $2)', [
    batchId,
    setId,
  ]);
}

function preview(userId: string, forCode: string): Promise<Preview[]> {
  return db.asUser(userId, async (sql) => {
    const res = await sql.query<Preview>('select * from public.join_preview($1)', [forCode]);
    return res.rows;
  });
}

beforeAll(async () => {
  db = await createTestDb();
  teacher = await db.createUser();
  student = await db.createUser();
  await db.admin.query(
    `insert into public.teachers (user_id, identity_mode, real_name, alias, status)
     values ($1, 'alias', 'Real Person Name', 'Polity Guru', 'approved')`,
    [teacher],
  );
});

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.admin.query('delete from public.batches');
  await db.admin.query('delete from public.mock_sets');
  await db.admin.query(
    `update public.teachers set identity_mode = 'alias', status = 'approved' where user_id = $1`,
    [teacher],
  );
  const made = await db.admin.query<{ id: string; join_code: string }>(
    `insert into public.batches (teacher_id, name) values ($1, 'Morning batch')
     returning id, join_code`,
    [teacher],
  );
  batchId = made.rows[0].id;
  code = made.rows[0].join_code;
});

describe('join_preview(code)', () => {
  it('names the batch, the teacher and the free sets to a student who has not joined', async () => {
    await give(await insertSet('Full length set 2'));
    await give(await insertSet('Full length set 1'));

    const rows = await preview(student, code);

    expect(rows).toEqual([
      {
        batch_name: 'Morning batch',
        teacher_id: teacher,
        teacher_name: 'Polity Guru',
        set_titles: ['Full length set 1', 'Full length set 2'],
      },
    ]);
  });

  it('forgives case and stray spaces, the way a pasted code arrives', async () => {
    const rows = await preview(student, '  ' + code.toLowerCase() + ' ');
    expect(rows).toHaveLength(1);
    expect(rows[0].batch_name).toBe('Morning batch');
  });

  it('reads an ARCHIVED batch code as unknown', async () => {
    await db.admin.query('update public.batches set archived_at = now() where id = $1', [batchId]);
    expect(await preview(student, code)).toEqual([]);
  });

  it('reads a code nobody has as unknown, with no error that tells the two apart', async () => {
    expect(await preview(student, 'ZZZZZZ')).toEqual([]);
    expect(await preview(student, '')).toEqual([]);
    expect(await preview(student, "'; drop table batches; --")).toEqual([]);
  });

  it('shows the alias, never the real name, for an alias teacher', async () => {
    const rows = await preview(student, code);
    expect(JSON.stringify(rows)).not.toContain('Real Person Name');
  });

  it('shows the real name when the teacher chose to be public', async () => {
    await db.admin.query(`update public.teachers set identity_mode = 'public' where user_id = $1`, [
      teacher,
    ]);
    const rows = await preview(student, code);
    expect(rows[0].teacher_name).toBe('Real Person Name');
  });

  it('reads a batch of a teacher who is not approved as unknown', async () => {
    await db.admin.query(`update public.teachers set status = 'pending' where user_id = $1`, [
      teacher,
    ]);
    expect(await preview(student, code)).toEqual([]);
  });

  it('lists only live sets that are not archived', async () => {
    await give(await insertSet('Live set'));
    await give(await insertSet('Draft set', 'draft'));
    const archived = await insertSet('Archived set');
    await give(archived);
    await db.admin.query('update public.mock_sets set archived_at = now() where id = $1', [
      archived,
    ]);

    const rows = await preview(student, code);
    expect(rows[0].set_titles).toEqual(['Live set']);
  });

  it('gives an empty list, not a null, for a batch with no free sets', async () => {
    const rows = await preview(student, code);
    expect(rows[0].set_titles).toEqual([]);
  });

  it('holds no member, no student and no set id', async () => {
    await db.admin.query('insert into public.batch_members (batch_id, user_id) values ($1, $2)', [
      batchId,
      student,
    ]);
    await give(await insertSet('Live set'));

    const rows = await preview(student, code);
    expect(Object.keys(rows[0]).sort()).toEqual([
      'batch_name',
      'set_titles',
      'teacher_id',
      'teacher_name',
    ]);
    expect(JSON.stringify(rows)).not.toContain(student);
  });

  it('joins nobody: reading is not joining', async () => {
    await preview(student, code);
    const members = await db.admin.query('select 1 from public.batch_members');
    expect(members.rows).toHaveLength(0);
  });

  it('is closed to a visitor who is not signed in', async () => {
    await expect(
      db.asAnon(async (sql) => sql.query('select * from public.join_preview($1)', [code])),
    ).rejects.toThrow(/permission denied/i);
  });
});
