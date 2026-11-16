/**
 * The pre-pay facts card inside the Mock tests list
 * (issue 62-prepay-card-and-my-purchases, definition of done 1).
 *
 * The card sits in the Unlock panel of a LOCKED set only. A set the student
 * already owns has nothing left to decide, so it shows no card.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MockList } from '../mock-list';
import { buildMockRows } from '@/lib/set-access/types';
import { buildSetFacts } from '@/lib/set-facts/types';

const TEACHER = '11111111-1111-4111-8111-111111111111';
const SET = '22222222-2222-4222-8222-222222222222';
const TEST_1 = '33333333-3333-4333-8333-333333333333';

function rows(unlocked = false) {
  return buildMockRows({
    sets: [{ id: SET, title: 'UGC NET Mock Set', priceInr: 349 }],
    tests: [{ id: TEST_1, setId: SET, title: 'Test 1', position: 1, isFreeSample: false }],
    access: unlocked ? [{ setId: SET, source: 'admin' as const, validUntil: 'infinity' }] : [],
  });
}

const FACTS = buildSetFacts({
  setId: SET,
  priceInr: 349,
  durations: [90],
  questionCount: 100,
  exam: { marksCorrect: 2, marksWrong: -0.5, markingUnverified: false },
  nextExamDate: '2027-03-01',
  now: new Date('2026-11-16T10:00:00.000Z'),
});

describe('the facts card in the list', () => {
  it('shows the card inside the Unlock panel of a locked set', () => {
    render(<MockList sets={rows()} teacherId={TEACHER} facts={{ [SET]: FACTS }} />);

    const card = screen.getByRole('heading', { name: 'Before you pay' }).closest('div') as HTMLElement;
    expect(within(card).getByText('Questions in all')).toBeInTheDocument();
    expect(within(card).getByText('Access until')).toBeInTheDocument();
    // The one Unlock button is still there, once.
    expect(screen.getAllByRole('button', { name: 'Unlock Rs 349' })).toHaveLength(1);
  });

  it('shows the same price on the card as on the button', () => {
    render(<MockList sets={rows()} teacherId={TEACHER} facts={{ [SET]: FACTS }} />);
    const card = screen.getByRole('heading', { name: 'Before you pay' }).closest('div') as HTMLElement;
    expect(within(card).getByText('Rs 349')).toBeInTheDocument();
  });

  it('shows no card for a set the student already owns', () => {
    render(<MockList sets={rows(true)} teacherId={TEACHER} facts={{ [SET]: FACTS }} />);
    expect(screen.queryByRole('heading', { name: 'Before you pay' })).not.toBeInTheDocument();
  });

  it('shows no card when the page passed no facts at all (old callers keep working)', () => {
    render(<MockList sets={rows()} teacherId={TEACHER} />);
    expect(screen.queryByRole('heading', { name: 'Before you pay' })).not.toBeInTheDocument();
  });

  it('says the details could not be loaded when the facts read failed, and keeps Unlock', () => {
    render(<MockList sets={rows()} teacherId={TEACHER} facts={{}} factsFailed />);
    expect(
      screen.getByText('Test details could not be loaded. Refresh to try again.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unlock Rs 349' })).toBeInTheDocument();
  });

  it('shows the refund and support placeholder', () => {
    render(<MockList sets={rows()} teacherId={TEACHER} facts={{ [SET]: FACTS }} />);
    expect(
      screen.getByText('Refund policy: coming soon. Support: set by PolityPedia.'),
    ).toBeInTheDocument();
  });
});
