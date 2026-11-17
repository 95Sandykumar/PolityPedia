/**
 * Issue 46-teacher-setup-checklist, item 6: the student teacher page shows a
 * YouTube and an Instagram button as plain `<a rel="noopener">` links, and
 * nothing at all when the teacher set neither.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TeacherChannels } from '../teacher-channels';
import { TeacherPortfolio } from '../teacher-portfolio';
import type { PublicTeacher } from '@/lib/teachers/types';

const YT = 'https://www.youtube.com/@polityguru';

describe('TeacherChannels', () => {
  it('renders both as plain anchors that open in a new tab with rel noopener', () => {
    render(<TeacherChannels channels={{ youtubeChannelUrl: YT, instagramHandle: 'polity.guru' }} mode="en" />);
    const yt = screen.getByRole('link', { name: /youtube/i });
    const ig = screen.getByRole('link', { name: /instagram/i });
    expect(yt.getAttribute('href')).toBe(YT);
    expect(ig.getAttribute('href')).toBe('https://www.instagram.com/polity.guru/');
    for (const a of [yt, ig]) {
      expect(a.getAttribute('rel')).toContain('noopener');
      expect(a.getAttribute('target')).toBe('_blank');
    }
  });

  it('renders only the one that is set', () => {
    render(<TeacherChannels channels={{ youtubeChannelUrl: null, instagramHandle: 'abc' }} mode="en" />);
    expect(screen.queryByRole('link', { name: /youtube/i })).toBeNull();
    expect(screen.getByRole('link', { name: /instagram/i })).toBeTruthy();
  });

  it('renders nothing when neither is set', () => {
    const { container } = render(
      <TeacherChannels channels={{ youtubeChannelUrl: null, instagramHandle: null }} mode="en" />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('refuses a link that is not https or a handle that is not valid, even if it reaches the component', () => {
    const { container } = render(
      <TeacherChannels channels={{ youtubeChannelUrl: 'javascript:alert(1)', instagramHandle: 'bad handle' }} mode="en" />,
    );
    expect(container.innerHTML).toBe('');
  });
});

describe('TeacherPortfolio with channels', () => {
  const TEACHER: PublicTeacher = {
    userId: '44444444-4444-4444-8444-444444444444',
    identityMode: 'public',
    displayName: 'Polity Guru',
    avatarPath: 'https://x.supabase.co/storage/v1/object/public/avatars/u/avatar.webp?v=1',
    bioEn: null,
    bioHi: null,
    videosVisible: true,
  };

  it('shows the photo and the channel buttons on the teacher page', () => {
    render(
      <TeacherPortfolio
        teacher={TEACHER}
        following={false}
        channels={{ youtubeChannelUrl: YT, instagramHandle: null }}
      />,
    );
    expect(screen.getByRole('img', { name: 'Polity Guru' }).getAttribute('src')).toContain('/avatars/');
    expect(screen.getByRole('link', { name: /youtube/i }).getAttribute('href')).toBe(YT);
  });

  it('is unchanged when no channels are passed', () => {
    render(<TeacherPortfolio teacher={TEACHER} following={false} />);
    expect(screen.queryByRole('link', { name: /youtube|instagram/i })).toBeNull();
  });
});
