/**
 * "Practice this subject" (LearnHarness-shaped, pattern only).
 *
 * The student picks an exam and a syllabus subject. This file picks which
 * topic to open, and which topic comes after it. No agent, no graph: the
 * sitting is the practice player that already exists.
 *
 * Pure. The reads live in `subject-practice-read.ts`.
 */

/** One topic the student can practise, with the sitting it starts. */
export interface SubjectPracticeTopic {
  examId: string;
  examNameEn: string;
  examNameHi: string | null;
  subjectId: string;
  subjectNameEn: string;
  subjectNameHi: string | null;
  subjectPosition: number;
  topicId: string;
  topicNameEn: string;
  topicNameHi: string | null;
  topicPosition: number;
  questionCount: number;
  /** Teacher who owns the live set the sitting opens. */
  teacherId: string;
  /** Live test that holds this topic's questions. */
  testId: string;
  /**
   * When the student last got a question on this topic wrong, ISO time.
   * Null when they have never missed one.
   */
  lastMissAt: string | null;
  /** True once they have chosen an option on this topic. */
  touched: boolean;
}

/** Syllabus order inside one subject: position, then English name. */
export function bySyllabusOrder(a: SubjectPracticeTopic, b: SubjectPracticeTopic): number {
  return a.topicPosition - b.topicPosition || a.topicNameEn.localeCompare(b.topicNameEn);
}

/**
 * The topic to open.
 *
 * A miss wins: the topic whose latest wrong answer is the newest. With no
 * misses, the next topic in syllabus order the student has not answered yet.
 * When every topic has been answered and none were missed, the first in
 * syllabus order, so the button still starts a sitting.
 */
export function pickSubjectTopic(
  topics: readonly SubjectPracticeTopic[],
): SubjectPracticeTopic | null {
  if (topics.length === 0) return null;
  const missed = topics.filter((one) => one.lastMissAt !== null);
  if (missed.length > 0) {
    return [...missed].sort(
      (a, b) =>
        (b.lastMissAt ?? '').localeCompare(a.lastMissAt ?? '') || bySyllabusOrder(a, b),
    )[0];
  }
  const ordered = [...topics].sort(bySyllabusOrder);
  return ordered.find((one) => !one.touched) ?? ordered[0];
}

/**
 * The topic after `currentId` in syllabus order, or null at the end of the
 * subject. Unknown current id starts at the first topic.
 */
export function nextSubjectTopic(
  topics: readonly SubjectPracticeTopic[],
  currentId: string,
): SubjectPracticeTopic | null {
  const ordered = [...topics].sort(bySyllabusOrder);
  if (ordered.length === 0) return null;
  const at = ordered.findIndex((one) => one.topicId === currentId);
  if (at < 0) return ordered[0];
  return ordered[at + 1] ?? null;
}

/** One wrong or right answer, folded onto a topic. */
export interface TopicAnswerMark {
  topicId: string;
  correct: boolean;
  /** ISO time. Compared as text, which is safe for UTC timestamps. */
  at: string;
}

/**
 * Copy `topics` with `touched` and `lastMissAt` filled from the student's
 * own answers. A later miss replaces an earlier one. A right answer marks
 * the topic touched and does not clear a miss.
 */
export function applyAnswerMarks(
  topics: readonly SubjectPracticeTopic[],
  answers: readonly TopicAnswerMark[],
): SubjectPracticeTopic[] {
  const touch = new Set<string>();
  const miss = new Map<string, string>();
  for (const answer of answers) {
    touch.add(answer.topicId);
    if (!answer.correct) {
      const earlier = miss.get(answer.topicId);
      if (earlier === undefined || answer.at > earlier) miss.set(answer.topicId, answer.at);
    }
  }
  return topics.map((one) => ({
    ...one,
    touched: one.touched || touch.has(one.topicId),
    lastMissAt: miss.get(one.topicId) ?? one.lastMissAt,
  }));
}
