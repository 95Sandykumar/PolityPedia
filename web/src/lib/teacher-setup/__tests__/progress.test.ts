/**
 * Issue 46-teacher-setup-checklist: which of the 5 steps are done, whether
 * Home shows the "Finish setup" card, and whether a first sign-in is sent to
 * /teacher/setup. Pure functions, no network.
 */
import { describe, expect, it } from 'vitest';
import {
  SETUP_STEP_IDS,
  computeSetupProgress,
  shouldRedirectToSetup,
  type SetupFacts,
} from '../progress';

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

describe('computeSetupProgress', () => {
  it('has the five steps in order', () => {
    expect(SETUP_STEP_IDS).toEqual(['photo', 'about', 'exams', 'channels', 'batch']);
  });

  it('a brand new teacher is 0 of 5 and sees the card', () => {
    const p = computeSetupProgress(EMPTY);
    expect(p.doneCount).toBe(0);
    expect(p.total).toBe(5);
    expect(p.showCard).toBe(true);
    expect(p.steps.every((s) => !s.done)).toBe(true);
  });

  it('marks each step from its own fact', () => {
    const p = computeSetupProgress({
      ...EMPTY,
      photoUrl: 'https://x/a.webp',
      bioEn: 'I teach polity',
      examCount: 1,
    });
    expect(p.steps.map((s) => s.done)).toEqual([true, true, true, false, false]);
    expect(p.doneCount).toBe(3);
  });

  it('either bio language counts for About you', () => {
    expect(computeSetupProgress({ ...EMPTY, bioHi: 'namaste' }).steps[1].done).toBe(true);
    expect(computeSetupProgress({ ...EMPTY, bioEn: '   ' }).steps[1].done).toBe(false);
  });

  it('either channel counts for Channels', () => {
    expect(computeSetupProgress({ ...EMPTY, instagramHandle: 'x' }).steps[3].done).toBe(true);
    expect(
      computeSetupProgress({ ...EMPTY, youtubeChannelUrl: 'https://youtube.com/@abc' }).steps[3].done,
    ).toBe(true);
  });

  it('hides the card when all 5 are done', () => {
    const p = computeSetupProgress({
      photoUrl: 'u',
      bioEn: 'b',
      bioHi: null,
      examCount: 2,
      youtubeChannelUrl: null,
      instagramHandle: 'h',
      batchCount: 1,
      setupDoneAt: null,
    });
    expect(p.doneCount).toBe(5);
    expect(p.showCard).toBe(false);
  });

  it('hides the card after "Done for now", even at 0 of 5', () => {
    const p = computeSetupProgress({ ...EMPTY, setupDoneAt: '2026-11-17T10:00:00Z' });
    expect(p.showCard).toBe(false);
    expect(p.doneCount).toBe(0);
  });
});

describe('shouldRedirectToSetup', () => {
  it('sends a fresh teacher who has not been sent before', () => {
    expect(shouldRedirectToSetup({ facts: EMPTY, seen: false })).toBe(true);
  });
  it('only once: not when the seen marker exists', () => {
    expect(shouldRedirectToSetup({ facts: EMPTY, seen: true })).toBe(false);
  });
  it('not after Done for now', () => {
    expect(
      shouldRedirectToSetup({ facts: { ...EMPTY, setupDoneAt: '2026-11-17T10:00:00Z' }, seen: false }),
    ).toBe(false);
  });
  it('not for a teacher who already has something (an existing teacher before this shipped)', () => {
    expect(
      shouldRedirectToSetup({ facts: { ...EMPTY, examCount: 1, batchCount: 1 }, seen: false }),
    ).toBe(false);
  });
});
