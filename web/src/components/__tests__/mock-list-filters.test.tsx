/**
 * Issue 49: the student mock list filters. Kind chips (Full / Subject / Topic)
 * and a subject dropdown narrow the tests inside each set. No subjects handed
 * in means no filters at all, so an older caller sees the list as before.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MockList } from '../mock-list';
import { buildMockRows, filterMockTests, MOCK_TOPIC_ALL, type MockSetRow } from '@/lib/set-access/types';
import type { Subject } from '@/lib/taxonomy/types';

const TEACHER = 'c0000001-0000-4000-8000-000000000001';
const THEORY = 'a6800002-0000-4000-8000-000000000001';
const ADMIN = 'a6800002-0000-4000-8000-000000000006';

const subjects: Subject[] = [
  { id: THEORY, examId: 'e', nameEn: 'Political Theory', nameHi: null, position: 1 },
  { id: ADMIN, examId: 'e', nameEn: 'Public Administration', nameHi: null, position: 6 },
];

function rows(): MockSetRow[] {
  return buildMockRows({
    sets: [
      { id: 'set-1', title: 'Full mocks', priceInr: 299, examId: 'e' },
      { id: 'set-2', title: 'Topic drills', priceInr: 299, examId: 'e' },
    ],
    tests: [
      { id: 't1', setId: 'set-1', title: 'Mock 1', position: 1, isFreeSample: true, kind: 'full', subjectId: null, topicId: null },
      { id: 't2', setId: 'set-2', title: 'Theory drill', position: 1, isFreeSample: true, kind: 'subject', subjectId: THEORY, topicId: null },
      { id: 't3', setId: 'set-2', title: 'Budget drill', position: 2, isFreeSample: false, kind: 'topic', subjectId: ADMIN, topicId: 'x' },
      // A test from before the columns existed has no kind: it is a full paper.
      { id: 't4', setId: 'set-1', title: 'Old mock', position: 2, isFreeSample: false },
    ],
    access: [],
  });
}

const chip = (name: string) => screen.getByRole('button', { name });
const titles = () => screen.queryAllByText(/Mock 1|Old mock|Theory drill|Budget drill/).map((el) => el.textContent);

describe('filterMockTests', () => {
  it('a test with no kind is a full paper, and subject narrows on top of kind', () => {
    const tests = rows().flatMap((one) => one.tests);
    expect(filterMockTests(tests, 'full', MOCK_TOPIC_ALL).map((t) => t.id).sort()).toEqual(['t1', 't4']);
    expect(filterMockTests(tests, 'all', ADMIN).map((t) => t.id)).toEqual(['t3']);
    expect(filterMockTests(tests, 'subject', ADMIN)).toEqual([]);
  });
});

describe('MockList filters', () => {
  it('without subjects there are no chips and no subject dropdown', () => {
    render(<MockList sets={rows()} teacherId={TEACHER} />);
    expect(screen.queryByRole('button', { name: 'Full paper' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Subject' })).toBeNull();
    expect(titles()).toHaveLength(4);
  });

  it('the Full chip keeps full papers, including a test with no kind, and hides empty sets', () => {
    render(<MockList sets={rows()} teacherId={TEACHER} subjects={subjects} />);
    fireEvent.click(chip('Full paper'));
    expect(titles().sort()).toEqual(['Mock 1', 'Old mock']);
    expect(screen.queryByText('Topic drills')).toBeNull();
    expect(chip('Full paper').getAttribute('aria-pressed')).toBe('true');
  });

  it('the Topic chip and the subject dropdown combine', () => {
    render(<MockList sets={rows()} teacherId={TEACHER} subjects={subjects} />);
    fireEvent.click(chip('Topic'));
    expect(titles()).toEqual(['Budget drill']);

    fireEvent.change(screen.getByRole('combobox', { name: 'Subject' }), { target: { value: THEORY } });
    expect(screen.getByRole('status').textContent).toBe('No tests match this filter');

    fireEvent.click(chip('All'));
    expect(titles()).toEqual(['Theory drill']);
  });
});
