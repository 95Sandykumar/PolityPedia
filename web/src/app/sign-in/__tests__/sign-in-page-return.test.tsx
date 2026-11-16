/**
 * Issue 65-join-link-survives-sign-in: `/sign-in?next=` reaches the form.
 *
 * The page reads the query on the server, so a hostile value is dropped before
 * the form sees it (the form checks again). Supabase is faked.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/auth/supabase-auth-client', () => ({
  createSupabaseAuthClient: () => ({ isConfigured: () => true }),
}));

const { default: SignInPage } = await import('../page');

async function renderPage(search: { error?: string | string[]; next?: string | string[] }) {
  render(await SignInPage({ searchParams: Promise.resolve(search) }));
}

const google = () => screen.getByRole('link', { name: 'Continue with Google' });

describe('/sign-in?next=', () => {
  it('hands a join link to the form, so Google gets it too', async () => {
    await renderPage({ next: '/join/ABC234' });
    expect(google()).toHaveAttribute('href', '/auth/google?next=%2Fjoin%2FABC234');
  });

  it.each([['//evil.com'], ['https://evil.com'], ['javascript:alert(1)'], ['/\evil.com'], ['/%2F%2Fevil.com']])(
    'drops the hostile value %s',
    async (hostile) => {
      await renderPage({ next: hostile });
      expect(google()).toHaveAttribute('href', '/auth/google');
    },
  );

  it('drops a repeated ?next= (an array)', async () => {
    await renderPage({ next: ['/join/ABC234', '//evil.com'] });
    expect(google()).toHaveAttribute('href', '/auth/google');
  });

  it('still works with no next at all', async () => {
    await renderPage({});
    expect(google()).toHaveAttribute('href', '/auth/google');
  });
});
