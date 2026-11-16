/**
 * Me > My purchases (issue 62-prepay-card-and-my-purchases).
 *
 * A server component, so no Supabase key reaches the browser. It reads the
 * student's OWN purchases with their own access token out of the httpOnly
 * session cookie (`readMyPurchases`), and RLS plus an explicit `user_id` filter
 * are the gate.
 *
 * `ok` and `data` stay apart, so a read that FAILED reaches the list as a
 * failure and never as "You have not bought a mock set yet" (issue 54a).
 *
 * No email receipt, no invoice PDF, no refund button: the ticket's scope guard.
 */
import { MyPurchasesList } from '@/components/my-purchases-list';
import { BackLink, PageHeader } from '@/components/student-ui';
import { readStudentContext } from '@/lib/follows/student-page';
import { plain } from '@/lib/i18n';
import { readMyPurchases } from '@/lib/purchases/my-purchases';

/** A receipt list is per student and never cached. */
export const dynamic = 'force-dynamic';

export default async function MePurchasesPage() {
  const { session, configured, mode } = await readStudentContext();

  const read = configured
    ? await readMyPurchases(session)
    : ({ ok: true, data: [] } as const);

  return (
    <section className="flex flex-col gap-4">
      <BackLink href="/me" mode={mode} labelKey="sui.backToMe" />
      <PageHeader titleKey="purchases.title" mode={mode} />
      {session ? (
        <MyPurchasesList
          purchases={read.ok ? read.data : []}
          failed={!read.ok}
          signedIn
          mode={mode}
        />
      ) : (
        <p role="status" className="text-muted-foreground">
          {plain('purchases.signIn', mode)}
        </p>
      )}
    </section>
  );
}
