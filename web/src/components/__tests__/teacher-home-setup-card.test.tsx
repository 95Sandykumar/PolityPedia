/**
 * Issue 46-teacher-setup-checklist: Home shows a "Finish setup" card until the
 * 5 steps are done or the teacher taps "Done for now".
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TeacherHome } from '../teacher-home';
import { computeSetupProgress, type SetupFacts } from '@/lib/teacher-setup/progress';
import { summarizeTeacherHome } from '@/lib/teacher-home/summary';

const SUMMARY = summarizeTeacherHome({
  teacher: { name: 'Mohit', status: 'approved' },
  papers: [],
  mocks: [],
  batches: [],
  notices: 0,
  videos: 0,
});

const FACTS: SetupFacts = {
  photoUrl: 'https://x/a.webp',
  bioEn: 'bio',
  bioHi: null,
  examCount: 1,
  youtubeChannelUrl: null,
  instagramHandle: null,
  batchCount: 0,
  setupDoneAt: null,
};

describe('TeacherHome setup card', () => {
  it('shows the card with "3 of 5 done" and a link to /teacher/setup', () => {
    render(<TeacherHome summary={SUMMARY} setup={computeSetupProgress(FACTS)} />);
    expect(screen.getByText('Finish setup')).toBeTruthy();
    expect(screen.getByText('3 of 5 done')).toBeTruthy();
    const link = screen.getByRole('link', { name: /continue setup/i });
    expect(link.getAttribute('href')).toBe('/teacher/setup');
  });

  it('is hidden after Done for now', () => {
    render(
      <TeacherHome
        summary={SUMMARY}
        setup={computeSetupProgress({ ...FACTS, setupDoneAt: '2026-11-17T10:00:00Z' })}
      />,
    );
    expect(screen.queryByText('Finish setup')).toBeNull();
  });

  it('is hidden when all five are done', () => {
    render(
      <TeacherHome
        summary={SUMMARY}
        setup={computeSetupProgress({ ...FACTS, youtubeChannelUrl: 'https://youtube.com/@abc', batchCount: 1 })}
      />,
    );
    expect(screen.queryByText('Finish setup')).toBeNull();
  });

  it('is hidden when the setup facts could not be read (null)', () => {
    render(<TeacherHome summary={SUMMARY} setup={null} />);
    expect(screen.queryByText('Finish setup')).toBeNull();
  });

  it('shows the Hindi strings in Hindi mode', () => {
    render(<TeacherHome summary={SUMMARY} setup={computeSetupProgress(FACTS)} mode="hi" />);
    expect(screen.getByText('सेटअप पूरा करें')).toBeTruthy();
    expect(screen.getByText('5 में से 3 पूरे')).toBeTruthy();
  });
});
