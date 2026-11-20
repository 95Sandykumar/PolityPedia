/**
 * Issue 46-teacher-setup-checklist: the /teacher/setup screen.
 * 5 steps, each skippable, progress "3 of 5", EN and HI. Fake fetch and a fake
 * cropper, so no network, no canvas, no key.
 *
 * 87-alias-teacher-photo-privacy: an alias teacher has 4 steps, with no Photo
 * step and no file input, and a refusal from the route is shown in their own
 * language.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TeacherSetup } from '../teacher-setup';
import type { SetupFacts } from '@/lib/teacher-setup/progress';

const EMPTY: SetupFacts = {
  photoUrl: null,
  bioEn: null,
  bioHi: null,
  examCount: 0,
  youtubeChannelUrl: null,
  instagramHandle: null,
  batchCount: 0,
  setupDoneAt: null,
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function setup(facts: SetupFacts = EMPTY, over: Record<string, unknown> = {}) {
  const fetchImpl = vi.fn(async () => json({ ok: true }));
  const onDone = vi.fn();
  const crop = vi.fn(async () => new Blob([new Uint8Array(10)], { type: 'image/webp' }));
  render(
    <TeacherSetup facts={facts} fetchImpl={fetchImpl as never} cropPhoto={crop as never} onDone={onDone} {...over} />,
  );
  return { fetchImpl, onDone, crop };
}

afterEach(() => {
  document.cookie = 'pp_setup_seen=; max-age=0; path=/';
});

describe('TeacherSetup', () => {
  it('lists the five steps and shows progress', () => {
    setup({ ...EMPTY, photoUrl: 'https://x/a.webp', bioEn: 'bio', examCount: 1 });
    expect(screen.getByText('3 of 5 done')).toBeTruthy();
    for (const name of ['Photo', 'About you', 'Exams and next date', 'Channels', 'First batch and share link']) {
      expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    }
  });

  it('opens on the first step that is not done', () => {
    setup({ ...EMPTY, photoUrl: 'https://x/a.webp' });
    expect(screen.getByLabelText('About you (English)')).toBeTruthy();
  });

  it('marks the seen cookie so the first-sign-in redirect fires once', () => {
    setup();
    expect(document.cookie).toContain('pp_setup_seen=1');
  });

  it('every step can be skipped', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' })); // photo -> about
    expect(screen.getByLabelText('About you (English)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' })); // about -> exams
    expect(screen.getByRole('link', { name: 'Open exams and dates' }).getAttribute('href')).toBe('/teacher/profile');
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' })); // exams -> channels
    expect(screen.getByLabelText('YouTube channel link')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' })); // channels -> batch
    expect(screen.getByRole('link', { name: 'Open batches' }).getAttribute('href')).toBe('/teacher/batches');
  });

  it('saves the bio and counts the step as done', async () => {
    const { fetchImpl } = setup({ ...EMPTY, photoUrl: 'https://x/a.webp' });
    fireEvent.change(screen.getByLabelText('About you (English)'), { target: { value: 'I teach polity' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByText('2 of 5 done')).toBeTruthy());
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/teacher/setup');
    expect(JSON.parse(String(init.body))).toEqual({ action: 'about', bioEn: 'I teach polity', bioHi: '' });
  });

  it('saves channels and shows the server error text for a bad link', async () => {
    const { fetchImpl } = setup({ ...EMPTY, photoUrl: 'p', bioEn: 'b', examCount: 1 });
    fetchImpl.mockResolvedValueOnce(json({ error: 'Enter a YouTube channel link like youtube.com/@yourname', field: 'youtube' }, 400));
    fireEvent.change(screen.getByLabelText('YouTube channel link'), { target: { value: 'https://example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('youtube.com/@yourname');
    expect(screen.getByText('3 of 5 done')).toBeTruthy(); // unchanged
  });

  it('uploads a cropped photo as multipart and marks the step done', async () => {
    const { fetchImpl, crop } = setup();
    const file = new File([new Uint8Array(5)], 'me.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Choose photo'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText('1 of 5 done')).toBeTruthy());
    expect(crop).toHaveBeenCalledWith(file);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/teacher/photo');
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
  });

  it('refuses a file that is not an image without calling the server', async () => {
    const { fetchImpl } = setup();
    const file = new File([new Uint8Array(5)], 'x.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Choose photo'), { target: { files: [file] } });
    expect((await screen.findByRole('alert')).textContent).toContain('JPG, PNG or WebP');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('Done for now posts the dismissal and hands over to Home', async () => {
    const { fetchImpl, onDone } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Done for now' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ action: 'done' });
  });

  it('gives an alias teacher four steps and no photo input', () => {
    setup({ ...EMPTY, identityMode: 'alias' });
    expect(screen.getByText('0 of 4 done')).toBeTruthy();
    expect(screen.queryByText('Photo')).toBeNull();
    expect(screen.queryByLabelText('Choose photo')).toBeNull();
    // It opens on the first step it does have.
    expect(screen.getByLabelText('About you (English)')).toBeTruthy();
  });

  it('keeps the photo step when the mode could not be read, and shows the refusal', async () => {
    const { fetchImpl } = setup({ ...EMPTY, identityMode: null });
    fetchImpl.mockResolvedValueOnce(
      json({ error: 'Your page shows your alias, so a photo cannot be saved.', code: 'alias' }, 403),
    );
    const file = new File([new Uint8Array(5)], 'me.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Choose photo'), { target: { files: [file] } });
    expect((await screen.findByRole('alert')).textContent).toContain('Switch to your real name first');
    expect(screen.getByText('0 of 5 done')).toBeTruthy();
  });

  it('shows Hindi labels in Hindi mode', () => {
    setup(EMPTY, { mode: 'hi' });
    expect(screen.getByText('5 में से 0 पूरे')).toBeTruthy();
    expect(screen.getAllByText('फोटो').length).toBeGreaterThan(0);
  });
});
