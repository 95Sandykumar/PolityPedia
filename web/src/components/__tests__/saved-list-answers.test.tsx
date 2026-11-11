/**
 * The Saved card that shows its answer, and the quiet Remove
 * (issue 72-saved-cards-show-answers). Walk persona-2 step 9, gap 4.
 *
 * Definition of done:
 *  1. Each Saved card EXPANDS to show the right answer and the teacher prose.
 *  2. Remove is a small QUIET control with a 5 second undo that restores it.
 *  3. "Open" never leads to the wrong place.
 *
 * The client is a FAKE, so no test makes a network call and no test holds a
 * key (web/CLAUDE.md). The answers arrive as a PROP, already filtered by
 * `question_keys()` and `question_explanations()` on the server, so the
 * component never holds a key the student may not read.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SavedList } from '../saved-list';
import { dictionary } from '@/lib/i18n';
import type { BrowserSavedClient, SavedAnswers, SavedItem } from '@/lib/saved/types';

const TEACHER = '44444444-4444-4444-8444-444444444444';
const PAPER = '55555555-5555-4555-8555-555555555555';
const TEST = '66666666-6666-4666-8666-666666666666';
const Q1 = '22222222-2222-4222-8222-222222222221';
const Q2 = '22222222-2222-4222-8222-222222222222';

const OPTIONS = ['Lok Sabha', 'Rajya Sabha', 'Both houses', 'Neither house'];

function item(values: Partial<SavedItem> & { questionId: string }): SavedItem {
  return {
    tag: 'wrong',
    createdAt: '2026-11-05T10:00:00.000Z',
    teacherId: TEACHER,
    paperId: PAPER,
    testId: null,
    number: 7,
    stem: 'Which house is the Council of States?',
    options: OPTIONS,
    ...values,
  };
}

const PAPER_Q = item({ questionId: Q1 });
const MOCK_Q = item({
  questionId: Q2,
  tag: 'marked',
  number: 12,
  paperId: null,
  testId: TEST,
  stem: 'Which list carries police?',
});

function answers(values: Partial<SavedAnswers> = {}): SavedAnswers {
  return { keys: {}, explanations: {}, locked: false, ...values };
}

const OPEN_ANSWERS = answers({
  keys: { [Q1]: 1 },
  explanations: { [Q1]: 'The Rajya Sabha is the Council of States.' },
});

function fakeClient(): BrowserSavedClient & { setSaved: ReturnType<typeof vi.fn> } {
  return {
    setSaved: vi.fn(async () => undefined),
  } as unknown as BrowserSavedClient & { setSaved: ReturnType<typeof vi.fn> };
}

function setup(
  items: readonly SavedItem[] = [PAPER_Q],
  given: SavedAnswers = OPEN_ANSWERS,
) {
  const client = fakeClient();
  const view = render(<SavedList items={items} client={client} answers={given} />);
  return { client, view };
}

function rows(): HTMLElement[] {
  return screen.getAllByTestId('saved-row');
}

function expand(index = 0): void {
  fireEvent.click(screen.getAllByTestId('saved-expand')[index]);
}

// -------------------------------------------------------------------------
// 1. The card expands to the answer and the prose
// -------------------------------------------------------------------------

describe('SavedList: the card expands', () => {
  it('hides the answer until the card is expanded', () => {
    setup();

    expect(screen.queryByTestId('saved-answer')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('saved-expand')[0]).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('shows the right option and the teacher prose once expanded', () => {
    setup();
    expand();

    const panel = screen.getByTestId('saved-answer');
    expect(within(panel).getByText(dictionary.en['player.rightOption'])).toBeInTheDocument();
    expect(within(panel).getByText(OPTIONS[1])).toBeInTheDocument();
    expect(within(panel).getByText(dictionary.en['player.explanation'])).toBeInTheDocument();
    expect(
      within(panel).getByText('The Rajya Sabha is the Council of States.'),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('saved-expand')[0]).toHaveAttribute('aria-expanded', 'true');
  });

  it('closes again on a second tap', () => {
    setup();
    expand();
    expand();

    expect(screen.queryByTestId('saved-answer')).not.toBeInTheDocument();
  });

  it('says there is no prose yet rather than leaving a blank', () => {
    setup([PAPER_Q], answers({ keys: { [Q1]: 1 } }));
    expand();

    expect(
      within(screen.getByTestId('saved-answer')).getByText(
        dictionary.en['player.noExplanation'],
      ),
    ).toBeInTheDocument();
  });

  it('reveals NOTHING for a question the server did not hand a key for', () => {
    setup([MOCK_Q], answers());
    expand();

    const panel = screen.getByTestId('saved-answer');
    // No option text at all: the paywalled question keeps its answer.
    for (const option of OPTIONS) {
      expect(within(panel).queryByText(option)).not.toBeInTheDocument();
    }
    expect(within(panel).getByText(dictionary.en['saved.noAnswer'])).toBeInTheDocument();
  });

  it('says why the answer is shut while an exam sitting is open', () => {
    setup([PAPER_Q], answers({ locked: true }));
    expand();

    const panel = screen.getByTestId('saved-answer');
    expect(within(panel).getByText(dictionary.en['result.rightLocked'])).toBeInTheDocument();
    expect(within(panel).queryByText(OPTIONS[1])).not.toBeInTheDocument();
  });
});

// -------------------------------------------------------------------------
// 2. Remove is quiet, and undoable for 5 seconds
// -------------------------------------------------------------------------

describe('SavedList: quiet Remove with undo', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it('is a quiet control, not the loud red button', () => {
    setup();

    const button = screen.getAllByTestId('saved-remove')[0];
    expect(button.className).not.toContain('border-wrong-icon');
    expect(button.className).toContain('text-muted-foreground');
  });

  it('drops the row and offers Undo', async () => {
    const { client } = setup([PAPER_Q, MOCK_Q]);

    fireEvent.click(screen.getAllByTestId('saved-remove')[0]);

    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(client.setSaved).toHaveBeenCalledWith(Q1, 'wrong', false);
    expect(screen.getByTestId('saved-undo')).toHaveTextContent(dictionary.en['saved.undo']);
  });

  it('puts the row back when Undo is tapped', async () => {
    const { client } = setup([PAPER_Q, MOCK_Q]);

    fireEvent.click(screen.getAllByTestId('saved-remove')[0]);
    await waitFor(() => expect(rows()).toHaveLength(1));

    fireEvent.click(within(screen.getByTestId('saved-undo')).getByRole('button'));

    await waitFor(() => expect(rows()).toHaveLength(2));
    // Put back by SAVING it again, which 0014 makes idempotent.
    expect(client.setSaved).toHaveBeenLastCalledWith(Q1, 'wrong', true);
    expect(screen.queryByTestId('saved-undo')).not.toBeInTheDocument();
  });

  it('the Undo strip goes away after 5 seconds', async () => {
    setup([PAPER_Q, MOCK_Q]);

    fireEvent.click(screen.getAllByTestId('saved-remove')[0]);
    await waitFor(() => expect(screen.getByTestId('saved-undo')).toBeInTheDocument());

    await act(async () => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.queryByTestId('saved-undo')).not.toBeInTheDocument();
    expect(rows()).toHaveLength(1);
  });
});

// -------------------------------------------------------------------------
// 3. Open never leads to the wrong place
// -------------------------------------------------------------------------

describe('SavedList: the Open link', () => {
  it('opens a past-paper question in its REVIEW, at that question', () => {
    setup([PAPER_Q]);

    const link = screen.getByTestId('saved-open');
    // `review`, never `play`: `play` starts or resumes a sitting (ticket 57c).
    expect(link).toHaveAttribute('href', `/t/${TEACHER}/papers/${PAPER}/review#q7`);
  });

  it('opens a mock-test question in its TEST review, at that question', () => {
    setup([MOCK_Q], answers());

    expect(screen.getByTestId('saved-open')).toHaveAttribute(
      'href',
      `/t/${TEACHER}/mocks/${TEST}/review#q12`,
    );
  });

  it('removes the link when there is no place to open', () => {
    setup([item({ questionId: Q1, paperId: null, testId: null })], answers());

    expect(screen.queryByTestId('saved-open')).not.toBeInTheDocument();
  });
});

describe('SavedList: Hindi', () => {
  it('draws the expand and the quiet Remove in Hindi', () => {
    render(
      <SavedList items={[PAPER_Q]} client={fakeClient()} answers={OPEN_ANSWERS} mode="hi" />,
    );

    expect(screen.getAllByTestId('saved-expand')[0]).toHaveAccessibleName(
      new RegExp(dictionary.hi['saved.showAnswer']),
    );
    expect(screen.getAllByTestId('saved-remove')[0]).toHaveAccessibleName(
      new RegExp(dictionary.hi['saved.remove']),
    );
  });
});
