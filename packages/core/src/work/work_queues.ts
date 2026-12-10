/**
 * `createWorkQueues()` (QA-24, M24 contract §3.1, §3.2, ADR 0131): the Work Queue Registry of one
 * Game and its settle loop. Internal: Games reach it as `game.work` (Resource `workQueues`).
 *
 * The settle loop (§3.2): each round collects the selected queues with pending work and awaits
 * their `whenIdle()` (or the timeout); with nothing pending it counts worked Frames from
 * `nextFrame` and resolves after `quietFrames` quiet Frames in a row.
 *
 * @module
 */

import { coreErrors } from "../errors/core_errors.ts";
import type {
  PendingWork,
  SettleOptions,
  SettleReport,
  WorkQueue,
  WorkQueues,
} from "./work_queue.ts";

/** `SettleOptions.timeoutMs` default (TUNED, M24 §3.1). */
export const SETTLE_TIMEOUT_MS = 60_000;
/** `SettleOptions.quietFrames` default (M24 §3.1). */
export const SETTLE_QUIET_FRAMES = 2;

/** Where a registry's settle loop gets its Frames and clock from. */
export interface WorkQueuesOptions {
  /** Resolves after the next worked Frame; default: the next microtask (no loop). */
  readonly nextFrame?: () => Promise<void>;
  /** Milliseconds for `waitedMs` and the timeout; default `performance.now()`. */
  readonly now?: () => number;
}

/** A new, empty Work Queue Registry. */
export function createWorkQueues(options: WorkQueuesOptions = {}): WorkQueues {
  return new WorkQueueRegistry(options);
}

/** The registry behind {@link createWorkQueues}. */
class WorkQueueRegistry implements WorkQueues {
  readonly #queues: WorkQueue[] = [];
  readonly #nextFrame: () => Promise<void>;
  readonly #now: () => number;

  constructor(options: WorkQueuesOptions) {
    this.#nextFrame = options.nextFrame ?? (() => Promise.resolve());
    this.#now = options.now ?? (() => performance.now());
  }

  register(queue: WorkQueue): () => void {
    if (this.#queues.some((other) => other.name === queue.name)) {
      throw coreErrors.duplicateName({
        kind: "Work Queue",
        name: queue.name,
        firstPlugin: "an earlier register()",
        secondPlugin: "this register()",
      });
    }
    this.#queues.push(queue);
    return () => {
      const index = this.#queues.indexOf(queue);
      if (index >= 0) this.#queues.splice(index, 1);
    };
  }

  list(): readonly WorkQueue[] {
    return [...this.#queues];
  }

  pendingWork(): PendingWork {
    let total = 0;
    const queues: Record<string, { pending: number; completed: number }> = {};
    for (const queue of this.#queues) {
      const pending = queue.pending();
      total += pending;
      queues[queue.name] = { pending, completed: queue.completed() };
    }
    return { total, queues };
  }

  async settle(options: SettleOptions = {}): Promise<SettleReport> {
    const selected = this.#select(options.queues);
    const timeoutMs = options.timeoutMs ?? SETTLE_TIMEOUT_MS;
    const quietFrames = Math.max(1, options.quietFrames ?? SETTLE_QUIET_FRAMES);
    const start = this.#now();
    const waitedFor: string[] = [];
    let rounds = 0;
    let quiet = 0;
    while (quiet < quietFrames) {
      const busy = selected.filter((queue) => queue.pending() > 0);
      for (const queue of busy) if (!waitedFor.includes(queue.name)) waitedFor.push(queue.name);
      const left = timeoutMs - (this.#now() - start);
      if (left <= 0) return this.#report(false, start, rounds, waitedFor, selected);
      if (busy.length === 0) {
        await this.#nextFrame();
        quiet = selected.some((queue) => queue.pending() > 0) ? 0 : quiet + 1;
        continue;
      }
      quiet = 0;
      rounds++;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<void>((resolve) => timer = setTimeout(resolve, left));
      try {
        await Promise.race([Promise.all(busy.map((queue) => queue.whenIdle())), timeout]);
      } finally {
        clearTimeout(timer);
      }
    }
    return this.#report(true, start, rounds, waitedFor, selected);
  }

  /** The queues `names` selects (every queue when absent); TAE1205 for an unknown name. */
  #select(names: readonly string[] | undefined): readonly WorkQueue[] {
    if (names === undefined) return [...this.#queues];
    return names.map((name) => {
      const queue = this.#queues.find((candidate) => candidate.name === name);
      if (queue === undefined) {
        throw coreErrors.unknownWorkQueue({
          name,
          candidates: this.#queues.map((candidate) => candidate.name),
        });
      }
      return queue;
    });
  }

  #report(
    settled: boolean,
    start: number,
    rounds: number,
    waitedFor: readonly string[],
    selected: readonly WorkQueue[],
  ): SettleReport {
    const pending: Record<string, number> = {};
    for (const queue of selected) {
      const count = queue.pending();
      if (count > 0) pending[queue.name] = count;
    }
    return { settled, waitedMs: this.#now() - start, rounds, waitedFor, pending };
  }
}
