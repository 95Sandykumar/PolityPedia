import { describe, expect, it } from 'vitest';
import { createSupabasePapersClient } from '@/lib/papers/supabase-papers-client';
import { REQUIRED_COLUMNS, selectList } from '../required-columns';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
};

describe('required columns (issue 55)', () => {
  it('lists archived_at for every table 0041 gave one', () => {
    for (const table of ['batches', 'mock_sets', 'mock_tests', 'papers'] as const) {
      expect(REQUIRED_COLUMNS[table]).toContain('archived_at');
    }
  });

  it('selectList joins the columns with commas, in order', () => {
    expect(selectList('batches')).toBe('id,teacher_id,name,join_code,archived_at');
  });

  it('the papers reader selects exactly the listed columns', async () => {
    const urls: string[] = [];
    const client = createSupabasePapersClient({
      accessToken: 'token',
      userId: '44444444-4444-4444-8444-444444444444',
      env: ENV,
      fetchImpl: (async (input: RequestInfo | URL) => {
        urls.push(String(input));
        return new Response('[]', { status: 200 });
      }) as typeof fetch,
    });
    await client.listLiveForTeacher('44444444-4444-4444-8444-444444444444');
    expect(urls[0]).toContain(`select=${selectList('papers')}`);
  });
});
