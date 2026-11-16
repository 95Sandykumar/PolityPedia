/**
 * The facts a student reads before paying (issue 62-prepay-card-and-my-purchases).
 *
 * Definition of done 1 and 2, read off the screen:
 *
 *  * the card shows tests, questions in all, minutes per test, marking,
 *    "access until" and the price charged,
 *  * "Refund and support" reads from the one placeholder constant.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SetFactsCard } from '../set-facts-card';
import { buildSetFacts } from '@/lib/set-facts/types';

const FACTS = buildSetFacts({
  setId: 'set-1',
  priceInr: 349,
  durations: [60, 60, 120],
  questionCount: 300,
  exam: { marksCorrect: 4, marksWrong: -1, markingUnverified: false },
  nextExamDate: '2027-03-01',
  now: new Date('2026-11-16T10:00:00.000Z'),
});

function value(label: string): string {
  const term = screen.getByText(label);
  const row = term.closest('div');
  return within(row as HTMLElement).getByRole('definition').textContent ?? '';
}

describe('SetFactsCard', () => {
  it('shows every fact before paying', () => {
    render(<SetFactsCard facts={FACTS} priceInr={349} failed={false} mode="en" />);

    expect(screen.getByRole('heading', { name: 'Before you pay' })).toBeInTheDocument();
    expect(value('Tests')).toBe('3');
    expect(value('Questions in all')).toBe('300');
    expect(value('Minutes per test')).toBe('60 to 120');
    expect(value('Marking')).toBe('+4 marks for a right answer, -1 mark for a wrong answer');
    expect(value('Access until')).toBe('31 Mar 2027');
    expect(value('Price charged (before any coupon)')).toBe('Rs 349');
  });

  it('shows the price the Unlock button shows, even if the facts were read a moment earlier', () => {
    render(<SetFactsCard facts={{ ...FACTS, priceInr: 299 }} priceInr={349} failed={false} mode="en" />);
    expect(value('Price charged (before any coupon)')).toBe('Rs 349');
  });

  it('reads the refund and support line from the one placeholder constant', () => {
    render(<SetFactsCard facts={FACTS} priceInr={349} failed={false} mode="en" />);
    expect(
      screen.getByText('Refund policy: coming soon. Support: set by PolityPedia.'),
    ).toBeInTheDocument();
  });

  it('never says GST or "incl" (design constraint A)', () => {
    const { container } = render(
      <SetFactsCard facts={FACTS} priceInr={349} failed={false} mode="both" />,
    );
    expect(container.textContent).not.toMatch(/gst|incl/i);
  });

  it('writes Hindi under English in both mode', () => {
    render(<SetFactsCard facts={FACTS} priceInr={349} failed={false} mode="both" />);
    expect(screen.getByText('Tests / टेस्ट')).toBeInTheDocument();
    expect(screen.getByText('Before you pay')).toBeInTheDocument();
    expect(screen.getByText('भुगतान से पहले')).toBeInTheDocument();
  });

  it('says so when the facts could not be read, and still shows the price and refund line', () => {
    render(<SetFactsCard facts={null} priceInr={349} failed mode="en" />);

    expect(
      screen.getByText('Test details could not be loaded. Refresh to try again.'),
    ).toBeInTheDocument();
    expect(value('Price charged (before any coupon)')).toBe('Rs 349');
    expect(
      screen.getByText('Refund policy: coming soon. Support: set by PolityPedia.'),
    ).toBeInTheDocument();
    // No fact is invented.
    expect(screen.queryByText('Tests')).not.toBeInTheDocument();
  });

  it('draws only the price and refund line when nothing was read and nothing failed', () => {
    render(<SetFactsCard facts={null} priceInr={349} failed={false} mode="en" />);
    expect(screen.queryByText('Test details could not be loaded. Refresh to try again.')).not.toBeInTheDocument();
    expect(value('Price charged (before any coupon)')).toBe('Rs 349');
  });

  it('shows the unavailable line and no number when the count read failed', () => {
    render(
      <SetFactsCard
        facts={{ ...FACTS, questionCount: null, questionCountFailed: true }}
        priceInr={349}
        failed={false}
        mode="en"
      />,
    );
    expect(value('Questions in all')).toBe('Question count unavailable');
    expect(screen.queryByText('300')).not.toBeInTheDocument();
    // The other facts are still there.
    expect(value('Tests')).toBe('3');
  });

  it('leaves the questions row out when the count is unknown', () => {
    render(<SetFactsCard facts={{ ...FACTS, questionCount: null }} priceInr={349} failed={false} mode="en" />);
    expect(screen.queryByText('Questions in all')).not.toBeInTheDocument();
  });
});
