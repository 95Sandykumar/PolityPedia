/**
 * Issue 49: the subject / topic pickers and the per-test tag form. Fake
 * clients only: no network, no key.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TestTagsForm, TopicPicker, type TaxonomyBag } from '../topic-picker';
import type { MockTest } from '@/lib/mocks/types';
import type { Subject, Topic } from '@/lib/taxonomy/types';

const SUBJECT_A = 'a6800002-0000-4000-8000-000000000001';
const SUBJECT_B = 'a6800002-0000-4000-8000-000000000002';

const subjects: Subject[] = [
  { id: SUBJECT_A, examId: 'e', nameEn: 'Political Theory', nameHi: null, position: 1 },
  { id: SUBJECT_B, examId: 'e', nameEn: 'Public Administration', nameHi: null, position: 2 },
];
const topics: Topic[] = [
  { id: 't1', subjectId: SUBJECT_A, teacherId: null, nameEn: 'Liberty', nameHi: null, position: 1 },
  { id: 't2', subjectId: SUBJECT_A, teacherId: null, nameEn: 'Justice', nameHi: null, position: 2 },
  { id: 't3', subjectId: SUBJECT_B, teacherId: null, nameEn: 'Budget', nameHi: null, position: 1 },
];

function bag(over: Partial<TaxonomyBag> = {}): TaxonomyBag {
  return {
    options: { subjects, topics },
    onTopicAdded: vi.fn(),
    client: { addTopic: vi.fn() },
    ...over,
  };
}

describe('TopicPicker', () => {
  it('offers only the chosen subject topics and filters by the search box', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <TopicPicker bag={bag()} value={{ subjectId: SUBJECT_A, topicId: null }} onChange={onChange} mode="en" idPrefix="x" />,
    );
    const topicSelect = screen.getByRole('combobox', { name: 'Topic' });
    expect(Array.from((topicSelect as HTMLSelectElement).options).map((o) => o.text)).toEqual([
      'None',
      'Liberty',
      'Justice',
    ]);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search topics' }), { target: { value: 'just' } });
    expect(Array.from((topicSelect as HTMLSelectElement).options).map((o) => o.text)).toEqual(['None', 'Justice']);

    rerender(
      <TopicPicker bag={bag()} value={{ subjectId: SUBJECT_B, topicId: null }} onChange={onChange} mode="en" idPrefix="x" />,
    );
    expect(screen.queryByRole('option', { name: 'Liberty' })).toBeNull();
  });

  it('changing the subject clears the topic', () => {
    const onChange = vi.fn();
    render(
      <TopicPicker bag={bag()} value={{ subjectId: SUBJECT_A, topicId: 't1' }} onChange={onChange} mode="en" idPrefix="x" />,
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Subject' }), { target: { value: SUBJECT_B } });
    expect(onChange).toHaveBeenCalledWith({ subjectId: SUBJECT_B, topicId: null });
  });

  it('Add my own topic stores it and selects it', async () => {
    const mine: Topic = { id: 'mine', subjectId: SUBJECT_A, teacherId: 'me', nameEn: 'My topic', nameHi: null, position: 1 };
    const addTopic = vi.fn().mockResolvedValue(mine);
    const onTopicAdded = vi.fn();
    const onChange = vi.fn();
    render(
      <TopicPicker
        bag={bag({ client: { addTopic }, onTopicAdded })}
        value={{ subjectId: SUBJECT_A, topicId: null }}
        onChange={onChange}
        mode="en"
        idPrefix="x"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add my own topic' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Topic name' }), { target: { value: 'My topic' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add topic' }));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ subjectId: SUBJECT_A, topicId: 'mine' }));
    expect(addTopic).toHaveBeenCalledWith({ subjectId: SUBJECT_A, nameEn: 'My topic' });
    expect(onTopicAdded).toHaveBeenCalledWith(mine);
  });

  it('shows a failure line when the topic cannot be added', async () => {
    render(
      <TopicPicker
        bag={bag({ client: { addTopic: vi.fn().mockRejectedValue(new Error('duplicate')) } })}
        value={{ subjectId: SUBJECT_A, topicId: null }}
        onChange={vi.fn()}
        mode="en"
        idPrefix="x"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add my own topic' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Topic name' }), { target: { value: 'Liberty' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add topic' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Could not save the tags');
  });
});

describe('TestTagsForm', () => {
  const test: MockTest = { id: 'test-1', setId: 's', title: 'Test 1', position: 1, durationMin: 30, isFreeSample: false };

  it('saves a subject test with a marks override', async () => {
    const saved: MockTest = { ...test, kind: 'subject', subjectId: SUBJECT_A, marksCorrect: 2, marksWrong: -0.5 };
    const saveTestTags = vi.fn().mockResolvedValue(saved);
    const onSaved = vi.fn();
    render(<TestTagsForm test={test} bag={bag()} client={{ saveTestTags }} mode="en" onSaved={onSaved} />);

    fireEvent.change(screen.getByRole('combobox', { name: 'Test type' }), { target: { value: 'subject' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Subject' }), { target: { value: SUBJECT_A } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Marks for a right answer' }), { target: { value: '2' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Marks for a wrong answer' }), { target: { value: '-0.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save tags' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    expect(saveTestTags).toHaveBeenCalledWith('test-1', {
      kind: 'subject',
      subjectId: SUBJECT_A,
      topicId: null,
      marksCorrect: 2,
      marksWrong: -0.5,
    });
  });

  it('empty marks boxes save as null (exam default) and a full test carries no tag', async () => {
    const saveTestTags = vi.fn().mockResolvedValue({ ...test, kind: 'full' });
    render(<TestTagsForm test={test} bag={bag()} client={{ saveTestTags }} mode="en" onSaved={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save tags' }));
    await waitFor(() => expect(saveTestTags).toHaveBeenCalled());
    expect(saveTestTags).toHaveBeenCalledWith('test-1', {
      kind: 'full',
      subjectId: null,
      topicId: null,
      marksCorrect: null,
      marksWrong: null,
    });
  });

  it('refuses a wrong-answer mark above zero with no request', () => {
    const saveTestTags = vi.fn();
    render(<TestTagsForm test={test} bag={bag()} client={{ saveTestTags }} mode="en" onSaved={vi.fn()} />);
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Marks for a wrong answer' }), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save tags' }));
    expect(saveTestTags).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Could not save the tags');
  });
});
