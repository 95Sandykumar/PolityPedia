/**
 * `/saved/practise/[attemptId]`: the player page of a saved sitting (issue 73).
 *
 * The readers are faked and so is the player, so nothing here touches the
 * network and no real key exists in the suite (web/CLAUDE.md). What this
 * proves: the page hands the EXISTING player the sitting's questions and its
 * attempt id, sends the result page's buttons back to Saved, and shows a
 * plain state, never a question, when the sitting cannot be served.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictionary } from '@/lib/i18n';

const readStudentContext = vi.fn();
const readSavedSessionPage = vi.fn();
const playerProps = vi.fn();

vi.mock('@/lib/follows/student-page', () => ({
  readStudentContext: () => readStudentContext(),
}));

vi.mock('@/lib/saved-session/student-page', () => ({
  readSavedSessionPage: (...args: unknown[]) => readSavedSessionPage(...args),
}));

vi.mock('@/components/practice-player', () => ({
  PracticePlayer: (props: Record<string, unknown>) => {
    playerProps(props);
    return <div data-testid="player" />;
  },
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { default: SavedPractisePage } = await import(
  '@/app/(student)/saved/practise/[attemptId]/page'
);

const en = dictionary.en;
const ATTEMPT = '66666666-6666-4666-8666-666666666666';
const params = Promise.resolve({ attemptId: ATTEMPT });
const SESSION = {
  userId: '11111111-1111-4111-8111-111111111111',
  accessToken: 'student.access.token',
  refreshToken: 'student.refresh.token',
  expiresAt: 4_000_000_000,
};

beforeEach(() => {
  readStudentContext.mockReset();
  readSavedSessionPage.mockReset();
  playerProps.mockReset();
  readStudentContext.mockResolvedValue({ session: SESSION, configured: true, mode: 'en' });
});

async function show() {
  render(await SavedPractisePage({ params }));
}

describe('the saved practise page', () => {
  it('gives the existing player the sitting, and sends its buttons back to Saved', async () => {
    const questions = [{ id: 'q1' }, { id: 'q2' }];
    const answers = [['q1', { chosenIdx: null, isCorrect: null, marked: false }]];
    readSavedSessionPage.mockResolvedValue({ state: 'ready', attemptId: ATTEMPT, questions, answers });

    await show();

    expect(readSavedSessionPage).toHaveBeenCalledWith(SESSION, ATTEMPT);
    expect(screen.getByTestId('player')).toBeInTheDocument();
    const props = playerProps.mock.calls[0][0];
    expect(props.attemptId).toBe(ATTEMPT);
    expect(props.questions).toBe(questions);
    expect(props.startedAnswers).toBe(answers);
    expect(props.nextHref).toBe('/saved');
    // No paper or test to review: the result page draws no review button.
    expect(props.reviewHref).toBeNull();
  });

  it('shows no player and says so for a finished sitting', async () => {
    readSavedSessionPage.mockResolvedValue({ state: 'finished', attemptId: ATTEMPT });
    await show();
    expect(screen.queryByTestId('player')).toBeNull();
    expect(screen.getByText(en['saved.sessionFinished'])).toBeInTheDocument();
  });

  it('shows no player for a sitting that is not available', async () => {
    readSavedSessionPage.mockResolvedValue({ state: 'missing' });
    await show();
    expect(screen.queryByTestId('player')).toBeNull();
    expect(screen.getByText(en['saved.sessionMissing'])).toBeInTheDocument();
  });

  it('shows no question at all while an exam is open', async () => {
    readSavedSessionPage.mockResolvedValue({ state: 'locked' });
    await show();
    expect(screen.queryByTestId('player')).toBeNull();
    expect(screen.getByText(en['saved.sessionLocked'])).toBeInTheDocument();
  });

  it('shows the shared read error, not an empty page, when a read failed', async () => {
    readSavedSessionPage.mockResolvedValue({ state: 'failed' });
    await show();
    expect(screen.queryByTestId('player')).toBeNull();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('reads nothing when Supabase is not set up', async () => {
    readStudentContext.mockResolvedValue({ session: null, configured: false, mode: 'en' });
    await show();
    expect(readSavedSessionPage).not.toHaveBeenCalled();
    expect(screen.queryByTestId('player')).toBeNull();
    expect(screen.getByText(en['player.notConfigured'])).toBeInTheDocument();
  });

  it('is in Hindi when the student reads Hindi', async () => {
    readStudentContext.mockResolvedValue({ session: SESSION, configured: true, mode: 'hi' });
    readSavedSessionPage.mockResolvedValue({ state: 'missing' });
    await show();
    expect(screen.getByText(dictionary.hi['saved.sessionMissing'])).toBeInTheDocument();
  });
});
