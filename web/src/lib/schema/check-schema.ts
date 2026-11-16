/**
 * The schema guard (issue 55-schema-guard-and-read-alerts).
 *
 * Compares `REQUIRED_COLUMNS` with what a database really has. It takes one
 * `run` function, so the same code runs against PGlite in tests and against a
 * real Postgres from `npm run check:schema`. It issues ONE read-only select on
 * `information_schema.columns` and never writes (design constraint).
 */
import { REQUIRED_COLUMNS } from './required-columns';

/** `column: null` means the whole table is missing. */
export interface SchemaProblem {
  table: string;
  column: string | null;
}

/** The slice of a Postgres client the guard needs: a parameterised select. */
export type SchemaQuery = (
  sql: string,
  params: unknown[],
) => Promise<{ rows: readonly unknown[] }>;

const COLUMNS_SQL = `
  select table_name, column_name
  from information_schema.columns
  where table_schema = 'public' and table_name = any($1::text[])
`;

/** Every table or column the app selects that the database lacks. */
export async function checkSchema(
  run: SchemaQuery,
  required: Record<string, readonly string[]> = REQUIRED_COLUMNS,
): Promise<SchemaProblem[]> {
  const tables = Object.keys(required);
  const { rows } = await run(COLUMNS_SQL, [tables]);

  const have = new Map<string, Set<string>>();
  for (const raw of rows) {
    const row = raw as Record<string, unknown>;
    const table = String(row.table_name);
    if (!have.has(table)) have.set(table, new Set());
    have.get(table)!.add(String(row.column_name));
  }

  const problems: SchemaProblem[] = [];
  for (const table of tables) {
    const columns = have.get(table);
    if (!columns) {
      problems.push({ table, column: null });
      continue;
    }
    for (const column of required[table]) {
      if (!columns.has(column)) problems.push({ table, column });
    }
  }
  return problems;
}

/** One line per problem, for the terminal. Empty list gives an all-clear. */
export function formatProblems(problems: readonly SchemaProblem[]): string {
  if (problems.length === 0) return 'Schema OK: every column the app selects exists.';
  const lines = problems.map((p) =>
    p.column === null
      ? `MISSING TABLE  ${p.table}`
      : `MISSING COLUMN ${p.table}.${p.column}`,
  );
  return ['Schema check FAILED:', ...lines].join('\n');
}
