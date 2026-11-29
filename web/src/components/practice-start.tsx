'use client';

/**
 * The practice and past-paper INTRO (ticket 59-start-screen-and-submit-confirm).
 *
 * The page above only READS. The `attempts` row is created when the student
 * taps Start, which posts to `/api/attempts/start`; with a sitting already
 * open the intro is skipped and the button says Resume (the same post, which
 * resumes). The questions arrive as a prop as they always did, because
 * practice shows the answer after every tap by design (D3), so nothing here
 * is a secret.
 */
import { useRef, useState } from 'react';
import { PracticePlayer } from '@/components/practice-player';
import { startAttempt, type AttemptTarget } from '@/lib/attempts/browser-attempts-client';
import type { Attempt, AttemptAnswer } from '@/lib/attempts/types';
import { plain, type LangMode } from '@/lib/i18n';
import type { Marking } from '@/lib/practice/types';
import type { Question } from '@/lib/questions/types';

const CARD = 'rounded-[10px] border border-border bg-card p-3';
const PRIMARY =
  'inline-flex min-h-12 items-center justify-center rounded-[10px] bg-primary px-5 ' +
  'text-base font-medium text-primary-foreground transition-colors duration-100 disabled:opacity-50';

export function PracticeStart({
  questions,
  resume,
  target,
  mode,
  examName,
  marking,
  start,
  nextHref = null,
  nextLabel = null,
  topicName = null,
  reviewHref = null,
}: {
  questions: readonly Question[];
  /** True when a sitting is already open: skip the intro, say Resume. */
  resume: boolean;
  /** What to start: one test or one paper, and an optional topic. */
  target: AttemptTarget;
  mode: LangMode;
  examName?: string;
  marking?: Marking;
  /** Injected by tests. The page leaves it out and gets the real POST. */
  start?: () => Promise<{ attempt: Attempt; answers: [string, AttemptAnswer][] }>;
  nextHref?: string | null;
  nextLabel?: string | null;
  topicName?: string | null;
  reviewHref?: string | null;
}) {
  const [began, setBegan] = useState<{
    attempt: Attempt;
    answers: [string, AttemptAnswer][];
  } | null>(null);
  const [starting, setStarting] = useState(false);
  const [failed, setFailed] = useState(false);
  // A ref latch: two taps in one tick both read the old `starting` state.
  const sending = useRef(false);

  async function onStart() {
    if (sending.current) return;
    sending.current = true;
    setStarting(true);
    setFailed(false);
    try {
      setBegan(await (start ?? (() => startAttempt(target)))());
    } catch {
      setFailed(true);
      sending.current = false;
    } finally {
      setStarting(false);
    }
  }

  if (began) {
    return (
      <PracticePlayer
        questions={questions}
        attemptId={began.attempt.id}
        mode={mode}
        examName={examName}
        marking={marking}
        startedAnswers={began.answers}
        nextHref={nextHref}
        nextLabel={nextLabel}
        topicName={topicName}
        reviewHref={reviewHref}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {examName ? <p className="text-sm leading-5 text-muted-foreground">{examName}</p> : null}

      {resume ? (
        <p data-testid="start-resume-note" className={`${CARD} text-base leading-6`}>
          {plain('start.resumeNote', mode)}
        </p>
      ) : (
        <p data-testid="start-practice-intro" className={`${CARD} text-base leading-6`}>
          {plain('start.practiceIntro', mode).replace(/\{n\}/g, String(questions.length))}
        </p>
      )}

      {failed ? (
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
