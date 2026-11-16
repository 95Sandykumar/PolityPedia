/**
 * The facts a student reads before paying (issue 62-prepay-card-and-my-purchases).
 *
 * `accessUntil()` is a COPY of the SQL in `grant_purchase()` (0027, 0034), so
 * the date on the card is the date the grant will write. The PGlite test in
 * `test/set-facts.test.ts` runs the real grant and compares the two.
 */
import { describe, expect, it } from 'vitest';
import { dictionary } from '@/lib/i18n';
import {
  accessUntil,
  buildSetFacts,
  factRows,
  REFUND_SUPPORT_KEY,
  SUPPORT_HREF,
} from '../types';

const NOW = new Date('2026-11-16T10:00:00.000Z');

describe('accessUntil, the grant rule (X2)', () => {
  it('is the teacher\'s next exam date plus 30 days', () => {
    expect(accessUntil('2027-03-01', NOW)).toBe('2027-03-31T00:00:00.000Z');
  });

  it('falls back to 12 months from now when no date is set', () => {
    expect(accessUntil(null, NOW)).toBe('2027-11-16T10:00:00.000Z');
  });

  it('treats a date whose 30 days are already over as no date', () => {
    // 2026-10-01 + 30 = 2026-10-31, before today.
    expect(accessUntil('2026-10-01', NOW)).toBe('2027-11-16T10:00:00.000Z');
  });

  it('treats a date whose 30 days end today as no date, like `> current_date`', () => {
    // 2026-10-17 + 30 = 2026-11-16, which is today, and the SQL says strictly after.
    expect(accessUntil('2026-10-17', NOW)).toBe('2027-11-16T10:00:00.000Z');
  });

  it('keeps a date whose 30 days end tomorrow', () => {
    expect(accessUntil('2026-10-18', NOW)).toBe('2026-11-17T00:00:00.000Z');
  });

  it('clamps 29 February like Postgres does for + interval 12 months', () => {
    expect(accessUntil(null, new Date('2028-02-29T08:00:00.000Z'))).toBe('2029-02-28T08:00:00.000Z');
  });

  it('reads an unusable date as no date, never a crash', () => {
    expect(accessUntil('not a date', NOW)).toBe('2027-11-16T10:00:00.000Z');
  });
});

describe('buildSetFacts', () => {
  const base = {
    setId: 'set-1',
    priceInr: 349,
    durations: [60, 60, 120],
    questionCount: 300,
    exam: { marksCorrect: 4, marksWrong: -1, markingUnverified: false },
    nextExamDate: '2027-03-01',
    now: NOW,
  };

  it('counts tests, spans minutes and carries the price as is', () => {
    const facts = buildSetFacts(base);
    expect(facts.testCount).toBe(3);
    expect(facts.minutes).toEqual({ min: 60, max: 120 });
    expect(facts.questionCount).toBe(300);
    expect(facts.priceInr).toBe(349);
    expect(facts.accessUntil).toBe('2027-03-31T00:00:00.000Z');
  });

  it('has no minutes when the set has no tests', () => {
    expect(buildSetFacts({ ...base, durations: [] }).minutes).toBeNull();
  });

  it('says the marking is unknown when the exam has none, instead of inventing one', () => {
    const facts = buildSetFacts({
      ...base,
      exam: { marksCorrect: null, marksWrong: null, markingUnverified: false },
    });
    expect(facts.marking).toBeNull();
  });
});

describe('factRows', () => {
  const facts = buildSetFacts({
    setId: 'set-1',
    priceInr: 349,
    durations: [60, 60, 120],
    questionCount: 300,
    exam: { marksCorrect: 4, marksWrong: -1, markingUnverified: false },
    nextExamDate: '2027-03-01',
    now: NOW,
  });

  it('lists tests, questions, minutes, marking, access until and the price', () => {
    const rows = factRows(facts, 'en');
    expect(rows.map((row) => row.label)).toEqual([
      'Tests',
      'Questions in all',
      'Minutes per test',
      'Marking',
      'Access until',
      'Price charged (before any coupon)',
    ]);
    expect(rows.map((row) => row.value)).toEqual([
      '3',
      '300',
      '60 to 120',
      '+4 marks for a right answer, -1 mark for a wrong answer',
      '31 Mar 2027',
      'Rs 349',
    ]);
  });

  it('shows one number when every test has the same length', () => {
    const same = buildSetFacts({
      setId: 's',
      priceInr: 299,
      durations: [90, 90],
      questionCount: 20,
      exam: null,
      nextExamDate: null,
      now: NOW,
    });
    expect(factRows(same, 'en').find((row) => row.id === 'minutes')?.value).toBe('90');
  });

  it('never claims a marking scheme that is not published', () => {
    const none = buildSetFacts({
      setId: 's',
      priceInr: 299,
      durations: [60],
      questionCount: 10,
      exam: { marksCorrect: null, marksWrong: null, markingUnverified: false },
      nextExamDate: null,
      now: NOW,
    });
    expect(factRows(none, 'en').find((row) => row.id === 'marking')?.value).toBe(
      'Not published yet',
    );
  });

  it('flags a marking scheme that is not confirmed', () => {
    const unverified = buildSetFacts({
      setId: 's',
      priceInr: 299,
      durations: [60],
      questionCount: 10,
      exam: { marksCorrect: 1, marksWrong: -0.33, markingUnverified: true },
      nextExamDate: null,
      now: NOW,
    });
    expect(factRows(unverified, 'en').find((row) => row.id === 'marking')?.value).toContain(
      '(not confirmed yet)',
    );
  });

  it('leaves the question row out when the count is simply not known', () => {
    const unknown = { ...facts, questionCount: null };
    expect(factRows(unknown, 'en').some((row) => row.id === 'questions')).toBe(false);
  });

  it('says the count is unavailable, with no number, when the count read FAILED', () => {
    const failed = { ...facts, questionCount: null, questionCountFailed: true };
    const en = factRows(failed, 'en').find((row) => row.id === 'questions');
    expect(en?.value).toBe('Question count unavailable');
    expect(en?.value).not.toMatch(/\d/);
    expect(factRows(failed, 'hi').find((row) => row.id === 'questions')?.value).toBe(
      'प्रश्नों की गिनती अभी उपलब्ध नहीं',
    );
  });

  it('writes both languages, one line each, in `both` mode', () => {
    const rows = factRows(facts, 'both');
    expect(rows[0].label).toBe('Tests / टेस्ट');
    expect(rows.find((row) => row.id === 'price')?.value).toBe('Rs 349 / ₹349');
    expect(rows.find((row) => row.id === 'minutes')?.value).toBe('60 to 120 / 60 से 120');
  });

  it('never writes "GST" or "incl" anywhere in its text (design constraint A)', () => {
    const text = JSON.stringify([factRows(facts, 'en'), factRows(facts, 'hi')]);
    expect(text).not.toMatch(/gst|incl/i);
  });
});

describe('the refund and support line', () => {
  it('reads from ONE dictionary key, in both languages', () => {
    expect(REFUND_SUPPORT_KEY).toBe('support.refund');
    expect(dictionary.en[REFUND_SUPPORT_KEY]).toBe(
      'Refund policy: coming soon. Support: set by PolityPedia.',
    );
    expect(dictionary.hi[REFUND_SUPPORT_KEY].length).toBeGreaterThan(0);
  });

  it('has no support link until H8 supplies one', () => {
    expect(SUPPORT_HREF).toBeNull();
  });
});
