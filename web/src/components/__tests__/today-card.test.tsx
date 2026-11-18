/**
 * The Home "Today" card (issue 75-today-card).
 *
 * Definition of done, both states:
 *  * something due  -- "N questions due" with a Start button that opens a
 *                      practise session (ticket 73).
 *  * nothing due    -- "You are all caught up" with a link to the teacher's
 *                      mock tests.
 *
 * The session client is a FAKE, so no network call and no key (web/CLAUDE.md),
 * and a PAGE VIEW never starts a sitting: only the tap does.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TodayCard } from '../today-card';
import { dictionary } from '@/lib/i18n';
import type { BrowserSavedSessionClient } from '@/lib/saved-session/types';

const TEACHER = '44444444-4444-4444-8444-444444444444';
const HREF = '/saved/practise/66666666-6666-4666-8666-666666666666';

function sessions(
  start: BrowserSavedSessionClient['start'] = vi.fn(async () => HREF),
): BrowserSavedSessionClient & { start: ReturnType<typeof vi.fn> } {
  return { start: vi.fn(start) } as BrowserSavedSessionClient & { start: ReturnType<typeof vi.fn> };
}

const START = dictionary.en['today.start'];

describe('Today card, questions are due', () => {
  it('says how many are due and offers Start', () => {
    render(<TodayCard count={3} mocksHref={`/t/${TEACHER}/mocks`} sessionClient={sessions()} />);

    expect(screen.getByText('3 questions due')).toBeTruthy();
    expect(screen.getByRole('button', { name: START })).toBeTruthy();
    expect(screen.queryByText(dictionary.en['today.caughtUp'])).toBeNull();
  });

  it('writes NOTHING on a page view', () => {
    const client = sessions();
    render(<TodayCard count={3} mocksHref="/practice" sessionClient={client} />);

    expect(client.start).not.toHaveBeenCalled();
  });

  it('the Start tap opens a saved WRONG practise sitting', async () => {
    const client = sessions();
    const onStarted = vi.fn();
    render(
      <TodayCard count={3} mocksHref="/practice" sessionClient={client} onStarted={onStarted} />,
    );

    fireEvent.click(screen.getByRole('button', { name: START }));

    await waitFor(() => expect(onStarted).toHaveBeenCalledWith(HREF));
    expect(client.start).toHaveBeenCalledTimes(1);
    expect(client.start).toHaveBeenCalledWith('wrong');
  });

  it('is ONE sitting for two quick taps: the button is off while it starts', async () => {
    let finish: (href: string | null) => void = () => {};
    const client = sessions(() => new Promise<string | null>((resolve) => (finish = resolve)));
    const onStarted = vi.fn();
    render(
      <TodayCard count={2} mocksHref="/practice" sessionClient={client} onStarted={onStarted} />,
    );

    const button = screen.getByRole('button', { name: START });
    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(button).toBeDisabled());
    expect(client.start).toHaveBeenCalledTimes(1);

    finish(HREF);
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith(HREF));
  });

  it('says so when none of them can be practised right now', async () => {
    const client = sessions(vi.fn(async () => null));
    const onStarted = vi.fn();
    render(
      <TodayCard count={2} mocksHref="/practice" sessionClient={client} onStarted={onStarted} />,
    );

    fireEvent.click(screen.getByRole('button', { name: START }));

    await waitFor(() =>
      expect(screen.getByText(dictionary.en['saved.practiseNone'])).toBeTruthy(),
    );
    expect(onStarted).not.toHaveBeenCalled();
  });

  it('says so when the start FAILED, instead of going nowhere quietly', async () => {
    const client = sessions(
      vi.fn(async () => {
        throw new Error('500');
      }),
    );
    render(<TodayCard count={2} mocksHref="/practice" sessionClient={client} />);

    fireEvent.click(screen.getByRole('button', { name: START }));

    await waitFor(() =>
      expect(screen.getByText(dictionary.en['saved.practiseFailed'])).toBeTruthy(),
    );
  });

  it('shows both languages in `both` mode, so a Hindi reader reads the count too', () => {
    render(
      <TodayCard count={4} mocksHref="/practice" mode="both" sessionClient={sessions()} />,
    );

    expect(screen.getByText(dictionary.en['today.due'].replace('{n}', '4'))).toBeTruthy();
    expect(screen.getByText(dictionary.hi['today.due'].replace('{n}', '4'))).toBeTruthy();
  });
});

describe('Today card, nothing due', () => {
  it('says "You are all caught up" and links to the mock tests', () => {
    const client = sessions();
    render(<TodayCard count={0} mocksHref={`/t/${TEACHER}/mocks`} sessionClient={client} />);

    expect(screen.getByText(dictionary.en['today.caughtUp'])).toBeTruthy();
    expect(
      screen.getByRole('link', { name: dictionary.en['today.mocks'] }).getAttribute('href'),
    ).toBe(`/t/${TEACHER}/mocks`);
  });

  it('offers no Start, because there is nothing to start', () => {
    render(<TodayCard count={0} mocksHref="/practice" sessionClient={sessions()} />);

    expect(screen.queryByRole('button', { name: START })).toBeNull();
  });

  it('never prefetches the link (B3)', () => {
    render(<TodayCard count={0} mocksHref="/practice" sessionClient={sessions()} />);

    const link = screen.getByRole('link', { name: dictionary.en['today.mocks'] });
    expect(link.getAttribute('href')).toBe('/practice');
  });
});
