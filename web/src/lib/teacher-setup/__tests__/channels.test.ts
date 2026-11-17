/**
 * Issue 46-teacher-setup-checklist: the channel normalisers.
 *
 * Pure string work, no network. These two functions are the app-side gate in
 * front of the CHECK constraints in 0067_teacher_setup.sql: what they return
 * must always satisfy the same patterns, so the database never has to refuse
 * something the form accepted.
 */
import { describe, expect, it } from 'vitest';
import { normalizeInstagramHandle, normalizeYouTubeChannelUrl } from '../channels';

const UC = 'UC' + 'a'.repeat(22);

describe('normalizeYouTubeChannelUrl', () => {
  it.each([
    ['https://www.youtube.com/@mohit', 'https://www.youtube.com/@mohit'],
    ['https://youtube.com/@mohit', 'https://youtube.com/@mohit'],
    ['http://www.youtube.com/@mohit', 'https://www.youtube.com/@mohit'],
    ['youtube.com/@mohit', 'https://youtube.com/@mohit'],
    ['www.youtube.com/@Mohit.Sir', 'https://www.youtube.com/@Mohit.Sir'],
    ['  https://www.youtube.com/@mohit/  ', 'https://www.youtube.com/@mohit'],
    ['https://www.youtube.com/@mohit?si=abc', 'https://www.youtube.com/@mohit'],
    ['https://m.youtube.com/@mohit', 'https://www.youtube.com/@mohit'],
    [`https://www.youtube.com/channel/${UC}`, `https://www.youtube.com/channel/${UC}`],
    [`youtube.com/channel/${UC}/`, `https://youtube.com/channel/${UC}`],
  ])('accepts %s', (input, expected) => {
    expect(normalizeYouTubeChannelUrl(input)).toEqual({ ok: true, value: expected });
  });

  it.each([
    'mohit',
    'https://example.com/@mohit',
    'https://www.youtube.com/watch?v=abcdefghijk',
    'https://www.youtube.com/@ab',
    'https://www.youtube.com/@has space',
    'https://www.youtube.com/channel/UCshort',
    'https://www.youtube.com/channel/XX' + 'a'.repeat(22),
    'https://evil.com/?u=https://www.youtube.com/@mohit',
    'javascript:alert(1)',
    'https://www.youtube.com/@' + 'a'.repeat(31),
  ])('refuses %j with a message', (input) => {
    const out = normalizeYouTubeChannelUrl(input);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error.length).toBeGreaterThan(10);
  });

  it('returns an empty value for null or blank so the field can be cleared', () => {
    expect(normalizeYouTubeChannelUrl(null)).toEqual({ ok: true, value: null });
    expect(normalizeYouTubeChannelUrl('  ')).toEqual({ ok: true, value: null });
  });

  it('never returns a value that fails the database pattern', () => {
    const db = /^https:\/\/(www\.)?youtube\.com\/(@[\w.-]{3,30}|channel\/UC[\w-]{22})$/;
    const out = normalizeYouTubeChannelUrl('youtube.com/@mohit_sir');
    expect(out.ok && db.test(out.value ?? '')).toBe(true);
  });
});

describe('normalizeInstagramHandle', () => {
  it.each([
    ['mohit', 'mohit'],
    ['@mohit', 'mohit'],
    ['@Mohit.Sir_1', 'mohit.sir_1'],
    ['https://www.instagram.com/mohit/', 'mohit'],
    ['instagram.com/Mohit', 'mohit'],
    ['http://instagram.com/mohit?igsh=xyz', 'mohit'],
    ['  @mohit  ', 'mohit'],
    ['https://www.instagram.com/mohit.sir/?hl=en', 'mohit.sir'],
  ])('accepts %s', (input, expected) => {
    expect(normalizeInstagramHandle(input)).toEqual({ ok: true, value: expected });
  });

  it.each([
    '@',
    'has space',
    'bad!chars',
    'a'.repeat(31),
    'https://www.instagram.com/reel/abc123/',
    'https://www.instagram.com/p/abc123/',
    'https://example.com/mohit',
    'https://www.youtube.com/@mohit',
  ])('refuses %j with a message', (input) => {
    const out = normalizeInstagramHandle(input);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error.length).toBeGreaterThan(10);
  });

  it('returns an empty value for null or blank so the field can be cleared', () => {
    expect(normalizeInstagramHandle(null)).toEqual({ ok: true, value: null });
    expect(normalizeInstagramHandle('')).toEqual({ ok: true, value: null });
  });
});
