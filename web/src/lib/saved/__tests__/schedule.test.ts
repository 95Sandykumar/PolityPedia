import { describe, expect, it } from 'vitest';
import { countDue, isDue, nextSchedule, sortDueFirst } from '../schedule';

/** An instant given as India wall-clock time (+05:30), so the cases read like a day in Delhi. */
function ist(iso: string): Date {
  return new Date(iso + '+05:30');
}

describe('nextSchedule (issue 74)', () => {
  const monday = ist('2026-11-16T10:00:00');

  it('a first wrong answer is due the next India day, interval 1', () => {
    const next = nextSchedule(null, false, monday);
    expect(next).toEqual({
      intervalDays: 1,
      repetitions: 0,
      dueAt: ist('2026-11-17T00:00:00').toISOString(),
    });
  });

  it('a wrong answer at 11:59 pm India time is still due the next India midnight', () => {
    const next = nextSchedule(null, false, ist('2026-11-16T23:59:00'));
    expect(next.dueAt).toBe(ist('2026-11-17T00:00:00').toISOString());
  });

  it('a wrong answer at 12:01 am India time is due the day after, a full day on', () => {
    const next = nextSchedule(null, false, ist('2026-11-17T00:01:00'));
    expect(next.dueAt).toBe(ist('2026-11-18T00:00:00').toISOString());
  });

  it('the first correct answer moves 1 day to 3 days', () => {
    const next = nextSchedule({ intervalDays: 1, repetitions: 0 }, true, monday);
    expect(next.intervalDays).toBe(3);
    expect(next.repetitions).toBe(1);
    expect(next.dueAt).toBe(ist('2026-11-19T00:00:00').toISOString());
  });

  it('the second correct answer moves 3 days to 7 days', () => {
    const next = nextSchedule({ intervalDays: 3, repetitions: 1 }, true, monday);
    expect(next.intervalDays).toBe(7);
    expect(next.repetitions).toBe(2);
    expect(next.dueAt).toBe(ist('2026-11-23T00:00:00').toISOString());
  });

  it('a third correct answer stays at 7 days and still counts', () => {
    const next = nextSchedule({ intervalDays: 7, repetitions: 2 }, true, monday);
    expect(next.intervalDays).toBe(7);
    expect(next.repetitions).toBe(3);
  });

  it('a wrong answer resets any interval to 1 day and 0 repetitions', () => {
    for (const intervalDays of [1, 3, 7]) {
      const next = nextSchedule({ intervalDays, repetitions: 5 }, false, monday);
      expect(next.intervalDays).toBe(1);
      expect(next.repetitions).toBe(0);
    }
  });

  it('chains: wrong, right, right, right, wrong', () => {
    let state = nextSchedule(null, false, monday);
    expect(state.intervalDays).toBe(1);
    state = nextSchedule(state, true, monday);
    expect(state.intervalDays).toBe(3);
    state = nextSchedule(state, true, monday);
    expect(state.intervalDays).toBe(7);
    state = nextSchedule(state, true, monday);
    expect(state.intervalDays).toBe(7);
    state = nextSchedule(state, false, monday);
    expect(state).toMatchObject({ intervalDays: 1, repetitions: 0 });
  });

  it('a long gap does not skip a step: answered right a month late is still 1 to 3', () => {
    const late = ist('2026-12-20T09:00:00');
    const next = nextSchedule({ intervalDays: 1, repetitions: 0 }, true, late);
    expect(next.intervalDays).toBe(3);
    expect(next.dueAt).toBe(ist('2026-12-23T00:00:00').toISOString());
  });

  it('an interval that is not on the ladder is treated as the first step', () => {
    const next = nextSchedule({ intervalDays: 2, repetitions: 0 }, true, monday);
    expect(next.intervalDays).toBe(3);
  });

  it('does not change its inputs', () => {
    const prev = { intervalDays: 3, repetitions: 1 };
    nextSchedule(prev, true, monday);
    expect(prev).toEqual({ intervalDays: 3, repetitions: 1 });
  });
});

describe('isDue and countDue (issue 74)', () => {
  const now = ist('2026-11-17T09:00:00');

  it('is due once the India midnight has passed', () => {
    expect(isDue(ist('2026-11-17T00:00:00').toISOString(), now)).toBe(true);
    expect(isDue(ist('2026-11-16T00:00:00').toISOString(), now)).toBe(true);
  });

  it('is not due tomorrow, even at 11:59 pm tonight', () => {
    expect(isDue(ist('2026-11-18T00:00:00').toISOString(), ist('2026-11-17T23:59:00'))).toBe(false);
  });

  it('is not due with no date, and not due for garbage', () => {
    expect(isDue(null, now)).toBe(false);
    expect(isDue('not a date', now)).toBe(false);
  });

  it('counts only wrong rows that are due', () => {
    const rows = [
      { tag: 'wrong' as const, dueAt: ist('2026-11-16T00:00:00').toISOString() },
      { tag: 'wrong' as const, dueAt: ist('2026-11-20T00:00:00').toISOString() },
      { tag: 'marked' as const, dueAt: ist('2026-11-16T00:00:00').toISOString() },
      { tag: 'wrong' as const, dueAt: null },
    ];
    expect(countDue(rows, now)).toBe(1);
  });
});

describe('sortDueFirst (issue 74)', () => {
  const now = ist('2026-11-17T09:00:00');
  const row = (id: string, tag: 'wrong' | 'marked', dueAt: string | null) => ({
    id,
    tag,
    dueAt: dueAt === null ? null : ist(dueAt).toISOString(),
  });

  it('puts due rows first, the longest overdue first, and keeps the rest in order', () => {
    const rows = [
      row('later', 'wrong', '2026-11-20T00:00:00'),
      row('marked', 'marked', null),
      row('due-new', 'wrong', '2026-11-17T00:00:00'),
      row('due-old', 'wrong', '2026-11-15T00:00:00'),
      row('plain', 'wrong', null),
    ];
    expect(sortDueFirst(rows, now).map((r) => r.id)).toEqual([
      'due-old',
      'due-new',
      'later',
      'marked',
      'plain',
    ]);
  });

  it('returns a new array and leaves the input alone', () => {
    const rows = [row('a', 'wrong', null), row('b', 'wrong', '2026-11-15T00:00:00')];
    const sorted = sortDueFirst(rows, now);
    expect(sorted).not.toBe(rows);
    expect(rows.map((r) => r.id)).toEqual(['a', 'b']);
  });
});
