/**
 * POST /api/saved/review, the decision logic (issue 74-spaced-repetition).
 *
 * The client is a FAKE: no network call, no key (web/CLAUDE.md). Same order of
 * checks as `handleSaved`: who is asking, then config, then the body.
 */
import { describe, expect, it, vi } from 'vitest';
import { handleReview } from '../review-route';
import { readReviewWrite, type SavedClient } from '../types';
import type { AuthSession } from '@/lib/auth/types';

const Q1 = '22222222-2222-4222-8222-222222222221';

const SESSION: AuthSession = {
  userId: '33333333-3333-4333-8333-333333333333',
  accessToken: 'student-token',
  refreshToken: 'student-refresh',
  role: 'student',
};

function client(overrides: Partial<SavedClient> = {}): SavedClient {
  return {
    isConfigured: () => true,
    list: vi.fn(async () => []),
    save: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    review: vi.fn(async () => {}),
    ...overrides,
  };
}

describe('readReviewWrite', () => {
  it('keeps the two fields and drops everything else, a userId included', () => {
    expect(readReviewWrite({ questionId: Q1, correct: true, userId: 'x', tag: 'marked' })).toEqual({
      questionId: Q1,
      correct: true,
    });
  });

  it('refuses a bad id, a string boolean and a non-object', () => {
    expect(readReviewWrite({ questionId: 'q1', correct: true })).toBeNull();
    expect(readReviewWrite({ questionId: Q1, correct: 'true' })).toBeNull();
    expect(readReviewWrite({ questionId: Q1 })).toBeNull();
    expect(readReviewWrite(null)).toBeNull();
    expect(readReviewWrite([Q1])).toBeNull();
  });
});

describe('handleReview', () => {
  it('turns away a caller who is not signed in, before the body', async () => {
    const review = vi.fn(async () => {});
    const reply = await handleReview({
      body: { questionId: Q1, correct: true },
      session: null,
      client: client({ review }),
    });
    expect(reply.status).toBe(401);
    expect(review).not.toHaveBeenCalled();
  });

  it('says so when Supabase is not set up', async () => {
    const reply = await handleReview({
      body: { questionId: Q1, correct: true },
      session: SESSION,
      client: client({ isConfigured: () => false }),
    });
    expect(reply.status).toBe(503);
  });

  it('answers 400 for a bad body and writes nothing', async () => {
    const review = vi.fn(async () => {});
    const reply = await handleReview({
      body: { questionId: 'nope', correct: true },
      session: SESSION,
      client: client({ review }),
    });
    expect(reply.status).toBe(400);
    expect(review).not.toHaveBeenCalled();
  });

  it('passes the answer to the client and echoes it', async () => {
    const review = vi.fn(async () => {});
    const reply = await handleReview({
      body: { questionId: Q1, correct: true },
      session: SESSION,
      client: client({ review }),
    });
    expect(review).toHaveBeenCalledWith(Q1, true);
    expect(reply).toEqual({ status: 200, body: { ok: true } });
  });

  it('answers 502 with a fixed word when the client throws, never the message', async () => {
    const reply = await handleReview({
      body: { questionId: Q1, correct: false },
      session: SESSION,
      client: client({
        review: async () => {
          throw new Error('row-level security policy "saved_questions_update_own"');
        },
      }),
    });
    expect(reply.status).toBe(502);
    expect(JSON.stringify(reply.body)).not.toMatch(/policy|row-level/i);
  });
});
