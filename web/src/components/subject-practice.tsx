'use client';

/**
 * "Practice this subject" on the Practice tab.
 *
 * The student picks an exam and a subject. The link opens the topic the
 * picker chose, on the practice route that already exists. This component
 * does not start a sitting: the play page still waits for Start.
 */
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { CARD, SectionTitle } from '@/components/student-ui';
import { plain, type LangMode } from '@/lib/i18n';
import { pickSubjectTopic, type SubjectPracticeTopic } from '@/lib/practice/subject-practice';
import { subjectPracticePath } from '@/lib/practice/subject-practice-path';
import { nameOf } from '@/lib/taxonomy/types';
import { ListChecks } from 'lucide-react';

const FIELD = 'flex min-h-12 w-full items-center rounded-[10px] border border-border bg-card px-3 text-base';

export function SubjectPractice({
  topics,
  mode,
}: {
  topics: readonly SubjectPracticeTopic[];
  mode: LangMode;
}) {
  const exams = useMemo(() => {
    const seen = new Map<string, SubjectPracticeTopic>();
    for (const one of topics) if (!seen.has(one.examId)) seen.set(one.examId, one);
    return [...seen.values()];
  }, [topics]);

  const [examId, setExamId] = useState(exams[0]?.examId ?? '');
  const subjects = useMemo(() => {
    const seen = new Map<string, SubjectPracticeTopic>();
    for (const one of topics) {
      if (one.examId === examId && !seen.has(one.subjectId)) seen.set(one.subjectId, one);
    }
    return [...seen.values()];
  }, [topics, examId]);
  const [subjectId, setSubjectId] = useState(subjects[0]?.subjectId ?? '');

  const subjectNow = subjects.some((one) => one.subjectId === subjectId)
    ? subjectId
    : (subjects[0]?.subjectId ?? '');

  const chosen = pickSubjectTopic(topics.filter((one) => one.subjectId === subjectNow));
  if (exams.length === 0 || !chosen) return null;

  return (
    <div className="flex flex-col gap-3">
      <SectionTitle Icon={ListChecks} titleKey="practice.subjectTitle" mode={mode} />
      <p className="text-sm leading-5 text-muted-foreground">{plain('practice.subjectHint', mode)}</p>
      <div className={`${CARD} flex flex-col gap-3 p-3`}>
        <label className="flex flex-col gap-1 text-sm font-medium">
          {plain('practice.exam', mode)}
          <select
            className={FIELD}
            value={examId}
            onChange={(event) => {
              setExamId(event.target.value);
              setSubjectId('');
            }}
          >
            {exams.map((one) => (
              <option key={one.examId} value={one.examId}>
                {nameOf({ nameEn: one.examNameEn, nameHi: one.examNameHi }, mode)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          {plain('practice.subject', mode)}
          <select
            className={FIELD}
            value={subjectNow}
            onChange={(event) => setSubjectId(event.target.value)}
          >
            {subjects.map((one) => (
              <option key={one.subjectId} value={one.subjectId}>
                {nameOf({ nameEn: one.subjectNameEn, nameHi: one.subjectNameHi }, mode)}
              </option>
            ))}
          </select>
        </label>
        <Link
          href={subjectPracticePath(chosen)}
          prefetch={false}
          className="inline-flex min-h-12 items-center justify-center rounded-[10px] bg-primary px-5 text-base font-medium text-primary-foreground"
        >
          {plain('practice.start', mode)}
        </Link>
      </div>
    </div>
  );
}
