/**
 * The Home countdown card (issue 71-exam-countdown-own-exam).
 *
 * Definition of done: "N days left" for the nearest future date among the
 * followed teachers' dates for the STUDENT'S OWN exams. The reader picks the
 * row; this proves the card draws it, and that it says whose date it is. The
 * date is a TEACHER'S date, not an official one, so the teacher name sits next
 * to it (design constraint).
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HomeExamCard } from '../home-exam-card';
import type { NextExam } from '@/lib/teacher-exams/types';

const NET: NextExam = {
  label: 'NET',
  nameEn: 'UGC NET Political Science',
  nameHi: 'यूजीसी नेट राजनीति विज्ञान',
  date: '2026-12-18',
};

describe('HomeExamCard', () => {
  it('counts the days left and names the teacher whose date it is', () => {
    render(<HomeExamCard exam={NET} teacherName="Polity Guru" daysLeft={17} mode="en" />);

    expect(screen.getByText('17')).toBeTruthy();
    expect(screen.getByText('days left')).toBeTruthy();
    expect(screen.getByText('NET')).toBeTruthy();
    expect(screen.getByText(/Polity Guru/)).toBeTruthy();
    expect(screen.getByText(/18 Dec/)).toBeTruthy();
  });

  it('says "day left" once, not "1 days left"', () => {
    render(<HomeExamCard exam={NET} teacherName="Polity Guru" daysLeft={1} mode="en" />);

    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('day left')).toBeTruthy();
  });

  it('says the exam is today instead of "0 days left"', () => {
    render(<HomeExamCard exam={NET} teacherName="Polity Guru" daysLeft={0} mode="en" />);

    expect(screen.getByText('Exam day is today')).toBeTruthy();
    expect(screen.queryByText('0')).toBeNull();
  });

  it('is Hindi end to end in hi mode, with the day still in Latin digits', () => {
    const noLabel: NextExam = { ...NET, label: null };
    render(<HomeExamCard exam={noLabel} teacherName="Polity Guru" daysLeft={17} mode="hi" />);

    expect(screen.getByText('यूजीसी नेट राजनीति विज्ञान')).toBeTruthy();
    expect(screen.getByText('दिन बाकी')).toBeTruthy();
    expect(screen.getByText('17')).toBeTruthy();
    expect(screen.getByText(/18 दिस/)).toBeTruthy();
  });
});
