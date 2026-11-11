/**
 * The bounded access poll (issue 60-after-pay-screen).
 *
 * Razorpay's window closes before our webhook has written `set_access`, so
 * something has to wait. This is that something, and the whole value of this
 * file is the word BOUNDED.
 *
 * B6: at most one read every 3 seconds, at most 10 reads, so at most 30
 * seconds of waiting and then an honest sentence. A poll with no ceiling is a
 * tab that reads our database for ever on a phone in a pocket, and a student
 * who never hears "this can take a few minutes" taps Unlock again instead.
 *
 * READ ONLY. The reader answers one boolean and writes nothing, so there is no
 * path from this file to a second order and therefore none to a second charge
 * (design constraint A).
 *
 * A READ THAT THREW STILL COUNTS. A dead network would otherwise mean an
 * unbounded loop of failures, and "I could not check" is not "you did not
 * pay": the poll keeps its budget, keeps going, and the ending it reaches on
 * the last read is the same honest "it can take a few minutes".
 *
 * `setTimeout` and not `setInterval`, so a slow read can never overlap the
 * next one: the next wait starts when the last read has answered.
 */
import type { SetAccessReader } from '@/lib/set-access/types';

/** B6. The gap between reads, and never less. */
export const ACCESS_POLL_INTERVAL_MS = 3_000;

/** B6. Ten reads, three seconds apart, is the 30 second window. */
export const ACCESS_POLL_MAX_READS = 10;

export interface AccessPollInput {
  reader: SetAccessReader;
  setId: string;
  /** The read found a live `set_access` row. The poll has stopped. */
  onOpen(): void;
  /** The budget ran out and nothing was found. The poll has stopped. */
  onWaiting(): void;
  intervalMs?: number;
  maxReads?: number;
  /**
   * Read NOW rather than after the first wait. False after a payment, because
   * the webhook cannot possibly have landed yet; true for the Check again
   * button, which is a student saying "look now".
   */
  immediate?: boolean;
}

export interface AccessPollHandle {
  /**
   * Stop reading. Safe to call twice, and safe to call while a read is in
   * flight: the answer to that read is dropped, so no callback fires after an
   * unmount.
   */
  stop(): void;
}

export function startAccessPoll({
  reader,
  setId,
  onOpen,
  onWaiting,
  intervalMs = ACCESS_POLL_INTERVAL_MS,
  maxReads = ACCESS_POLL_MAX_READS,
  immediate = false,
}: AccessPollInput): AccessPollHandle {
  let stopped = false;
  let reads = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function stop(): void {
    stopped = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function later(): void {
    timer = setTimeout(() => void read(), intervalMs);
  }

  async function read(): Promise<void> {
    timer = null;
    if (stopped) return;

    // Counted BEFORE the await, so a read that throws spends budget too.
    reads += 1;
    let open = false;
    try {
      open = await reader.isOpen(setId);
    } catch {
      // Left false. We do not know, which is not the same as "not paid".
      open = false;
    }

    // The list may have gone away while the read was in the air.
    if (stopped) return;

    if (open) {
      stop();
      onOpen();
      return;
    }
    if (reads >= maxReads) {
      stop();
      onWaiting();
      return;
    }
    later();
  }

  if (immediate) void read();
  else later();

  return { stop };
}
