/**
 * "Your progress" in Me (issue 70b-progress-in-me).
 *
 * Definition of done: "Me shows Your progress: tests taken, overall accuracy,
 * current streak and a 14 day activity strip, read through one query. A new
 * student sees a friendly empty state. A failed read shows the existing
 * read-error state with Retry, not zeros."
 *
 * So this file proves the THREE states of one section from the one result the
 * reader hands it: numbers, friendly empty, and the shared read-error with a
 * working Retry. The strip is always 14 cells, because a missing day and a
 * zero day look the same once a cell is left out.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProgressSection } from '../progress-section';
import { dictionary } from '@/lib/i18n';
import { ACTIVITY_DAYS } from '@/lib/progress/student-page';
import type { StudentProgress } from '@/lib/progress/types';
import { readFailed, readOk } from '@/lib/read-result';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const en = dictionary.en;
const hi = dictionary.hi;

function strip(counts: readonly number[]) {
  return counts.map((answered, index) => ({
    day: `2026-11-${String(5 + index).padStart(2, '0')}`,
    answered,
  }));
}

const BUSY: StudentProgress = {
  testsTaken: 4,
  answersGiven: 120,
  answersRight: 90,
  accuracyPercent: 75,
  currentStreak: 3,
  activity: strip([0, 0, 2, 5, 0, 0, 9, 12, 0, 0, 0, 4, 7, 1]),
};

const NEW_STUDENT: StudentProgress = {
  testsTaken: 0,
  answersGiven: 0,
  answersRight: 0,
  accuracyPercent: 0,
  currentStreak: 0,
  activity: strip(Array.from({ length: ACTIVITY_DAYS }, () => 0)),
};

describe('ProgressSection: a student with work behind them', () => {
  it('shows tests taken, accuracy and the streak', () => {
    render(<ProgressSection read={readOk(BUSY)} mode="en" />);

    expect(screen.getByText(en['progress.title'])).toBeInTheDocument();
    expect(screen.getByTestId('progress-tests')).toHaveTextContent('4');
    expect(screen.getByTestId('progress-accuracy')).toHaveTextContent('75%');
    expect(screen.getByTestId('progress-streak')).toHaveTextContent('3');
    expect(screen.getByText(en['progress.tests'])).toBeInTheDocument();
    expect(screen.getByText(en['progress.accuracy'])).toBeInTheDocument();
    expect(screen.getByText(en['progress.streak'])).toBeInTheDocument();
  });

  it('draws 14 day cells, oldest first, with the answered count on each', () => {
    render(<ProgressSection read={readOk(BUSY)} mode="en" />);

    const cells = screen.getAllByTestId('progress-day');
    expect(cells).toHaveLength(ACTIVITY_DAYS);
    expect(cells[0]).toHaveAttribute('data-day', '2026-11-05');
    expect(cells[0]).toHaveAttribute('data-answered', '0');
    expect(cells[ACTIVITY_DAYS - 1]).toHaveAttribute('data-day', '2026-11-18');
    expect(cells[ACTIVITY_DAYS - 1]).toHaveAttribute('data-answered', '1');
    expect(screen.getByText(en['progress.last14'])).toBeInTheDocument();
  });

  it('shows no empty state and no read error', () => {
    render(<ProgressSection read={readOk(BUSY)} mode="en" />);

    expect(screen.queryByText(en['progress.empty'])).not.toBeInTheDocument();
    expect(screen.queryByText(en['read.failed'])).not.toBeInTheDocument();
  });

  it('says the same things in Hindi', () => {
    render(<ProgressSection read={readOk(BUSY)} mode="hi" />);

    expect(screen.getByText(hi['progress.title'])).toBeInTheDocument();
    expect(screen.getByText(hi['progress.accuracy'])).toBeInTheDocument();
    expect(screen.getByTestId('progress-accuracy')).toHaveTextContent('75%');
  });
});

describe('ProgressSection: a brand new student', () => {
  it('shows the friendly empty state and not a wall of zeros', () => {
    render(<ProgressSection read={readOk(NEW_STUDENT)} mode="en" />);

    expect(screen.getByRole('status')).toHaveTextContent(en['progress.empty']);
    expect(screen.queryByTestId('progress-tests')).not.toBeInTheDocument();
    expect(screen.queryByTestId('progress-accuracy')).not.toBeInTheDocument();
    expect(screen.queryAllByTestId('progress-day')).toHaveLength(0);
  });

  it('offers one way out of it: start practising', () => {
    render(<ProgressSection read={readOk(NEW_STUDENT)} mode="en" />);

    const action = screen.getByRole('link', { name: en['sui.noSavedAction'] });
    expect(action).toHaveAttribute('href', '/practice');
  });

  it('still shows the numbers once there is a single answer', () => {
    render(
      <ProgressSection
        read={readOk({ ...NEW_STUDENT, answersGiven: 1, answersRight: 1, accuracyPercent: 100, currentStreak: 1 })}
        mode="en"
      />,
    );

    expect(screen.getByTestId('progress-accuracy')).toHaveTextContent('100%');
    expect(screen.queryByText(en['progress.empty'])).not.toBeInTheDocument();
  });
});

describe('ProgressSection: the read failed', () => {
  it('shows the shared read-error state and NEVER a zero', () => {
    render(<ProgressSection read={readFailed()} mode="en" />);

    expect(screen.getByText(en['read.failed'])).toBeInTheDocument();
    expect(screen.queryByTestId('progress-tests')).not.toBeInTheDocument();
    expect(screen.queryByTestId('progress-accuracy')).not.toBeInTheDocument();
    expect(screen.queryByTestId('progress-streak')).not.toBeInTheDocument();
    expect(screen.queryByText(en['progress.empty'])).not.toBeInTheDocument();
  });

  it('offers Retry, which re-runs the server read', () => {
    render(<ProgressSection read={readFailed()} mode="en" />);

    refresh.mockClear();
    fireEvent.click(screen.getByRole('button', { name: en['read.retry'] }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('names no table, column, key or status code', () => {
    const { container } = render(<ProgressSection read={readFailed()} mode="en" />);

    const text = container.textContent ?? '';
    expect(text).not.toMatch(/attempt|student_progress|supabase|500|postgres/i);
  });
});

describe('ProgressSection: a signed-out visitor', () => {
  it('renders no section at all', () => {
    const { container } = render(<ProgressSection read={readOk(null)} mode="en" />);
    expect(container).toBeEmptyDOMElement();
  });
});
