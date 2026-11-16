/**
 * Me > My purchases (issue 62-prepay-card-and-my-purchases).
 *
 * The receipt list: one card per paid or refunded purchase with the set name,
 * the date, the amount, the status and "access until". A support line from the
 * ONE placeholder constant sits under the list (`REFUND_SUPPORT_KEY`), so
 * replacing it when human ticket H8 lands is one edit.
 *
 * PURE DRAWING. The rows are read on the server (`readMyPurchases`, own rows
 * only) and handed in. Nothing here fetches.
 *
 * WHAT IT NEVER SAYS. The status words are the ones our database holds. There
 * is no sentence about a charge or a refund beyond them, no "we will refund",
 * no tax wording (0027 X4), and no button: the scope guard for this ticket is
 * no email receipt, no invoice PDF and no refund button.
 *
 * A failed read is the shared error state, never "You have not bought a mock
 * set yet" (issue 54a).
 */
import { ReceiptText } from 'lucide-react';
import { ReadError } from '@/components/read-error';
import { RefundSupportLine } from '@/components/set-facts-card';
import { CARD, EmptyState } from '@/components/student-ui';
import { plain, type LangMode } from '@/lib/i18n';
import type { PurchaseRow } from '@/lib/purchases/my-purchases';
import { rupees } from '@/lib/set-access/types';
import { formatDate } from '@/lib/set-facts/types';

/** "Rs 299" in English, "₹299" in Hindi, both lines in `both` mode. */
function money(amountInr: number, mode: LangMode): string {
  const langs: ('en' | 'hi')[] = mode === 'both' ? ['en', 'hi'] : [mode];
  return langs.map((lang) => rupees(amountInr, lang)).join(' / ');
}

function accessText(row: PurchaseRow, mode: LangMode): string {
  if (row.status === 'refunded') return plain('purchases.noAccess', mode);
  if (row.accessUntil === 'infinity') return plain('purchases.noEnd', mode);
  const date = row.accessUntil ? formatDate(row.accessUntil) : '';
  return date || '-';
}

export function MyPurchasesList({
  purchases,
  failed,
  signedIn,
  mode,
}: {
  purchases: readonly PurchaseRow[];
  failed: boolean;
  signedIn: boolean;
  mode: LangMode;
}) {
  if (!signedIn) {
    return (
      <p role="status" className="text-muted-foreground">
        {plain('purchases.signIn', mode)}
      </p>
    );
  }

  // `failed` wins over the rows: a read that did not finish cannot say what
  // the student has bought.
  if (failed) return <ReadError mode={mode} />;

  if (purchases.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        <EmptyState Icon={ReceiptText} text={plain('purchases.empty', mode)} />
        <RefundSupportLine mode={mode} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {purchases.map((row) => (
        <section key={row.id} className={`${CARD} flex flex-col gap-2 p-4`}>
          <div className="flex items-start justify-between gap-3">
            <h2 className="min-w-0 text-[18px] leading-7 font-bold">
              {row.setTitle ?? plain('purchases.unknownSet', mode)}
            </h2>
            <span
              className={`shrink-0 rounded-full border px-2 text-sm leading-6 font-medium ${
                row.status === 'paid'
                  ? 'border-correct-icon bg-correct-soft text-correct'
                  : 'border-border bg-card text-muted-foreground'
              }`}
            >
              {plain(row.status === 'paid' ? 'purchases.paid' : 'purchases.refunded', mode)}
            </span>
          </div>
          <dl className="flex flex-col gap-1 text-sm leading-5 tabular-nums">
            <div className="flex items-start justify-between gap-3">
              <dt className="text-muted-foreground">{plain('purchases.date', mode)}</dt>
              <dd className="text-right font-medium">{formatDate(row.createdAt)}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-muted-foreground">{plain('purchases.amount', mode)}</dt>
              <dd className="text-right font-medium">{money(row.amountInr, mode)}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-muted-foreground">{plain('purchases.until', mode)}</dt>
              <dd className="text-right font-medium">{accessText(row, mode)}</dd>
            </div>
          </dl>
        </section>
      ))}
      <RefundSupportLine mode={mode} />
    </div>
  );
}
