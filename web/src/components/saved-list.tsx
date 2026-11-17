'use client';

/**
 * The Saved tab (issue 14-saved-list, answers added by issue
 * 72-saved-cards-show-answers).
 *
 * PRD F-E8: ONE list with TWO tags. So there is one list of rows here and two
 * filter chips above it, never two lists. No chip picked shows both tags;
 * tapping a chip narrows to that tag; tapping it again clears the filter.
 *
 * COLOUR NEVER WORKS ALONE (DESIGN.md section 3). Every row carries the tag as
 * an ICON AND A WORD ("Wrong" with a cross, "Marked" with a bookmark), so a
 * colour-blind student reads the same list as everybody else.
 *
 * A client component, because the chips, the expanded card and Remove hold
 * state. The client is a PROP so the test can inject a fake: no real network
 * call and no real key (web/CLAUDE.md). It posts to our own route and never
 * holds a Supabase key.
 *
 * THE CARD EXPANDS TO THE ANSWER (issue 72, walk persona-2 step 9, gap 4). The
 * tab existed to learn from wrong answers and showed only the stem, so there
 * was nothing to learn from. The right option and the teacher's prose arrive
 * as the `answers` PROP, read on the server through `question_keys()` and
 * `question_explanations()`. This component therefore cannot reveal anything
 * the student was not already allowed: a question missing from the maps draws
 * `saved.noAnswer`, and a refusal because an exam sitting is open draws
 * `result.rightLocked` (0030, 0037). There is no bypass and no fallback guess.
 *
 * REMOVE IS QUIET AND UNDOABLE (issue 72). It used to be a red outline button
 * with the weight of a delete-my-account, for an action that only drops one
 * row of a revision list. Now it is a muted text control, still 48 px tall,
 * and the row it removes comes back for 5 seconds behind one Undo. The delete
 * itself still goes AT ONCE, and Undo SAVES the pair again, which 0014 makes
 * idempotent; a pending delete held for 5 seconds would be lost the moment the
 * student left the page, and the row would come back looking like a bug.
 *
 * Removing one tag leaves the other alone: the key is
 * `(user_id, question_id, tag)`, so a question that was wrong AND marked keeps
 * its other row (0014).
 *
 * A11y: the chips are real `<button>`s with `aria-pressed`, 48 px tall; the
 * expand control is a real button with `aria-expanded` and `aria-controls`;
 * and Remove, Undo and Open all name the question number, so none of them is
 * ever ambiguous.
 */
import { Bookmark, Check, ChevronDown, ChevronUp, Eye, Play, Trash2, X } from 'lucide-react';
import { ReadError } from '@/components/read-error';
import { EmptyState } from '@/components/student-ui';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_MODE, labels, plain, type LangMode, type MessageKey } from '@/lib/i18n';
import { createBrowserSavedClient } from '@/lib/saved/browser-saved-client';
import { countDue, isDue, sortDueFirst } from '@/lib/saved/schedule';
import { createBrowserSavedSessionClient } from '@/lib/saved-session/browser-session-client';
import type { BrowserSavedSessionClient } from '@/lib/saved-session/types';
import {
  EMPTY_SAVED_ANSWERS,
  SAVED_TAGS,
  countByTag,
  explanationOf,
  filterSaved,
  rightOptionOf,
  savedOpenPath,
  type BrowserSavedClient,
  type SavedAnswers,
  type SavedItem,
  type SavedTag,
} from '@/lib/saved/types';

/** How long Undo stays on screen. The issue says 5 seconds, so 5 seconds. */
const UNDO_MS = 5000;

const CARD = 'rounded-[10px] border border-border bg-card p-3';

/** Pills are 999 px (DESIGN.md section 0) and 48 px tall (section 5). */
const CHIP =
  'inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-[8px] px-3 text-base font-medium transition-colors duration-100';

const CHIP_ON = 'bg-primary text-primary-foreground';
const CHIP_OFF = 'text-foreground';

/**
 * The QUIET Remove (issue 72). No border and no red: muted text, and still
 * 48 px tall so it stays as tappable as everything else on a phone.
 */
const REMOVE =
  'inline-flex min-h-12 items-center gap-2 rounded-[10px] px-2 text-sm font-medium text-muted-foreground transition-colors duration-100 disabled:opacity-50';

/** The expand control. Quiet too: it reveals, it does not act. */
const EXPAND =
  'inline-flex min-h-12 items-center gap-2 rounded-[10px] px-2 text-sm font-medium text-primary transition-colors duration-100';

const OPEN =
  'inline-flex min-h-12 items-center gap-2 rounded-[10px] border border-primary px-3 text-sm font-medium text-primary transition-colors duration-100';

/** The one filled button on the page: it starts the sitting (DESIGN.md section 5). */
const PRACTISE =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-base font-medium text-primary-foreground transition-transform duration-100 disabled:opacity-50';

const BADGE =
  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium';

const TAG_LABEL: Record<SavedTag, MessageKey> = {
  wrong: 'saved.wrong',
  marked: 'saved.marked',
};

const TAG_BADGE: Record<SavedTag, string> = {
  wrong: 'border-wrong-icon bg-wrong-soft text-wrong',
  marked: 'border-marked text-marked',
};

/** One key per saved pair, which is exactly the primary key of the table. */
function keyOf(item: { questionId: string; tag: SavedTag }): string {
  return `${item.questionId}:${item.tag}`;
}

/** The panel under one card: the right option, then the teacher's prose. */
function AnswerPanel({
  item,
  answers,
  mode,
  id,
}: {
  item: SavedItem;
  answers: SavedAnswers;
  mode: LangMode;
  id: string;
}) {
  const right = rightOptionOf(item, answers);
  const prose = explanationOf(item, answers);

  return (
    <div
      id={id}
      data-testid="saved-answer"
      className="flex flex-col gap-2 border-t border-border pt-2"
    >
      {right !== null ? (
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium text-muted-foreground">
            {plain('player.rightOption', mode)}
          </p>
          {/* Icon AND word, never colour alone (DESIGN.md section 3). */}
          <p className="flex items-start gap-2 text-[17px] leading-[26px] font-medium text-correct">
            <Check aria-hidden="true" className="mt-1 size-5 shrink-0" strokeWidth={2.5} />
            <span>{right}</span>
          </p>
        </div>
      ) : (
        // Two different silences, said differently. `locked` is "come back
        // after your exam"; the other is "this one is not yours to read", and
        // neither of them ever leaks a letter of the key.
        <p data-testid="saved-answer-shut" className="text-sm text-muted-foreground">
          {plain(answers.locked ? 'result.rightLocked' : 'saved.noAnswer', mode)}
        </p>
      )}

      <div className="flex flex-col gap-1">
        <p className="text-xs font-medium text-muted-foreground">
          {plain('player.explanation', mode)}
        </p>
        {prose !== null ? (
          <p className="text-[15px] leading-6 whitespace-pre-line">{prose}</p>
        ) : (
          <p className="text-sm text-muted-foreground">
            {plain(
              answers.locked ? 'recap.explanationLocked' : 'player.noExplanation',
              mode,
            )}
          </p>
        )}
      </div>
    </div>
  );
}

export function SavedList({
  items,
  client,
  answers = EMPTY_SAVED_ANSWERS,
  mode = DEFAULT_MODE,
  failed = false,
  nowIso,
  sessionClient,
  onStarted = (href: string) => window.location.assign(href),
}: {
  /** Read on the server, newest first, so the first paint is the real list. */
  items: readonly SavedItem[];
  client?: BrowserSavedClient;
  /**
   * Starts "Practise these" (issue 73). Left out, the real one posts to our own
   * route. A tap starts it; showing the list never does.
   */
  sessionClient?: BrowserSavedSessionClient;
  /** Where to go once the sitting exists. Tests pass a spy. */
  onStarted?: (href: string) => void;
  /**
   * The key and the prose the student is ALLOWED, read on the server
   * (issue 72). Left out, nothing is revealed, which is the safe default.
   */
  answers?: SavedAnswers;
  mode?: LangMode;
  /**
   * True when the SERVER read failed rather than came back empty
   * (issue 54c-read-errors-saved-practice-media). It wins over `items`: a
   * part-read list shown as if it were whole tells a student their saved
   * question is gone when it is not.
   */
  failed?: boolean;
  /**
   * The server's clock as an ISO string (issue 74). "Due" is judged against it,
   * so the server render and the browser render agree to the second. Left out,
   * the browser's own clock is used.
   */
  nowIso?: string;
}) {
  const fallback = useMemo(() => createBrowserSavedClient(), []);
  const saved = client ?? fallback;
  const sessionFallback = useMemo(() => createBrowserSavedSessionClient(), []);
  const sessions = sessionClient ?? sessionFallback;
  /** idle, a start in flight, nothing to practise, or the call failed. */
  const [practise, setPractise] = useState<'idle' | 'starting' | 'none' | 'failed'>('idle');

  /** Null is "no chip picked", which shows both tags (F-E8). */
  const [picked, setPicked] = useState<SavedTag | null>(null);
  /** Rows already removed, by `(questionId, tag)`. Put back on a refusal. */
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set<string>());
  /** Which cards are expanded, by the same key. Closed is the default. */
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set<string>());
  /** A REMOVE that was refused. Nothing to do with the read above it. */
  const [removeFailed, setRemoveFailed] = useState(false);
  /** The row Undo would put back, for `UNDO_MS` after it went. */
  const [undoable, setUndoable] = useState<SavedItem | null>(null);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  // A timer that outlives the component would call `setUndoable` on something
  // that is no longer there.
  useEffect(() => stopTimer, [stopTimer]);

  // Checked BEFORE anything is drawn, and after the hooks so their order
  // never changes: a broken read must not say "Nothing saved yet", and the two
  // filter chips must not offer to narrow rows nobody read.
  if (failed) {
    return <ReadError mode={mode} />;
  }

  // Due rows first (issue 74), then the rest in the order they came. The badge
  // counts the rows on screen, so a removed row takes its number with it, and
  // it costs no query of its own: the due dates arrived with the list (B8).
  const now = nowIso ? new Date(nowIso) : new Date();
  const live = sortDueFirst(
    items.filter((one) => !gone.has(keyOf(one))),
    now,
  );
  const shown = filterSaved(live, picked);
  const dueCount = countDue(live, now);

  /**
   * The Start tap. One sitting per tap: the button is off while the call is in
   * flight, so a double tap cannot open two (the ref covers the gap before
   * React re-renders the disabled button).
   */
  const starting = useRef(false);
  async function startPractise(tag: SavedTag): Promise<void> {
    if (starting.current) return;
    starting.current = true;
    setPractise('starting');
    try {
      const href = await sessions.start(tag);
      if (href === null) {
        setPractise('none');
        return;
      }
      // Left on 'starting' while the browser navigates, so the button stays off.
      onStarted(href);
    } catch {
      setPractise('failed');
    } finally {
      starting.current = false;
    }
  }

  function toggle(item: SavedItem): void {
    const key = keyOf(item);
    setOpened((before) => {
      const after = new Set(before);
      if (after.has(key)) after.delete(key);
      else after.add(key);
      return after;
    });
  }

  async function remove(item: SavedItem): Promise<void> {
    const key = keyOf(item);
    if (busy.has(key)) return;

    setRemoveFailed(false);
    setBusy((before) => new Set(before).add(key));
    setGone((before) => new Set(before).add(key));

    try {
      await saved.setSaved(item.questionId, item.tag, false);
      // It really went, so now Undo has something true to offer. One Undo at
      // a time: a second Remove replaces the first, the way a toast does.
      stopTimer();
      setUndoable(item);
      timer.current = setTimeout(() => {
        timer.current = null;
        setUndoable(null);
      }, UNDO_MS);
    } catch {
      // Put it back and say so: a row that is gone from the screen but still
      // in the database would come back on the next visit and look like a bug.
      setGone((before) => {
        const after = new Set(before);
        after.delete(key);
        return after;
      });
      setRemoveFailed(true);
    } finally {
      setBusy((before) => {
        const after = new Set(before);
        after.delete(key);
        return after;
      });
    }
  }

  async function undo(item: SavedItem): Promise<void> {
    const key = keyOf(item);
    stopTimer();
    setUndoable(null);
    setRemoveFailed(false);
    setBusy((before) => new Set(before).add(key));
    // Optimistic the other way round: the row is back at once, because the
    // student just asked for it back.
    setGone((before) => {
      const after = new Set(before);
      after.delete(key);
      return after;
    });

    try {
      // SAVE, not an un-delete: `on_conflict` makes the same save twice one
      // row (0014), so putting a row back is the plainest write we have.
      await saved.setSaved(item.questionId, item.tag, true);
    } catch {
      // It did not come back. Hide it again and say so, rather than leaving a
      // row that is on screen and not in the database.
      setGone((before) => new Set(before).add(key));
      setRemoveFailed(true);
    } finally {
      setBusy((before) => {
        const after = new Set(before);
        after.delete(key);
        return after;
      });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {/* "N due" (issue 74): wrong questions whose review day has come. */}
      {dueCount > 0 ? (
        <p
          data-testid="saved-due-badge"
          role="status"
          className={`${BADGE} w-fit border-primary bg-primary text-primary-foreground`}
        >
          {plain('saved.due', mode).replace('{n}', String(dueCount))}
        </p>
      ) : null}

      {/* The two chips of F-E8. A group, so a screen reader hears what they do. */}
      <div
        role="group"
        aria-label={plain('saved.filter', mode)}
        className="flex gap-1 rounded-[10px] border border-border bg-card p-1"
      >
        {SAVED_TAGS.map((tag) => {
          const on = picked === tag;
          return (
            <button
              key={tag}
              type="button"
              data-testid="saved-chip"
              data-tag={tag}
              aria-pressed={on}
              // Tapping the chip that is on clears the filter, so both tags
              // come back without a third "All" chip taking a nav slot.
              onClick={() => {
                setPicked(on ? null : tag);
                setPractise('idle');
              }}
              className={`${CHIP} ${on ? CHIP_ON : CHIP_OFF}`}
            >
              {tag === 'wrong' ? (
                <X aria-hidden="true" className="size-5" strokeWidth={2} />
              ) : (
                <Bookmark aria-hidden="true" className="size-5" strokeWidth={2} />
              )}
              {plain(TAG_LABEL[tag], mode)}
              <span
                className={`rounded-full px-2 text-sm leading-6 font-bold tabular-nums ${
                  on ? 'bg-primary-foreground/20' : 'bg-background'
                }`}
              >
                {countByTag(live, tag)}
              </span>
            </button>
          );
        })}
      </div>

      {/* "Practise these": only for a picked tag with something in it. */}
      {picked !== null && countByTag(live, picked) > 0 ? (
        <div className="flex flex-col gap-1">
          <button
            type="button"
            data-testid="saved-practise"
            disabled={practise === 'starting'}
            onClick={() => void startPractise(picked)}
            className={`${PRACTISE} hover:scale-[1.02] motion-reduce:hover:scale-100`}
          >
            <Play aria-hidden="true" className="size-5" strokeWidth={2} />
            {plain('saved.practise', mode)}
          </button>
          {practise === 'none' ? (
            <p data-testid="saved-practise-none" role="status" className="text-sm text-muted-foreground">
              {plain('saved.practiseNone', mode)}
            </p>
          ) : null}
          {practise === 'failed' ? (
            <p data-testid="saved-practise-failed" role="alert" className="text-sm text-wrong">
              {plain('saved.practiseFailed', mode)}
            </p>
          ) : null}
        </div>
      ) : null}

      {removeFailed ? (
        <p data-testid="saved-failed" role="alert" className="text-sm text-wrong">
          {plain('saved.failed', mode)}
        </p>
      ) : null}

      {/* The 5 second Undo. `status`, not `alert`: it is news, not a problem. */}
      {undoable !== null ? (
        <div
          data-testid="saved-undo"
          role="status"
          className={`${CARD} flex min-h-12 flex-wrap items-center gap-2`}
        >
          <span className="text-sm text-muted-foreground">
            {plain('saved.removed', mode)}
          </span>
          <button
            type="button"
            aria-label={`${undoable.number}: ${plain('saved.undo', mode)}`}
            onClick={() => void undo(undoable)}
            className={`${EXPAND} ml-auto`}
          >
            {plain('saved.undo', mode)}
          </button>
        </div>
      ) : null}

      {shown.length === 0 ? (
        <EmptyState
          Icon={Bookmark}
          text={plain('saved.none', mode)}
          action={{ href: '/practice', label: plain('sui.noSavedAction', mode) }}
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((item) => {
            const key = keyOf(item);
            const open = opened.has(key);
            const panelId = `saved-answer-${key}`;
            const where = savedOpenPath(item);

            return (
              <li
                key={key}
                data-testid="saved-row"
                data-tag={item.tag}
                className={`${CARD} flex flex-col gap-2`}
              >
                <div className="flex items-start gap-2">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-background text-sm leading-5 font-bold tabular-nums text-muted-foreground ring-1 ring-border">
                    {item.number}
                  </span>
                  <p className="grow text-[17px] leading-[26px] font-medium">{item.stem}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className={`${BADGE} ${TAG_BADGE[item.tag]}`}>
                    {item.tag === 'wrong' ? (
                      <X aria-hidden="true" className="size-4" />
                    ) : (
                      <Bookmark aria-hidden="true" className="size-4" />
                    )}
                    {plain(TAG_LABEL[item.tag], mode)}
                  </span>

                  {item.tag === 'wrong' && isDue(item.dueAt, now) ? (
                    <span data-testid="saved-due-tag" className={`${BADGE} border-primary text-primary`}>
                      {plain('saved.dueTag', mode)}
                    </span>
                  ) : null}

                  <button
                    type="button"
                    data-testid="saved-expand"
                    aria-expanded={open}
                    aria-controls={panelId}
                    aria-label={`${item.number}: ${plain(
                      open ? 'saved.hideAnswer' : 'saved.showAnswer',
                      mode,
                    )}`}
                    onClick={() => toggle(item)}
                    className={EXPAND}
                  >
                    {open ? (
                      <ChevronUp aria-hidden="true" className="size-5" />
                    ) : (
                      <ChevronDown aria-hidden="true" className="size-5" />
                    )}
                    <span>{plain(open ? 'saved.hideAnswer' : 'saved.showAnswer', mode)}</span>
                  </button>

                  {/* Null means there is nowhere right to go, so there is no
                      link at all (issue 72, definition of done 3). */}
                  {where !== null ? (
                    <Link
                      href={where}
                      data-testid="saved-open"
                      prefetch={false}
                      aria-label={`${item.number}: ${plain('saved.open', mode)}`}
                      className={`${OPEN} ml-auto`}
                    >
                      <Eye aria-hidden="true" className="size-5" />
                      <span>{plain('saved.open', mode)}</span>
                    </Link>
                  ) : null}

                  <button
                    type="button"
                    data-testid="saved-remove"
                    disabled={busy.has(key)}
                    aria-label={`${item.number}: ${plain('saved.remove', mode)}`}
                    onClick={() => void remove(item)}
                    className={where !== null ? REMOVE : `${REMOVE} ml-auto`}
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                    {labels('saved.remove', mode).map((line, index) => (
                      <span key={line} className={index === 0 ? undefined : 'text-xs'}>
                        {line}
                      </span>
                    ))}
                  </button>
                </div>

                {open ? (
                  <AnswerPanel item={item} answers={answers} mode={mode} id={panelId} />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
