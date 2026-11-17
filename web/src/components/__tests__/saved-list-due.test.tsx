/**
 * Issue 74-spaced-repetition: the Saved tab shows an "N due" badge and lists
 * the due questions first.
 *
 * `nowIso` is the server's clock handed down as a string, so the render is the
 * same on the server and in the browser and the test needs no fake timers.
 * The client is a FAKE: no network call, no key (web/CLAUDE.md).
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SavedList } from '../saved-list';
import { dictionary } from '@/lib/i18n';
import type { BrowserSavedClient, SavedItem } from '@/lib/saved/types';

const TEACHER = '44444444-4444-4444-8444-444444444444';
const PAPER = '55555555-5555-4555-8555-555555555555';
const NOW = '2026-11-17T09:00:00+05:30';
const OVERDUE = '2026-11-15T00:00:00+05:30';
const TODAY = '2026-11-17T00:00:00+05:30';
const LATER = '2026-11-20T00:00:00+05:30';

function item(
  n: number,
  values: Partial<SavedItem> = {},
): SavedItem {
  return {
    questionId: `22222222-2222-4222-8222-22222222222${n}`,
    tag: 'wrong',
    createdAt: '2026-11-05T10:00:00.000Z',
    teacherId: TEACHER,
    paperId: PAPER,
    testId: null,
    number: n,
    stem: `Stem ${n}`,
    options: ['a', 'b', 'c', 'd'],
    ...values,
  };
}

function fakeClient(): BrowserSavedClient {
  return { setSaved: vi.fn(async () => {}) } as BrowserSavedClient;
}

function show(items: readonly SavedItem[], mode?: 'en' | 'hi') {
  return render(
    <SavedList items={items} client={fakeClient()} nowIso={NOW} {...(mode ? { mode } : {})} />,
  );
}

const stems = () => screen.getAllByTestId('saved-row').map((row) => row.textContent ?? '');

describe('SavedList: the due badge', () => {
  it('shows "2 due" for two wrong rows whose day has come', () => {
    show([item(1, { dueAt: OVERDUE }), item(2, { dueAt: TODAY }), item(3, { dueAt: LATER })]);
    expect(screen.getByTestId('saved-due-badge')).toHaveTextContent(
      dictionary.en['saved.due'].replace('{n}', '2'),
    );
  });

  it('shows no badge when nothing is due', () => {
    show([item(1, { dueAt: LATER }), item(2)]);
    expect(screen.queryByTestId('saved-due-badge')).not.toBeInTheDocument();
  });

  it('does not count a marked row, even one with an old date', () => {
    show([item(1, { tag: 'marked', dueAt: OVERDUE })]);
    expect(screen.queryByTestId('saved-due-badge')).not.toBeInTheDocument();
  });

  it('counts a row due tomorrow as not due at 11:59 pm tonight', () => {
    render(
      <SavedList
        items={[item(1, { dueAt: '2026-11-18T00:00:00+05:30' })]}
        client={fakeClient()}
        nowIso="2026-11-17T23:59:00+05:30"
      />,
    );
    expect(screen.queryByTestId('saved-due-badge')).not.toBeInTheDocument();
  });

  it('drops the number when a due row is removed', async () => {
    show([item(1, { dueAt: OVERDUE }), item(2, { dueAt: TODAY })]);
    fireEvent.click(screen.getAllByTestId('saved-remove')[0]);
    await waitFor(() =>
      expect(screen.getByTestId('saved-due-badge')).toHaveTextContent(
        dictionary.en['saved.due'].replace('{n}', '1'),
      ),
    );
  });

  it('is in Hindi too', () => {
    show([item(1, { dueAt: OVERDUE })], 'hi');
    expect(screen.getByTestId('saved-due-badge')).toHaveTextContent(
      dictionary.hi['saved.due'].replace('{n}', '1'),
    );
  });

  it('has a Hindi line for every new label', () => {
    expect(dictionary.hi['saved.due']).toBeTruthy();
    expect(dictionary.hi['saved.dueTag']).toBeTruthy();
  });
});

describe('SavedList: due rows first', () => {
  it('lists the longest overdue first, then the rest in the order they came', () => {
    show([
      item(1, { dueAt: LATER }),
      item(2, { tag: 'marked' }),
      item(3, { dueAt: TODAY }),
      item(4, { dueAt: OVERDUE }),
    ]);
    const order = stems().map((text) => /Stem (\d)/.exec(text)?.[1]);
    expect(order).toEqual(['4', '3', '1', '2']);
  });

  it('marks a due row with a word, never colour alone', () => {
    show([item(1, { dueAt: OVERDUE }), item(2, { dueAt: LATER })]);
    const [due, notDue] = screen.getAllByTestId('saved-row');
    expect(within(due).getByTestId('saved-due-tag')).toHaveTextContent(dictionary.en['saved.dueTag']);
    expect(within(notDue).queryByTestId('saved-due-tag')).not.toBeInTheDocument();
  });

  it('keeps the order under a chip filter', () => {
    show([item(1, { dueAt: LATER }), item(2, { dueAt: OVERDUE }), item(3, { tag: 'marked' })]);
    fireEvent.click(screen.getAllByTestId('saved-chip')[0]);
    const order = stems().map((text) => /Stem (\d)/.exec(text)?.[1]);
    expect(order).toEqual(['2', '1']);
  });
});
