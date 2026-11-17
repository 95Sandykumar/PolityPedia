/**
 * "Practise these" on the Saved tab (issue 73-practise-saved-session).
 *
 * The button shows for the Wrong or Marked filter, starts ONE sitting on a tap
 * and never on a page view, and says so when there is nothing to practise.
 * The client is a FAKE: no network call and no key (web/CLAUDE.md).
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SavedList } from '../saved-list';
import { dictionary } from '@/lib/i18n';
import type { BrowserSavedSessionClient } from '@/lib/saved-session/types';
import type { SavedItem } from '@/lib/saved/types';

const Q1 = '22222222-2222-4222-8222-222222222221';
const Q2 = '22222222-2222-4222-8222-222222222222';

function item(values: Partial<SavedItem> & { questionId: string }): SavedItem {
  return {
    tag: 'wrong',
    createdAt: '2026-11-05T10:00:00.000Z',
    teacherId: '44444444-4444-4444-8444-444444444444',
    paperId: '55555555-5555-4555-8555-555555555555',
    testId: null,
    number: 1,
    stem: 'Which house is the Council of States?',
    options: ['Lok Sabha', 'Rajya Sabha', 'Both houses', 'Neither house'],
    ...values,
  };
}

const WRONG = item({ questionId: Q1, tag: 'wrong', number: 7 });
const MARKED = item({ questionId: Q2, tag: 'marked', number: 12 });

const HREF = '/saved/practise/66666666-6666-4666-8666-666666666666';

function sessions(
  start: BrowserSavedSessionClient['start'] = vi.fn(async () => HREF),
): BrowserSavedSessionClient & { start: ReturnType<typeof vi.fn> } {
  return { start: vi.fn(start) } as BrowserSavedSessionClient & { start: ReturnType<typeof vi.fn> };
}

function chip(name: string) {
  return screen.getAllByTestId('saved-chip').find((el) => el.textContent?.includes(name)) as HTMLElement;
}

const label = dictionary.en['saved.practise'];

describe('Practise these', () => {
  it('writes nothing on a page view and shows no button with no chip picked', () => {
    const client = sessions();
    render(<SavedList items={[WRONG, MARKED]} sessionClient={client} />);

    expect(screen.queryByRole('button', { name: label })).toBeNull();
    expect(client.start).not.toHaveBeenCalled();
  });

  it('shows the button for the Wrong filter and starts a Wrong sitting on the tap', async () => {
    const client = sessions();
    const onStarted = vi.fn();
    render(<SavedList items={[WRONG, MARKED]} sessionClient={client} onStarted={onStarted} />);

    fireEvent.click(chip(dictionary.en['saved.wrong']));
    expect(client.start).not.toHaveBeenCalled(); // picking a chip is not a start

    fireEvent.click(screen.getByRole('button', { name: label }));
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith(HREF));
    expect(client.start).toHaveBeenCalledTimes(1);
    expect(client.start).toHaveBeenCalledWith('wrong');
  });

  it('starts a Marked sitting for the Marked filter', async () => {
    const client = sessions();
    const onStarted = vi.fn();
    render(<SavedList items={[WRONG, MARKED]} sessionClient={client} onStarted={onStarted} />);

    fireEvent.click(chip(dictionary.en['saved.marked']));
    fireEvent.click(screen.getByRole('button', { name: label }));

    await waitFor(() => expect(onStarted).toHaveBeenCalledWith(HREF));
    expect(client.start).toHaveBeenCalledWith('marked');
  });

  it('is one sitting for two quick taps: the button is off while it starts', async () => {
    let finish: (href: string | null) => void = () => {};
    const client = sessions(() => new Promise<string | null>((resolve) => (finish = resolve)));
    const onStarted = vi.fn();
    render(<SavedList items={[WRONG]} sessionClient={client} onStarted={onStarted} />);

    fireEvent.click(chip(dictionary.en['saved.wrong']));
    const button = screen.getByRole('button', { name: label });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(client.start).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    finish(HREF);
    await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1));
  });

  it('offers no button for a filter with nothing in it', () => {
    render(<SavedList items={[WRONG]} sessionClient={sessions()} />);
    fireEvent.click(chip(dictionary.en['saved.marked']));
    expect(screen.queryByRole('button', { name: label })).toBeNull();
  });

  it('says so, and goes nowhere, when nothing can be practised right now', async () => {
    const client = sessions(vi.fn(async () => null));
    const onStarted = vi.fn();
    render(<SavedList items={[WRONG]} sessionClient={client} onStarted={onStarted} />);

    fireEvent.click(chip(dictionary.en['saved.wrong']));
    fireEvent.click(screen.getByRole('button', { name: label }));

    expect(await screen.findByTestId('saved-practise-none')).toHaveTextContent(
      dictionary.en['saved.practiseNone'],
    );
    expect(onStarted).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: label })).not.toBeDisabled();
  });

  it('says it could not start when the call fails, and lets the student try again', async () => {
    const client = sessions(
      vi.fn(async () => {
        throw new Error('502');
      }),
    );
    const onStarted = vi.fn();
    render(<SavedList items={[WRONG]} sessionClient={client} onStarted={onStarted} />);

    fireEvent.click(chip(dictionary.en['saved.wrong']));
    fireEvent.click(screen.getByRole('button', { name: label }));

    expect(await screen.findByTestId('saved-practise-failed')).toHaveTextContent(
      dictionary.en['saved.practiseFailed'],
    );
    expect(onStarted).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: label })).not.toBeDisabled();
  });

  it('is in Hindi too', () => {
    render(<SavedList items={[WRONG]} sessionClient={sessions()} mode="hi" />);
    fireEvent.click(chip(dictionary.hi['saved.wrong']));
    expect(
      screen.getByRole('button', { name: dictionary.hi['saved.practise'] }),
    ).toBeInTheDocument();
  });
});
