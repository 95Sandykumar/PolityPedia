/**
 * Student display name: schema and owner-only name read
 * (issue 79a-display-name-schema, slice 1 of 3 of ticket 79).
 *
 * persona-3 gap 8 and step 17: the teacher's batch report shows a short user
 * id, because the app never collects a name. 0002 already has a
 * `profiles.display_name` column, and that is ALL it has: any length, any
 * padding, and no way at all for a teacher to read it. A teacher reading the
 * roll through `batch_members` gets uuids.
 *
 * This slice fixes exactly two things and nothing else:
 *
 *   1. the COLUMN becomes a name: trimmed on write, 2 to 40 characters when
 *      set, still null when a student never gave one;
 *   2. ONE owner-rights view, `batch_member_names`, lets a teacher read the
 *      names of the members of their OWN batches, and nobody else read any
 *      name at all.
 *
 * The privacy rule this file proves (design constraint of the ticket): the
 * name is NEVER shown to another student. `profiles` keeps its 0002 policy
 * (own row only), so the view is the only other door, and the view's filter is
 * `b.teacher_id = auth.uid()`. A student is nobody's `batches.teacher_id`, so
 * the view is empty for them, including for their own name.
 *
 * Seed with `db.admin` (bypasses RLS), assert with `db.asUser` (Postgres
 * evaluates every policy and the view's rights for real).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './db';

let db: TestDb;

/** Approved teacher. Owns batch A. */
let teacherA: string;
/** A second approved teacher, so "my batch" can be told from "a batch". */
let teacherB: string;
/** Two students in batch A. One has a name, one never set one. */
let named: string;
let nameless: string;
/** A student in teacher B's batch only. */
let outsider: string;

let batchA: string;
let batchB: string;

interface NameRow {
  batch_id: string;
  user_id: string;
  display_name: string | null;
}

/** A batch, made the way the teacher screen makes one: through RLS. */
function createBatch(teacher: string, name: string): Promise<{ id: string; code: string }> {
  return db.asUser(teacher, async (sql) => {
    const res = await sql.query<{ id: string; join_code: string }>(
      `insert into public.batches (teacher_id, name)
       values ($1, $2)
       returning id, join_code`,
      [teacher, name],
    );
    return { id: res.rows[0].id, code: res.rows[0].join_code };
  });
}

function join(userId: string, code: string): Promise<void> {
  return db.asUser(userId, async (sql) => {
    await sql.query('select public.join_batch($1)', [code]);
  });
}

/** The student edits their own name, exactly as 79b's Me screen will. */
function setOwnName(userId: string, value: string | null): Promise<void> {
  return db.asUser(userId, async (sql) => {
    await sql.query('update public.profiles set display_name = $1 where id = $2', [value, userId]);
  });
}

function storedName(userId: string): Promise<string | null> {
  return db.admin
    .query<{ display_name: string | null }>(
      'select display_name from public.profiles where id = $1',
      [userId],
    )
    .then((res) => res.rows[0].display_name);
}

/** The names of one batch, as that caller may read them. */
function readNames(caller: string, batchId: string): Promise<NameRow[]> {
  return db.asUser(caller, async (sql) => {
    const res = await sql.query<NameRow>(
      `select batch_id, user_id, display_name
       from public.batch_member_names
       where batch_id = $1
       order by user_id`,
      [batchId],
    );
    return res.rows;
  });
}

/** Every name row this caller may read, whichever batch it belongs to. */
function readAllNames(caller: string): Promise<NameRow[]> {
  return db.asUser(caller, async (sql) => {
    const res = await sql.query<NameRow>(
      'select batch_id, user_id, display_name from public.batch_member_names',
    );
    return res.rows;
  });
}

beforeAll(async () => {
  db = await createTestDb();

  teacherA = await db.createUser();
  teacherB = await db.createUser();
  named = await db.createUser();
  nameless = await db.createUser();
  outsider = await db.createUser();

  for (const teacher of [teacherA, teacherB]) {
    await db.admin.query(
      `insert into public.teachers (user_id, identity_mode, alias, status)
       values ($1, 'alias', 'Polity Guru', 'approved')`,
      [teacher],
    );
  }
});

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.admin.query('delete from public.batches');
  await db.admin.query('update public.profiles set display_name = null');

  const a = await createBatch(teacherA, 'Morning batch');
  const b = await createBatch(teacherB, 'Evening batch');
  batchA = a.id;
  batchB = b.id;

  await join(named, a.code);
  await join(nameless, a.code);
  await join(outsider, b.code);

  await setOwnName(named, 'Asha Kumari');
});

describe('profiles.display_name is a name, not free text', () => {
  it('allows a null name: a student who never gave one', async () => {
    expect(await storedName(nameless)).toBeNull();
  });

  it('accepts 2 characters (the shortest real name)', async () => {
    await setOwnName(named, 'Om');
    expect(await storedName(named)).toBe('Om');
  });

  it('accepts 40 characters (the longest)', async () => {
    const forty = 'A'.repeat(40);
    await setOwnName(named, forty);
    expect(await storedName(named)).toBe(forty);
  });

  it('refuses 1 character', async () => {
    await expect(setOwnName(named, 'A')).rejects.toThrow(/profiles_display_name_check/i);
    expect(await storedName(named)).toBe('Asha Kumari');
  });

  it('refuses 41 characters', async () => {
    await expect(setOwnName(named, 'A'.repeat(41))).rejects.toThrow(/profiles_display_name_check/i);
    expect(await storedName(named)).toBe('Asha Kumari');
  });

  it('trims the padding a phone keyboard adds', async () => {
    await setOwnName(named, '  Ravi Verma  ');
    expect(await storedName(named)).toBe('Ravi Verma');
  });

  it('treats an all-space name as clearing it', async () => {
    await setOwnName(named, '   ');
    expect(await storedName(named)).toBeNull();
  });

  it('refuses 1 character even when the rest is padding', async () => {
    await expect(setOwnName(named, '   A   ')).rejects.toThrow(/profiles_display_name_check/i);
  });

  it('lets a student set and then edit their own name', async () => {
    await setOwnName(named, 'Asha K');
    expect(await storedName(named)).toBe('Asha K');
    await setOwnName(named, null);
    expect(await storedName(named)).toBeNull();
  });

  it('never lets another student read a name through profiles', async () => {
    const rows = await db.asUser(nameless, async (sql) => {
      const res = await sql.query<{ display_name: string | null }>(
        'select display_name from public.profiles where id = $1',
        [named],
      );
      return res.rows;
    });
    expect(rows).toHaveLength(0);
  });
});

describe('batch_member_names: the batch owner, and nobody else', () => {
  it('shows the teacher the names of their own batch members', async () => {
    const rows = await readNames(teacherA, batchA);
    expect(rows).toHaveLength(2);
    const byUser = new Map(rows.map((row) => [row.user_id, row.display_name]));
    expect(byUser.get(named)).toBe('Asha Kumari');
    expect(rows.every((row) => row.batch_id === batchA)).toBe(true);
  });

  it('keeps a member who never gave a name, with a null name', async () => {
    const rows = await readNames(teacherA, batchA);
    const row = rows.find((candidate) => candidate.user_id === nameless);
    expect(row).toBeDefined();
    expect(row?.display_name).toBeNull();
  });

  it('shows teacher A nothing about the other teacher batch', async () => {
    expect(await readNames(teacherA, batchB)).toHaveLength(0);
    const all = await readAllNames(teacherA);
    expect(all.every((row) => row.batch_id === batchA)).toBe(true);
    expect(all.some((row) => row.user_id === outsider)).toBe(false);
  });

  it('shows teacher B nothing of batch A', async () => {
    expect(await readNames(teacherB, batchA)).toHaveLength(0);
  });

  it('shows a student nothing at all, not even their own name', async () => {
    expect(await readAllNames(named)).toHaveLength(0);
    expect(await readNames(named, batchA)).toHaveLength(0);
  });

  it('drops a student the teacher removed', async () => {
    await db.asUser(teacherA, async (sql) => {
      await sql.query('delete from public.batch_members where batch_id = $1 and user_id = $2', [
        batchA,
        named,
      ]);
    });
    const rows = await readNames(teacherA, batchA);
    expect(rows.map((row) => row.user_id)).toEqual([nameless]);
  });

  it('is unreadable by a visitor who is not signed in', async () => {
    await expect(
      db.asAnon(async (sql) => {
        await sql.query('select * from public.batch_member_names');
      }),
    ).rejects.toThrow(/permission denied/i);
  });
});
