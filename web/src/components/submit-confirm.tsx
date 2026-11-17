/**
 * The "Submit your paper?" card both players show before they close a sitting
 * (ticket 59-start-screen-and-submit-confirm).
 *
 * Answered, marked and unanswered counts, then Confirm or Back. It holds no
 * state: the player owns whether it is open and what Confirm does, and the
 * counts come from `submitCounts` over the answers the player holds. The
 * `testId` prefix keeps each player's own test ids (`exam-confirm-*`,
 * `player-confirm-*`).
 */
import { plain, type LangMode } from '@/lib/i18n';

const CARD = 'rounded-[10px] border border-border bg-card p-3';
const BUTTON_BASE =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] px-3 ' +
  'text-base font-medium transition-colors duration-100 disabled:opacity-50';

export function SubmitConfirm({
  counts,
  mode,
  testId,
  busy = false,
  onBack,
  onConfirm,
}: {
  counts: { answered: number; marked: number; unanswered: number };
  mode: LangMode;
  testId: string;
  busy?: boolean;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const rows = [
    ['answered', 'confirm.answered', counts.answered],
    ['marked', 'confirm.marked', counts.marked],
    ['unanswered', 'confirm.unanswered', counts.unanswered],
  ] as const;

  return (
    <div
      data-testid={testId}
      role="alertdialog"
      aria-label={plain('confirm.title', mode)}
      className={`${CARD} flex flex-col gap-3`}
    >
      <p className="text-base leading-6 font-bold">{plain('confirm.title', mode)}</p>
      <ul className="flex flex-col gap-1 text-base leading-6 tabular-nums">
        {rows.map(([name, key, n]) => (
          <li key={name} data-testid={`${testId}-${name}`}>
            {/* Global replace: `both` mode joins the English and the Hindi line. */}
            {plain(key, mode).replace(/\{n\}/g, String(n))}
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          data-testid={`${testId}-back`}
          onClick={onBack}
          className={`${BUTTON_BASE} border border-border text-muted-foreground`}
        >
          {plain('confirm.back', mode)}
        </button>
        <button
          type="button"
          data-testid={`${testId}-yes`}
          onClick={onConfirm}
          disabled={busy}
          className={`${BUTTON_BASE} bg-primary text-primary-foreground`}
        >
          {plain('confirm.yes', mode)}
        </button>
      </div>
    </div>
  );
}
