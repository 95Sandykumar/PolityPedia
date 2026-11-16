/**
 * `npm run check:schema` (issue 55-schema-guard-and-read-alerts).
 *
 * Compares the columns the app selects (`src/lib/schema/required-columns.ts`)
 * with a database, and exits 1 naming each missing table and column.
 *
 *   npm run check:schema                                  the migration files, on PGlite
 *   DATABASE_URL=postgres://... npm run check:schema      a real database
 *
 * READ-ONLY: one select on `information_schema.columns`. Run it against the
 * live database only when Boss says so. `DATABASE_URL` is read here, in the
 * entry point, never at import time (web/CLAUDE.md).
 */
import { runSchemaCheck, type SchemaSession } from '@/lib/schema/run-check';
import { loadLocalEnv } from './load-local-env';

async function connect(url: string): Promise<SchemaSession> {
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return {
    run: (sql, params) => client.query(sql, params),
    close: () => client.end(),
  };
}

async function local(): Promise<SchemaSession> {
  const { createTestDb } = await import('../test/db');
  const db = await createTestDb();
  return {
    run: (sql, params) => db.admin.query(sql, params) as Promise<{ rows: Record<string, unknown>[] }>,
    close: () => db.close(),
  };
}

loadLocalEnv();
const result = await runSchemaCheck(process.env, { connect, local });
console.log(result.output);
process.exitCode = result.exitCode;
