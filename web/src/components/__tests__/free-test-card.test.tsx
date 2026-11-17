/**
 * Issue 68-free-test-card-and-mock-list-cleanup: the "Start your free test"
 * card on Home.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FreeTestCard } from '../free-test-card';

const TEACHER = '11111111-1111-4111-8111-111111111111';
const TEST = '33333333-3333-4333-8333-333333333333';
const SAMPLE = { testId: TEST, teacherId: TEACHER, title: 'Polity Test 1' };

describe('FreeTestCard', () => {
  it('links to the free sample test player, in practice mode', () => {
    render(<FreeTestCard sample={SAMPLE} />);

    const link = screen.getByRole('link', { name: /start your free test/i });
    expect(link.getAttribute('href')).toBe(`/t/${TEACHER}/mocks/${TEST}/play?mode=practice`);
  });

  it('shows the test name and never prefetches the link (B3)', () => {
    render(<FreeTestCard sample={SAMPLE} />);

    expect(screen.getByText('Polity Test 1')).toBeTruthy();
    // next/link prefetch={false} leaves no data-prefetch marker on the anchor.
    expect(screen.getByRole('link').getAttribute('data-prefetch')).not.toBe('true');
  });

  it('speaks Hindi in hi mode', () => {
    render(<FreeTestCard sample={SAMPLE} mode="hi" />);

    expect(screen.getByRole('link', { name: 'अपना मुफ़्त टेस्ट शुरू करें' })).toBeTruthy();
  });
});
