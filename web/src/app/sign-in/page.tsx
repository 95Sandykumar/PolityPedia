/**
 * Sign-in page (issue 03-sign-in).
 * Outside the (student) group on purpose: no bottom nav before sign-in.
 * Env is read here, on the server, inside the render, so the build needs no
 * environment variables.
 */
import { SignInForm } from '@/components/sign-in-form';
import { safeReturnPath } from '@/lib/auth/return-path';
import { createSupabaseAuthClient } from '@/lib/auth/supabase-auth-client';

export const metadata = { title: 'Sign in | PolityPedia' };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[]; next?: string | string[] }>;
}) {
  const configured = createSupabaseAuthClient().isConfigured();
  // The Google callback sends ?error=denied|no_code|expired|failed|not_configured
  // (issue 64-signin-errors-and-resend). The form ignores any other value.
  const { error, next } = await searchParams;
  // `?next=` is where a join link wanted to go (issue 65-join-link-survives-sign-in).
  // Allow-listed here and again in the form; a hostile or repeated value is null.
  const returnTo = safeReturnPath(next) ?? undefined;
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col justify-center px-4 py-6">
      <SignInForm
        configured={configured}
        initialError={typeof error === 'string' ? error : undefined}
        returnTo={returnTo}
      />
    </main>
  );
}
