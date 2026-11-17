/**
 * The free sample Home offers a new student (issue 68-free-test-card-and-mock-list-cleanup).
 *
 * Definition of done 1: the card links to "the first live free sample for the
 * student's exam". No free sample for that exam: no card.
 *
 * `fetch` is injected, so nothing here touches the network and no real key
 * exists in the suite (web/CLAUDE.md).
 */
import { describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@/lib/auth/types';
import { mapFreeSampleRows, readFreeSample } from '../free-sample';

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
};

const SESSION = { userId: 'u', accessToken: 'student.token' } as AuthSession;
const EXAM = '22222222-2222-4222-8222-222222222222';
const OTHER_EXAM = '33333333-3333-4333-8333-333333333333';
const TEACHER = '44444444-4444-4444-8444-444444444444';
const TEST_A = '55555555-5555-4555-8555-555555555555';
const TEST_B = '66666666-6666-4666-8666-666666666666';

function row(id: string, title = 'Test 1', teacher: string | null = TEACHER) {
  return { id, title, mock_sets: teacher === null ? null : { teacher_id: teacher } };
}

function answers(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

describe('mapFreeSampleRows', () => {
  it('takes the FIRST usable row', () => {
    expect(mapFreeSampleRows([row(TEST_A, 'First'), row(TEST_B, 'Second')])).toEqual({
      testId: TEST_A,
      teacherId: TEACHER,
      title: 'First',
    });
  });

  it('skips a row with no parent set or a bad id, and is null when none is usable', () => {
    expect(mapFreeSampleRows([row(TEST_A, 'x', null), row('not-a-uuid')])).toBeNull();
    expect(mapFreeSampleRows([])).toBeNull();
    expect(mapFreeSampleRows('nope')).toBeNull();
  });
});

describe('readFreeSample', () => {
  it('returns the first live free sample for the student exam', async () => {
    const fetchImpl = answers([row(TEST_A, 'Polity Test 1')]);

    const read = await readFreeSample(SESSION, [EXAM], { env: ENV, fetchImpl: fetchImpl as unknown as typeof fetch });

    expect(read).toEqual({
      ok: true,
      data: { testId: TEST_A, teacherId: TEACHER, title: 'Polity Test 1' },
    });
  });

  it('asks for live, unarchived free samples of the student exams only, in ONE request', async () => {
    const fetchImpl = answers([]);

    await readFreeSample(SESSION, [EXAM, OTHER_EXAM], {
      env: ENV,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const url = decodeURIComponent(String((fetchImpl.mock.calls[0] as unknown[])[0]));
    expect(url).toContain('/rest/v1/mock_tests?');
    expect(url).toContain('is_free_sample=eq.true');
    expect(url).toContain('archived_at=is.null');
    expect(url).toContain('mock_sets.status=eq.live');
    expect(url).toContain('mock_sets.archived_at=is.null');
    expect(url).toContain(`mock_sets.exam_id=in.(${EXAM},${OTHER_EXAM})`);
    expect(url).toContain('order=created_at.asc');
    expect(url).toContain('limit=1');
  });

  it('is OK and null when the exam has no free sample (no card)', async () => {
    const read = await readFreeSample(SESSION, [EXAM], {
      env: ENV,
      fetchImpl: answers([]) as unknown as typeof fetch,
    });

    expect(read).toEqual({ ok: true, data: null });
  });

  it('makes no request and is null when the student has no exam, or is signed out', async () => {
    const fetchImpl = answers([row(TEST_A)]);
    const options = { env: ENV, fetchImpl: fetchImpl as unknown as typeof fetch };

    expect(await readFreeSample(SESSION, [], options)).toEqual({ ok: true, data: null });
    expect(await readFreeSample(SESSION, ['not-a-uuid'], options)).toEqual({ ok: true, data: null });
    expect(await readFreeSample(null, [EXAM], options)).toEqual({ ok: true, data: null });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('a failed read is { ok: false }, never a quiet "no sample"', async () => {
    const read = await readFreeSample(SESSION, [EXAM], {
      env: ENV,
      fetchImpl: answers({ message: 'boom' }, 400) as unknown as typeof fetch,
    });

    expect(read).toEqual({ ok: false });
  });
});
