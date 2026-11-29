import { describe, expect, it } from 'vitest';
import {
  applyAnswerMarks,
  nextSubjectTopic,
  pickSubjectTopic,
  type SubjectPracticeTopic,
} from '@/lib/practice/subject-practice';
import { mapAnswerMarks, mapSubjectPracticeRows } from '@/lib/practice/subject-practice-read';
import { subjectPracticePath } from '@/lib/practice/subject-practice-path';

const EXAM = '11111111-1111-4111-8111-111111111111';
const SUBJECT = '22222222-2222-4222-8222-222222222222';
const TOPIC_A = '33333333-3333-4333-8333-333333333333';
const TOPIC_B = '44444444-4444-4444-8444-444444444444';
const TEACHER = '55555555-5555-4555-8555-555555555555';
const TEST = '66666666-6666-4666-8666-666666666666';

function topic(over: Partial<SubjectPracticeTopic> = {}): SubjectPracticeTopic {
  return {
    examId: EXAM,
    examNameEn: 'UGC NET',
    examNameHi: null,
    subjectId: SUBJECT,
    subjectNameEn: 'Political Theory',
    subjectNameHi: null,
    subjectPosition: 1,
    topicId: TOPIC_A,
    topicNameEn: 'Liberty',
    topicNameHi: null,
    topicPosition: 1,
    questionCount: 4,
    teacherId: TEACHER,
    testId: TEST,
    lastMissAt: null,
    touched: false,
    ...over,
  };
}

describe('pickSubjectTopic', () => {
  it('opens the topic with the newest miss', () => {
    const older = topic({ lastMissAt: '2026-01-01T00:00:00.000Z', touched: true });
    const newer = topic({
      topicId: TOPIC_B,
      topicNameEn: 'Equality',
      topicPosition: 2,
      lastMissAt: '2026-06-01T00:00:00.000Z',
      touched: true,
    });
    expect(pickSubjectTopic([older, newer])?.topicId).toBe(TOPIC_B);
  });

  it('opens the next untouched topic when nothing was missed', () => {
    const done = topic({ touched: true });
    const next = topic({
      topicId: TOPIC_B,
      topicNameEn: 'Equality',
      topicPosition: 2,
    });
    expect(pickSubjectTopic([next, done])?.topicId).toBe(TOPIC_B);
  });

  it('opens the first topic when every one was answered right', () => {
    const first = topic({ touched: true });
    const second = topic({
      topicId: TOPIC_B,
      topicNameEn: 'Equality',
      topicPosition: 2,
      touched: true,
    });
    expect(pickSubjectTopic([second, first])?.topicId).toBe(TOPIC_A);
  });
});

describe('nextSubjectTopic', () => {
  it('returns the following topic in syllabus order', () => {
    const first = topic();
    const second = topic({ topicId: TOPIC_B, topicNameEn: 'Equality', topicPosition: 2 });
    expect(nextSubjectTopic([second, first], TOPIC_A)?.topicId).toBe(TOPIC_B);
    expect(nextSubjectTopic([first, second], TOPIC_B)).toBeNull();
  });
});

describe('applyAnswerMarks', () => {
  it('keeps the later miss and marks a right answer as touched', () => {
    const [one] = applyAnswerMarks( [topic()], [
      { topicId: TOPIC_A, correct: false, at: '2026-01-01T00:00:00.000Z' },
      { topicId: TOPIC_A, correct: true, at: '2026-02-01T00:00:00.000Z' },
      { topicId: TOPIC_A, correct: false, at: '2026-03-01T00:00:00.000Z' },
    ]);
    expect(one.touched).toBe(true);
    expect(one.lastMissAt).toBe('2026-03-01T00:00:00.000Z');
  });
});

describe('mapSubjectPracticeRows', () => {
  it('counts live questions and drops an archived set', () => {
    const row = {
      topics: {
        id: TOPIC_A,
        subject_id: SUBJECT,
        teacher_id: null,
        name_en: 'Liberty',
        name_hi: null,
        position: 1,
        subjects: {
          id: SUBJECT,
          exam_id: EXAM,
          name_en: 'Political Theory',
          name_hi: null,
          position: 1,
          exams: { id: EXAM, name_en: 'UGC NET', name_hi: null },
        },
      },
      mock_tests: {
        id: TEST,
        archived_at: null,
        mock_sets: { status: 'live', archived_at: null, teacher_id: TEACHER },
      },
    };
    const live = mapSubjectPracticeRows([row, row]);
    expect(live).toHaveLength(1);
    expect(live[0].questionCount).toBe(2);
    expect(live[0].testId).toBe(TEST);

    const archived = mapSubjectPracticeRows([
      {
        ...row,
        mock_tests: { ...row.mock_tests, mock_sets: { status: 'live', archived_at: 'x', teacher_id: TEACHER } },
      },
    ]);
    expect(archived).toHaveLength(0);
  });
});

describe('mapAnswerMarks', () => {
  it('drops a row with no verdict', () => {
    expect(
      mapAnswerMarks([
        { is_correct: false, answered_at: '2026-01-01T00:00:00.000Z', questions: { topic_id: TOPIC_A } },
        { is_correct: null, answered_at: '2026-01-02T00:00:00.000Z', questions: { topic_id: TOPIC_A } },
      ]),
    ).toEqual([{ topicId: TOPIC_A, correct: false, at: '2026-01-01T00:00:00.000Z' }]);
  });
});

describe('subjectPracticePath', () => {
  it('opens practice for that topic and keeps the syllabus flag', () => {
    expect(subjectPracticePath(topic())).toBe(
      `/t/${TEACHER}/mocks/${TEST}/play?mode=practice&topic=${TOPIC_A}&syllabus=1`,
    );
  });
});
