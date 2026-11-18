/**
 * The shape of "Your progress" in Me (issue 70b-progress-in-me, slice 2 of 2
 * of ticket 70).
 *
 * One object for the whole section, because the database hands it over as ONE
 * ROW of ONE call (`public.student_progress()`, 0073, design constraint B8).
 * Nothing here is worked out in TypeScript: every number below is the number
 * Postgres counted, so the streak cannot say 3 on the server and 2 on the
 * phone.
 *
 * Types only. No import, so a server reader and a client component can both
 * hold this without pulling either one into the other's bundle.
 */

/** One day of the activity strip. */
export interface ProgressDay {
  /** The India day, `YYYY-MM-DD`. The strip runs oldest first. */
  day: string;
  /** How many questions were answered that day. A quiet day is 0, never absent. */
  answered: number;
}

/**
 * The signed-in student's own progress.
 *
 * A brand new student is REAL ZEROS plus 14 zero days, not an absence: the
 * function always returns a row, so "nothing yet" and "could not load" stay
 * two different answers all the way to the screen (issue 54a).
 */
export interface StudentProgress {
  /** Submitted sittings. An open one is not a test taken. */
  testsTaken: number;
  /** Questions with a chosen option. A question only marked for later is not one. */
  answersGiven: number;
  /** How many of those were right. */
  answersRight: number;
  /** Rounded whole percent, 0 when nothing is answered yet. */
  accuracyPercent: number;
  /** India days in a row with at least one answered question. */
  currentStreak: number;
  /** The last 14 India days, oldest first. */
  activity: ProgressDay[];
}
