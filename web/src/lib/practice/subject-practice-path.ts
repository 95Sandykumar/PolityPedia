/**
 * The practice URL for one syllabus topic. `syllabus=1` tells the result
 * page to offer the next topic in the same subject.
 */
import type { SubjectPracticeTopic } from '@/lib/practice/subject-practice';
import { mockPlayerPath } from '@/lib/set-access/types';

export const SYLLABUS_FLAG = 'syllabus';

export function subjectPracticePath(topic: Pick<SubjectPracticeTopic, 'teacherId' | 'testId' | 'topicId'>): string {
  const path = mockPlayerPath(topic.teacherId, topic.testId, {
    mode: 'practice',
    topicId: topic.topicId,
  });
  return `${path}&${SYLLABUS_FLAG}=1`;
}

/** True when the play URL asked for the subject-practice end screen. */
export function isSyllabusPractice(raw: unknown): boolean {
  return raw === '1' || (Array.isArray(raw) && raw[0] === '1');
}
