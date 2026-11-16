'use client';

/**
 * The exam START SCREEN (ticket 59-start-screen-and-submit-confirm).
 *
 * The page above only READS: it knows how many questions and how long, and
 * whether a sitting is already open. Nothing is created and no clock runs
 * until the student taps Start, which posts to `/api/tests/<id>/start` and
 * gets the paper back. Only then is the player drawn.
 *
 * With a sitting already open the intro is skipped and the button says
 * Resume: the student has seen all of this, and the clock is already running.
 *
 * The question text is not on the page before Start, so the paper cannot be
 * read for free before the clock begins.
 */
import { useRef, useState } from 'react';
import { MockExamPlayer } from '@/components/mock-exam-player';
import { startExam, ExamRequestError } from '@/lib/exam/browser-exam-client';
import type { ExamIntro, ExamLoad } from '@/lib/exam/types';
import { plain, type LangMode, type MessageKey } from '@/lib/i18n';

const CARD = 'rounded-[10px] border border-border bg-card p-3';
const PRIMARY =
  'inline-flex min-h-12 items-center justify-center rounded-[10px] bg-primary px-5 ' +
  'text-base font-medium text-primary-foreground transition-colors duration-100 disabled:opacity-50';

/** `{n}` is replaced in every language line, so `both` mode stays right. */
function withN(key: MessageKey, mode: LangMode, n: number): string {
  return plain(key, mode).replace(/\{n\}/g, String(n));
}

export function ExamStart({
  intro,
  testId,
  topicId,
  mode,
  start,
  nextHref = null,
  reviewHref = null,
}: {
  intro: ExamIntro;
  testId: string;
  topicId: string | null;
  mode: LangMode;
  /** Injected by tests. The page leaves it out and gets the real POST. */
  start?: () => Promise<ExamLoad>;
  nextHref?: string | null;
  reviewHref?: string | null;
}) {
  const [loaded, setLoaded] = useState<ExamLoad | null>(null);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<'failed' | 'archived' | 'locked' | null>(null);
  // A ref latch: two taps in one tick both read the old `starting` state.
  const sending = useRef(false);

  async function onStart() {
    if (sending.current) return;
    sending.current = true;
    setStarting(true);
    setProblem(null);
    try {
      const got = await (start ?? (() => startExam({ testId, topicId })))();
      if (!got.attempt) {
        // The server read fine but no sitting could be opened: locked.
        setProblem('locked');
        sending.current = false;
        return;
      }
      setLoaded(got);
    } catch (cause) {
      setProblem(cause instanceof ExamRequestError && cause.status === 409 ? 'archived' : 'failed');
      sending.current = false;
    } finally {
      setStarting(false);
    }
  }

  if (loaded?.attempt) {
    return (
      <MockExamPlayer
        questions={loaded.questions}
        attemptId={loaded.attempt.id}
        testId={testId}
        topicId={topicId}
        deadlineAt={loaded.attempt.deadlineAt}
        mode={mode}
        examName={loaded.heading}
        marking={loaded.marking}
        startedAnswers={loaded.answers}
        revealed={loaded.revealed}
        score={loaded.attempt.score}
        nextHref={nextHref}
        reviewHref={reviewHref}
      />
    );
  }

  if (problem === 'archived' || problem === 'locked') {
    return (
      <p data-testid="start-locked" role="status" className={`${CARD} text-base leading-6`}>
        {plain(problem === 'archived' ? 'start.archived' : 'start.locked', mode)}
      </p>
    );
  }

  const resume = intro.state === 'resume';
  const { marksCorrect, marksWrong } = intro.marking;

  return (
    <div className="flex flex-col gap-3">
      {intro.heading ? (
        <p className="text-sm leading-5 text-muted-foreground">{intro.heading}</p>
      ) : null}

      {resume ? (
        <p data-testid="start-resume-note" className={`${CARD} text-base leading-6`}>
          {plain('start.resumeNote', mode)}
        </p>
      ) : (
        <ul className={`${CARD} flex flex-col gap-2 text-base leading-6`}>
          <li data-testid="start-questions">
            {withN('start.questions', mode, intro.questionCount)}
          </li>
          <li data-testid="start-minutes">{withN('start.minutes', mode, intro.durationMin)}</li>
          <li data-testid="start-marking" className="flex flex-col">
            <span>{withN('start.markRight', mode, marksCorrect)}</span>
            <span>
              {marksWrong < 0
                ? withN('start.markWrong', mode, Math.abs(marksWrong))
                : plain('start.markWrongNone', mode)}
            </span>
          </li>
          <li data-testid="start-no-pause" className="font-medium">
            {plain('start.noPause', mode)}
          </li>
        </ul>
      )}

      {problem === 'failed' ? (
        <p
          data-testid="start-failed"
          role="status"
          className={`${CARD} border-wrong text-sm text-wrong`}
        >
          {plain('start.failed', mode)}
        </p>
      ) : null}

      <button
        type="button"
        data-testid="start-button"
        onClick={() => void onStart()}
        disabled={starting}
        className={PRIMARY}
      >
        {plain(resume ? 'start.resume' : starting ? 'start.starting' : 'start.start', mode)}
      </button>
    </div>
  );
}
