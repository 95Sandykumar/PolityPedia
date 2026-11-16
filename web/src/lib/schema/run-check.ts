/**
 * `npm run check:schema`, minus the wiring (issue 55-schema-guard-and-read-alerts).
 *
 * With `DATABASE_URL` set it checks THAT database. Without it, it checks the
 * migration files, by applying them to an in-memory PGlite: that catches a
 * column the app selects but no migration creates. It never invents an
 * all-clear: a connection failure is exit 1 with the reason.
 *
 * The connection string is never printed (it holds a password). Both ways of
 * getting a session are injected, so tests run with no network.
 */
import { checkSchema, formatProblems, type SchemaQuery } from './check-schema';

export interface SchemaSession {
  run: SchemaQuery;
  close(): Promise<void>;
}

export interface SchemaCheckDeps {
  /** A session on a real Postgres. */
  connect(url: string): Promise<SchemaSession>;
  /** A session on PGlite with every migration applied. */
  local(): Promise<SchemaSession>;
}

export async function runSchemaCheck(
  env: Record<string, string | undefined>,
  deps: SchemaCheckDeps,
): Promise<{ exitCode: 0 | 1; output: string }> {
  const url = env.DATABASE_URL?.trim();
  const target = url ? 'the database in DATABASE_URL' : 'the migration files (no DATABASE_URL set)';

  let session: SchemaSession | null = null;
  try {
    session = url ? await deps.connect(url) : await deps.local();
    const problems = await checkSchema(session.run);
    return {
      exitCode: problems.length === 0 ? 0 : 1,
      output: `Checked ${target}.\n${formatProblems(problems)}`,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown error';
    return { exitCode: 1, output: `Could not check ${target}: ${reason}` };
  } finally {
    await session?.close().catch(() => {});
  }
}
