import { describe, expect, it, vi } from 'vitest';
import { runSchemaCheck, type SchemaSession } from '../run-check';

function session(rows: Record<string, unknown>[]): SchemaSession & { close: ReturnType<typeof vi.fn> } {
  return { run: async () => ({ rows }), close: vi.fn(async () => {}) };
}

const ALL_PAPERS = ['id', 'teacher_id', 'exam_id', 'year', 'month', 'label', 'pdf_questions_path', 'pdf_solutions_path', 'status', 'archived_at'];

describe('runSchemaCheck', () => {
  it('with DATABASE_URL set, checks that database and never the local one', async () => {
    const real = session([]);
    const local = vi.fn();
    const connect = vi.fn(async () => real);
    const result = await runSchemaCheck({ DATABASE_URL: 'postgres://x' }, { connect, local });
    expect(connect).toHaveBeenCalledWith('postgres://x');
    expect(local).not.toHaveBeenCalled();
    expect(real.close).toHaveBeenCalled();
    expect(result.exitCode).toBe(1);
  });

  it('exits 1 and names each missing table and column', async () => {
    const rows = ALL_PAPERS.filter((c) => c !== 'archived_at').map((c) => ({ table_name: 'papers', column_name: c }));
    const result = await runSchemaCheck(
      { DATABASE_URL: 'postgres://x' },
      { connect: async () => session(rows), local: vi.fn() },
    );
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('papers.archived_at');
    expect(result.output).toContain('MISSING TABLE  batches');
  });

  it('without DATABASE_URL, checks the migration files and says so', async () => {
    const rows = ['batches', 'mock_sets', 'mock_tests', 'papers'].flatMap((t) =>
      ['id', 'teacher_id', 'exam_id', 'name', 'join_code', 'title', 'price_inr', 'status', 'set_id', 'position', 'duration_min', 'is_free_sample', 'year', 'month', 'label', 'pdf_questions_path', 'pdf_solutions_path', 'archived_at'].map((c) => ({ table_name: t, column_name: c })),
    );
    const local = vi.fn(async () => session(rows));
    const result = await runSchemaCheck({}, { connect: vi.fn(), local });
    expect(local).toHaveBeenCalled();
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('migration files');
  });

  it('a connection error is exit 1 with the reason, not an all-clear', async () => {
    const result = await runSchemaCheck(
      { DATABASE_URL: 'postgres://x' },
      { connect: async () => { throw new Error('ECONNREFUSED'); }, local: vi.fn() },
    );
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('ECONNREFUSED');
  });

  it('never prints the connection string', async () => {
    const result = await runSchemaCheck(
      { DATABASE_URL: 'postgres://user:secretpw@host/db' },
      { connect: async () => { throw new Error('boom'); }, local: vi.fn() },
    );
    expect(result.output).not.toContain('secretpw');
  });
});
