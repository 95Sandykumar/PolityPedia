/**
 * The pre-pay facts and My purchases, on a real Postgres
 * (issue 62-prepay-card-and-my-purchases, migration 0062).
 *
 * Five things are proved here, and each one is a promise the card makes to a
 * student who is about to pay:
 *
 *  1. THE QUESTION COUNT. A student who has not paid cannot read a single
 *     question (0016), yet the card says how many the set holds. The count
 *     comes from `mock_set_question_counts()` and returns a number only.
 *  2. "ACCESS UNTIL" IS WHAT THE GRANT WRITES. The card's date comes from
 *     `accessUntil()` in TypeScript, a copy of `grant_purchase()`. This runs
 *     the REAL grant and compares, so the copy cannot drift quietly.
 *  3. THE PRICE EQUALS THE SERVER QUOTE. `start_set_purchase()` quotes the
 *     amount; the card shows `mock_sets.price_inr`. They are the same number.
 *  4. MY PURCHASES IS OWN ROWS ONLY. RLS, evaluated for real.
 *  5. NO LEAK. A draft or archived set, and an unapproved teacher's set, have
 *     no count row at all.
 *
 * Seed with `db.admin` (bypasses RLS), assert with `db.asUser`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { accessUntil } from '@/lib/set-facts/types';
import { createTestDb, type TestDb } from './db';

let db: TestDb;
let teacher: string;
let student: string;
let other: string;
let stranger: string;

/** UGC NET, from the 0004 seed. */
const NET = 'a4000001-0000-4000-8000-000000000001';
const OPTIONS = JSON.stringify(['Lok Sabha', 'Rajya Sabha', 'Both', 'Neither']);

let setId: string;

async function insertSet(
  owner: string,
  values: { status?: string; price?: number; title?: string } = {},
): Promise<string> {
  const res = await db.admin.query<{ id: string }>(
    `insert into public.mock_sets (teacher_id, exam_id, title, price_inr, status)
     values ($1, $2, $3, $4, $5)
     returning id`,
    [owner, NET, values.title ?? 'Full length set 1', values.price ?? 349, values.status ?? 'live'],
  );
  return res.rows[0].id;
}

async function insertTest(forSet: string, position: number, archived = false): Promise<string> {
  const res = await db.admin.query<{ id: string }>(
    `insert into public.mock_tests (set_id, title, position, duration_min)
     values ($1, $2, $3, 90)
     returning id`,
    [forSet, 'Test ' + position, position],
  );
  if (archived) {
    // The guard trigger only lets the SECURITY DEFINER functions move this
    // column, so the seed turns it off for one statement.
    await db.admin.query('alter table public.mock_tests disable trigger user');
    await db.admin.query('update public.mock_tests set archived_at = now() where id = $1', [
      res.rows[0].id,
    ]);
    await db.admin.query('alter table public.mock_tests enable trigger user');
  }
  return res.rows[0].id;
}

async function insertQuestions(owner: string, testId: string, howMany: number, status = 'live') {
  for (let number = 1; number <= howMany; number += 1) {
    await db.admin.query(
      `insert into public.questions
         (teacher_id, paper_id, test_id, number, stem, options, correct_idx, checked, status)
       values ($1, null, $2, $3, 'Which house is the Council of States?', $4::jsonb, 1, true, $5)`,
      [owner, testId, number, OPTIONS, status],
    );
  }
}

async function countsFor(user: string, ids: string[]) {
  return db.asUser(user, async (sql) => {
    const res = await sql.query<{ set_id: string; question_count: number }>(
      'select * from public.mock_set_question_counts($1::uuid[])',
      [ids],
    );
    return res.rows;
  });
}

beforeAll(async () => {
  db = await createTestDb();
  teacher = await db.createUser();
  stranger = await db.createUser();
  student = await db.createUser();
  other = await db.createUser();

  await db.admin.query(
    `insert into public.teachers (user_id, identity_mode, alias, status, revenue_share_pct)
     values ($1, 'alias', 'Polity Guru', 'approved', 50),
            ($2, 'alias', 'Waiting Guru', 'pending', 50)`,
    [teacher, stranger],
  );
});

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  // The ledger points at purchases, so it goes first.
  await db.admin.query('delete from public.teacher_ledger');
  await db.admin.query('delete from public.purchases');
  await db.admin.query('delete from public.set_access');
  await db.admin.query('delete from public.teacher_exams');
  await db.admin.query('delete from public.mock_sets');
  setId = await insertSet(teacher);
});

describe('mock_set_question_counts()', () => {
  it('tells a student who has not paid how many live questions the set holds', async () => {
    const one = await insertTest(setId, 1);
    const two = await insertTest(setId, 2);
    await insertQuestions(teacher, one, 3);
    await insertQuestions(teacher, two, 2);

    // The paywall really does hide the rows from this student...
    const readable = await db.asUser(student, async (sql) => {
      const res = await sql.query<{ n: number }>(
        'select count(*)::int as n from public.questions where test_id = $1',
        [two],
      );
      return res.rows[0].n;
    });
    expect(readable).toBe(0);

    // ...and the count still says how many there are.
    expect(await countsFor(student, [setId])).toEqual([{ set_id: setId, question_count: 5 }]);
  });

  it('does not count draft questions or the questions of an archived test', async () => {
    const one = await insertTest(setId, 1);
    const gone = await insertTest(setId, 2, true);
    await insertQuestions(teacher, one, 2);
    await insertQuestions(teacher, gone, 4);

    const draft = await insertTest(setId, 3);
    await insertQuestions(teacher, draft, 6, 'draft');

    expect(await countsFor(student, [setId])).toEqual([{ set_id: setId, question_count: 2 }]);
  });

  it('answers 0 for a live set whose tests have no questions yet', async () => {
    await insertTest(setId, 1);
    expect(await countsFor(student, [setId])).toEqual([{ set_id: setId, question_count: 0 }]);
  });

  it('returns no row for a draft set, so unfinished work stays private', async () => {
    const draft = await insertSet(teacher, { status: 'draft', title: 'Draft set' });
    expect(await countsFor(student, [draft])).toEqual([]);
  });

  it('returns no row for a set of a teacher who is not approved', async () => {
    const hidden = await insertSet(stranger, { title: 'Not approved yet' });
    expect(await countsFor(student, [hidden])).toEqual([]);
  });

  it('returns no row for an archived set', async () => {
    await db.admin.query('alter table public.mock_sets disable trigger user');
    await db.admin.query('update public.mock_sets set archived_at = now() where id = $1', [setId]);
    await db.admin.query('alter table public.mock_sets enable trigger user');
    expect(await countsFor(student, [setId])).toEqual([]);
  });

  it('is not callable by a signed-out visitor', async () => {
    await expect(
      db.asAnon(async (sql) => {
        await sql.query('select * from public.mock_set_question_counts($1::uuid[])', [[setId]]);
      }),
    ).rejects.toThrow();
  });

  it('looks at no more than 50 sets in one call', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 52; i += 1) {
      ids.push(await insertSet(teacher, { title: 'Set ' + i }));
    }
    const rows = await countsFor(student, ids);
    expect(rows).toHaveLength(50);
  });
});

describe('"access until" on the card is what the grant writes', () => {
  async function buyAndGrant(): Promise<Date> {
    const started = await db.asUser(student, async (sql) => {
      const res = await sql.query<{ purchase_id: string }>(
        'select * from public.start_set_purchase($1, $2)',
        [setId, null],
      );
      return res.rows[0];
    });
    const order = 'order_test_' + Math.random().toString(36).slice(2, 10);
    await db.asUser(student, (sql) =>
      sql.query('select public.attach_order_id($1, $2)', [started.purchase_id, order]),
    );
    await db.admin.query('select public.grant_purchase($1, $2, $3, $4)', [
      order,
      '6.98',
      34_900,
      'INR',
    ]);
    const row = await db.admin.query<{ valid_until: string | Date }>(
      'select valid_until from public.set_access where user_id = $1 and set_id = $2',
      [student, setId],
    );
    return new Date(row.rows[0].valid_until);
  }

  it('uses the teacher\'s next exam date plus 30 days when it is in the future', async () => {
    const future = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
    await db.admin.query(
      `insert into public.teacher_exams (teacher_id, exam_id, next_exam_date) values ($1, $2, $3)`,
      [teacher, NET, future],
    );

    const written = await buyAndGrant();
    expect(written.toISOString()).toBe(accessUntil(future, new Date()));
  });

  it('uses 12 months from now when the teacher set no date', async () => {
    const before = new Date();
    const written = await buyAndGrant();
    const shown = new Date(accessUntil(null, before));
    // The grant runs a moment after `before`, so allow a minute either way.
    expect(Math.abs(written.getTime() - shown.getTime())).toBeLessThan(60_000);
  });

  it('uses 12 months from now when the date is stale', async () => {
    const stale = new Date(Date.now() - 200 * 86_400_000).toISOString().slice(0, 10);
    await db.admin.query(
      `insert into public.teacher_exams (teacher_id, exam_id, next_exam_date) values ($1, $2, $3)`,
      [teacher, NET, stale],
    );
    const before = new Date();
    const written = await buyAndGrant();
    const shown = new Date(accessUntil(stale, before));
    expect(Math.abs(written.getTime() - shown.getTime())).toBeLessThan(60_000);
  });
});

describe('the price on the card is the server quote', () => {
  it('start_set_purchase() quotes exactly mock_sets.price_inr when there is no coupon', async () => {
    for (const price of [299, 349, 399]) {
      await db.admin.query('delete from public.purchases');
      await db.admin.query('update public.mock_sets set price_inr = $1 where id = $2', [
        price,
        setId,
      ]);

      const shown = await db.asUser(student, async (sql) => {
        const res = await sql.query<{ price_inr: number }>(
          'select price_inr from public.mock_sets where id = $1',
          [setId],
        );
        return res.rows[0].price_inr;
      });
      const quoted = await db.asUser(student, async (sql) => {
        const res = await sql.query<{ amount_inr: number }>(
          'select * from public.start_set_purchase($1, $2)',
          [setId, null],
        );
        return res.rows[0].amount_inr;
      });

      expect(shown).toBe(price);
      expect(quoted).toBe(shown);
    }
  });
});

describe('My purchases reads own rows only (RLS)', () => {
  it('shows a student their own paid and refunded rows and nobody else\'s', async () => {
    const second = await insertSet(teacher, { title: 'Full length set 2' });
    await db.admin.query(
      `insert into public.purchases (user_id, set_id, razorpay_order_id, amount_inr, status)
       values ($1, $2, 'order_mine_1', 349, 'paid'),
              ($1, $3, 'order_mine_2', 349, 'refunded'),
              ($4, $2, 'order_theirs_1', 349, 'paid')`,
      [student, setId, second, other],
    );

    const mine = await db.asUser(student, async (sql) => {
      const res = await sql.query<{ razorpay_order_id: string }>(
        'select razorpay_order_id from public.purchases order by razorpay_order_id',
      );
      return res.rows.map((row) => row.razorpay_order_id);
    });
    expect(mine).toEqual(['order_mine_1', 'order_mine_2']);

    const theirs = await db.asUser(other, async (sql) => {
      const res = await sql.query<{ razorpay_order_id: string }>(
        'select razorpay_order_id from public.purchases',
      );
      return res.rows.map((row) => row.razorpay_order_id);
    });
    expect(theirs).toEqual(['order_theirs_1']);
  });

  it('shows a student only their own set_access rows (the "access until" column)', async () => {
    await db.admin.query(
      `insert into public.set_access (user_id, set_id, source, valid_until)
       values ($1, $3, 'purchase', now() + interval '200 days'),
              ($2, $3, 'purchase', now() + interval '300 days')`,
      [student, other, setId],
    );
    const rows = await db.asUser(student, async (sql) => {
      const res = await sql.query<{ user_id: string }>('select user_id from public.set_access');
      return res.rows;
    });
    expect(rows).toEqual([{ user_id: student }]);
  });
});
