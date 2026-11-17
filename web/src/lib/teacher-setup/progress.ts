/**
 * Setup checklist progress (issue 46-teacher-setup-checklist).
 *
 * Pure. A step is DONE when the teacher's own data shows it, so the checklist
 * can never disagree with the screens it links to (no second copy of "done").
 * Skipping a step is just leaving it: it stays undone and counts as 0 for it.
 */
/**
 * Set by the setup page when it opens. Its presence is "this teacher was
 * already sent here once", so the first-sign-in redirect fires one time.
 */
export const SETUP_SEEN_COOKIE = 'pp_setup_seen';

export const SETUP_STEP_IDS =['photo', 'about', 'exams', 'channels', 'batch'] as const;
export type SetupStepId = (typeof SETUP_STEP_IDS)[number];

export interface SetupFacts {
  photoUrl: string | null;
  bioEn: string | null;
  bioHi: string | null;
  /** Rows in teacher_exams for this teacher. */
  examCount: number;
  youtubeChannelUrl: string | null;
  instagramHandle: string | null;
  /** Non-archived batches. */
  batchCount: number;
  setupDoneAt: string | null;
}

export interface SetupProgress {
  steps: Array<{ id: SetupStepId; done: boolean }>;
  doneCount: number;
  total: number;
  /** Home shows the "Finish setup" card. */
  showCard: boolean;
}

const filled = (value: string | null): boolean => value !== null && value.trim() !== '';

export function computeSetupProgress(facts: SetupFacts): SetupProgress {
  const done: Record<SetupStepId, boolean> = {
    photo: filled(facts.photoUrl),
    about: filled(facts.bioEn) || filled(facts.bioHi),
    exams: facts.examCount > 0,
    channels: filled(facts.youtubeChannelUrl) || filled(facts.instagramHandle),
    batch: facts.batchCount > 0,
  };
  const steps = SETUP_STEP_IDS.map((id) => ({ id, done: done[id] }));
  const doneCount = steps.filter((s) => s.done).length;
  return {
    steps,
    doneCount,
    total: SETUP_STEP_IDS.length,
    showCard: facts.setupDoneAt === null && doneCount < SETUP_STEP_IDS.length,
  };
}

/**
 * The first sign-in lands on /teacher/setup ONCE. Three things stop it:
 * the `seen` marker (set when the setup page opens), "Done for now", and a
 * teacher who already has something set up (an account older than this
 * feature must not be pulled into a checklist).
 */
export function shouldRedirectToSetup(input: { facts: SetupFacts; seen: boolean }): boolean {
  if (input.seen) return false;
  if (input.facts.setupDoneAt !== null) return false;
  return computeSetupProgress(input.facts).doneCount === 0;
}
