/**
 * The schema guard against a real Postgres (issue 55-schema-guard-and-read-alerts).
 *
 * PGlite with every migration applied is "a database that matches the app".
 * Dropping `archived_at` from it is "the live database that never got 0041".
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkSchema, formatProblems } from '../src/lib/schema/check-schema';
import { REQUIRED_COLUMNS } from '../src/lib/schema/required-columns';
import { createTestDb, type TestDb } from './db';

let db: TestDb;
const run = (sql: string, params: unknown[]) => db.admin.query(sql, params);

beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

describe('check:schema', () => {
  it('passes against a database with every migration applied', async () => {
    expect(await checkSchema(run)).toEqual([]);
  });

  it('fails without the 0041 columns and names archived_at', async () => {
    const copy = await createTestDb();
    try {
      for (const table of ['mock_sets', 'mock_tests', 'papers', 'batches']) {
        await copy.admin.query(`alter table public.${table} drop column archived_at cascade`);
      }
      const problems = await checkSchema((sql, params) => copy.admin.query(sql, params));
      expect(problems).toContainEqual({ table: 'papers', column: 'archived_at' });
      expect(problems.map((p) => p.table).sort()).toEqual(
        ['batches', 'mock_sets', 'mock_tests', 'papers'],
      );
      const text = formatProblems(problems);
      expect(text).toContain('papers');
      expect(text).toContain('archived_at');
    } finally {
      await copy.close();
    }
  });

  it('names a missing table, not one line per column', async () => {
    const problems = await checkSchema(run, { no_such_table: ['id', 'name'] });
    expect(problems).toEqual([{ table: 'no_such_table', column: null }]);
    expect(formatProblems(problems)).toContain('no_such_table');
  });

  it('every listed column exists in the migrated database (typo guard)', async () => {
    expect(Object.keys(REQUIRED_COLUMNS).length).toBeGreaterThan(0);
    expect(await checkSchema(run, REQUIRED_COLUMNS)).toEqual([]);
  });

  it('only reads: no table changes while checking', async () => {
    const before = await db.admin.query(
      `select count(*)::int as n from information_schema.columns where table_schema = 'public'`,
    );
    await checkSchema(run);
    const after = await db.admin.query(
      `select count(*)::int as n from information_schema.columns where table_schema = 'public'`,
    );
    expect(after.rows).toEqual(before.rows);
  });
});
