/**
 * The facts a student reads BEFORE paying for a mock set
 * (issue 62-prepay-card-and-my-purchases).
 *
 * Until now the Rs button asked for trust and gave no facts. This card sits in
 * the Unlock panel and says what one payment buys: how many tests, how many
 * questions, how long each test is, how it is marked, until when the set stays
 * open, and the price that will be charged.
 *
 * PURE DRAWING. The facts are read on the server (`readSetFacts`) and handed
 * in; nothing here fetches, and nothing here sends a price anywhere. The price
 * row is the SAME number the Unlock button shows (`priceInr` comes from the
 * list row), so the card and the button cannot disagree on one screen.
 *
 * HONEST WHEN IT CANNOT BE. A read that failed says so and still shows the
 * price and the refund line. A fact that could not be read is left out, never
 * guessed. No sentence here claims a charge, a refund or a tax treatment: the
 * label is "Price charged (before any coupon)" and nothing more (0027 X4).
 *
 * The refund and support line is ONE dictionary key (`REFUND_SUPPORT_KEY`), a
 * clearly marked placeholder until human ticket H8 supplies the real text.
 */
import { Info } from 'lucide-react';
import { Lines } from '@/components/student-ui';
import { plain, type LangMode } from '@/lib/i18n';
import {
  factRows,
  priceRow,
  REFUND_SUPPORT_KEY,
  SUPPORT_HREF,
  type FactRow,
  type SetFacts,
} from '@/lib/set-facts/types';

/** The refund and support line, shared with My purchases. */
export function RefundSupportLine({
  mode,
  className = 'text-sm leading-5 text-muted-foreground',
}: {
  mode: LangMode;
  className?: string;
}) {
  const words = plain(REFUND_SUPPORT_KEY, mode);
  return (
    <p className={className}>
      {SUPPORT_HREF ? (
        <a href={SUPPORT_HREF} className="underline">
          {words}
        </a>
      ) : (
        words
      )}
    </p>
  );
}

export function SetFactsCard({
  facts,
  priceInr,
  failed,
  mode,
}: {
  /** Null when the facts were not read, or the set was not in the answer. */
  facts: SetFacts | null;
  /** The list row's price, the one on the Unlock button. */
  priceInr: number;
  /** True when the facts read FAILED, so the card says so instead of staying quiet. */
  failed: boolean;
  mode: LangMode;
}) {
  const rows: FactRow[] = facts ? factRows({ ...facts, priceInr }, mode) : [priceRow(priceInr, mode)];

  return (
    <div className="flex flex-col gap-2 rounded-[10px] border border-border bg-card p-3">
      <h3 className="text-base leading-6 font-bold">
        <Lines keyName="setFacts.title" mode={mode} />
      </h3>

      {!facts && failed ? (
        <p role="status" className="flex items-start gap-2 text-sm leading-5 text-marked">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={2} />
          {plain('setFacts.unavailable', mode)}
        </p>
      ) : null}

      <dl className="flex flex-col gap-1 text-sm leading-5 tabular-nums">
        {rows.map((row) => (
          <div key={row.id} className="flex items-start justify-between gap-3">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="text-right font-medium">{row.value}</dd>
          </div>
        ))}
      </dl>

      <RefundSupportLine mode={mode} />
    </div>
  );
}
