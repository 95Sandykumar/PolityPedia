/**
 * The play pages, as a START screen (ticket 59-start-screen-and-submit-confirm).
 *
 *  * A page view reads and does not write: the exam page calls the intro read
 *    (never `readExamLoad`, which starts the clock), and the practice pages
 *    pass `start: false`.
 *  * A locked test says "This test is locked", never "Exam mode is not set up
 *    yet". An archived test says so; an archived SET does not.
 *  * An open sitting reaches the screen as `resume`.
 *
 * Every reader is faked and the start screens are stubs, so nothing here
 * touches the network and no real key exists in the suite (web/CLAUDE.md).
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { markingOf } from '@/lib/practice/types';

const TEACHER = '44444444-4444-4444-8444-444444444444';
const TEST = '66666666-6666-4666-8666-666666666666';
const PAPER = '55555555-5555-4555-8555-555555555555';

const readStudentContext = vi.fn();
const readExamIntro = vi.fn();
const readExamLoad = vi.fn();
const readMockPracticeData = vi.fn();
const readPracticeData = vi.fn();

vi.mock('@/lib/follows/student-page', () => ({ readStudentContext: () => readStudentContext() }));
vi.mock('@/lib/exam/student-page', () => ({
  readExamIntro: (...a: unknown[]) => readExamIntro(...a),
  readExamLoad: (...a: unknown[]) => readExamLoad(...a),
}));
vi.mock('@/lib/practice/student-page', () => ({
  readMockPracticeData: (...a: unknown[]) => readMockPracticeData(...a),
}));
vi.mock('@/lib/attempts/student-page', () => ({
  readPracticeData: (...a: unknown[]) => readPracticeData(...a),
  examNameOf: () => 'CUET PG',
}));
vi.mock('@/lib/papers/teacher-page', () => ({ readLivePapers: async () => [] }));
vi.mock('@/lib/teacher-exams/teacher-page', () => ({ readExamCatalogue: async () => [] }));
vi.mock('@/components/exam-start', () => ({
  ExamStart: ({ intro }: { intro: { state: string } }) => (
    <p data-testid="exam-start">{intro.state}</p>
  ),
}));
vi.mock('@/components/practice-start', () => ({
  PracticeStart: ({ resume }: { resume: boolean }) => (
    <p data-testid="practice-start">{resume ? 'resume' : 'fresh'}</p>
  ),
}));

const { default: MockPlayerPage } = await import(
  '@/app/(student)/t/[teacherId]/mocks/[testId]/play/page'
);
const { default: PaperPlayPage } = await import(
  '@/app/(student)/t/[teacherId]/papers/[paperId]/play/page'
);

const SESSION = {
  userId: '22222222-2222-4222-8222-222222222222',
  accessToken: 'a',
  refreshToken: 'r',
  expiresAt: 4_000_000_000,
};

function intro(state: string) {
  return {
    state,
    questionCount: 10,
    durationMin: 60,
    marking: markingOf(null),
    heading: 'Mock',
  };
}

function practiceData(over: Record<string, unknown> = {}) {
  return {
    questions: [{ id: 'q1' }],
    attempt: null,
    answers: [],
    marking: markingOf(null),
    heading: 'Mock',
    examOpen: false,
    archived: false,
    readFailed: false,
    ...over,
  };
}

const mockPage = (mode: 'exam' | 'practice') =>
  MockPlayerPage({
    params: Promise.resolve({ teacherId: TEACHER, testId: TEST }),
    searchParams: Promise.resolve({ mode }),
  });

beforeEach(() => {
  readStudentContext
    .mockReset()
    .mockResolvedValue({ session: SESSION, configured: true, mode: 'en' });
  readExamIntro.mockReset().mockResolvedValue(intro('ready'));
  readExamLoad.mockReset();
  readMockPracticeData.mockReset().mockResolvedValue(practiceData());
  readPracticeData.mockReset().mockResolvedValue({ questions: [{ id: 'q1' }], attempt: null, answers: [] });
});

describe('a page view writes nothing', () => {
  it('the exam page reads the intro and never the load that starts the clock', async () => {
    render(await mockPage('exam'));

    expect(screen.getByTestId('exam-start')).toHaveTextContent('ready');
    expect(readExamIntro).toHaveBeenCalledTimes(1);
    expect(readExamLoad).not.toHaveBeenCalled();
  });

  it('the practice page reads with start: false', async () => {
    render(await mockPage('practice'));

    expect(readMockPracticeData.mock.calls[0][2]).toMatchObject({ start: false });
    expect(screen.getByTestId('practice-start')).toHaveTextContent('fresh');
  });

  it('the paper page reads with start: false', async () => {
    render(await PaperPlayPage({ params: Promise.resolve({ teacherId: TEACHER, paperId: PAPER }) }));

    expect(readPracticeData.mock.calls[0][3]).toEqual({ start: false });
    expect(screen.getByTestId('practice-start')).toHaveTextContent('fresh');
  });
});

describe('resume', () => {
  it('an open exam sitting reaches the screen as resume', async () => {
    readExamIntro.mockResolvedValue(intro('resume'));
    render(await mockPage('exam'));
    expect(screen.getByTestId('exam-start')).toHaveTextContent('resume');
  });

  it('an open practice sitting reaches the screen as resume', async () => {
    readMockPracticeData.mockResolvedValue(practiceData({ attempt: { id: 'a1' } }));
    render(await mockPage('practice'));
    expect(screen.getByTestId('practice-start')).toHaveTextContent('resume');
  });
});

describe('locked and archived wording', () => {
  it('a locked exam test says "This test is locked", not "not set up yet"', async () => {
    readExamIntro.mockResolvedValue(intro('locked'));
    const { container } = render(await mockPage('exam'));

    expect(container.textContent).toContain('This test is locked');
    expect(container.textContent).not.toContain('Exam mode is not set up yet');
  });

  it('a locked practice test says the same', async () => {
    readMockPracticeData.mockResolvedValue(practiceData({ questions: [] }));
    const { container } = render(await mockPage('practice'));

    expect(container.textContent).toContain('This test is locked');
    expect(container.textContent).not.toContain('Practice is not set up yet');
  });

  it('an archived exam test says it is archived', async () => {
    readExamIntro.mockResolvedValue(intro('archived'));
    const { container } = render(await mockPage('exam'));
    expect(container.textContent).toContain('archived by the teacher');
  });

  it('an archived practice test says it is archived', async () => {
    readMockPracticeData.mockResolvedValue(practiceData({ questions: [], archived: true }));
    const { container } = render(await mockPage('practice'));
    expect(container.textContent).toContain('archived by the teacher');
  });

  it('an archived test with an open sitting still lets the student resume', async () => {
    readMockPracticeData.mockResolvedValue(
      practiceData({ archived: true, attempt: { id: 'a1' } }),
    );
    render(await mockPage('practice'));
    expect(screen.getByTestId('practice-start')).toHaveTextContent('resume');
  });

  it('a failed read says it could not start, not locked', async () => {
    readExamIntro.mockResolvedValue(intro('error'));
    const { container } = render(await mockPage('exam'));
    expect(container.textContent).toContain('Could not start');
    expect(container.textContent).not.toContain('locked');
  });

  it('speaks Hindi', async () => {
    readStudentContext.mockResolvedValue({ session: SESSION, configured: true, mode: 'hi' });
    readExamIntro.mockResolvedValue(intro('locked'));
    const { container } = render(await mockPage('exam'));
    expect(container.textContent).toContain('यह टेस्ट लॉक है');
  });
});

describe('a failed open-sitting look-up on the paper page', () => {
  it('says "Could not start", not "No questions yet" and not a Start button', async () => {
    readPracticeData.mockResolvedValue({
      questions: [{ id: 'q1' }],
      attempt: null,
      answers: [],
      readFailed: true,
    });
    const { container } = render(
      await PaperPlayPage({ params: Promise.resolve({ teacherId: TEACHER, paperId: PAPER }) }),
    );

    expect(container.textContent).toContain('Could not start');
    expect(screen.queryByTestId('practice-start')).toBeNull();
  });
});
