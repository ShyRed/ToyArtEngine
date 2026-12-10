/**
 * `createWorkQueues()` (QA-24, M24 contract §3.1, §3.2, ADR 0131): the Work Queue Registry of one
 * Game and its settle loop. Internal: Games reach it as `game.work` (Resource `workQueues`).
 *
 * The settle loop (§3.2):
 *
 * 1. Every round collects the selected queues with `pending() > 0` and adds their names to
 *    `waitedFor` (first-seen order).
 * 2. With none pending it waits for the next worked Frame and counts it quiet; a queue pending
 *    after that Frame resets the count. Settled after `quietFrames` quiet Frames in a row.
 * 3. With some pending it calls `whenIdle()` of each pending queue it is not already waiting for
 *    (`rounds++` when it starts any), then awaits all the `whenIdle()` calls in flight, the next
 *    Frame of the Game's own Frame source, or the timeout, whichever comes first, and goes to 1.
 *    Since M24 CI (§3.2 implementation note (CI)): a queue that turns pending while another
 *    queue's `whenIdle()` still runs (deferred Texture Bakes of Chunks that finish building while
 *    `open-world-chunks` holds the wait) has its own `whenIdle()` started at the next Frame, so a
 *    queue that drains (§3.4) drains at once instead of after the slowest queue of the round.
 *
 * The Frame source is set by the engine ({@link WorkQueuesSeams.setNextFrame}): a browser Game's
 * worked Frames, a headless Game's next task. `TestWorld.settle()` passes its own source that steps
 * one Tick per quiet Frame ({@link WorkQueuesSeams.settleWith}). Every wait races the timeout and
 * the registry's disposal: `settle()` resolves `settled: false` on a timeout and rejects with
 * TAE1111 when the Game is disposed while it waits.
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

/** Resolves after the next worked Frame. */
export type NextFrame = () => Promise<void>;

/** Where a registry's settle loop gets its Frames and clock from. */
export interface WorkQueuesOptions {
  /** Resolves after the next worked Frame; default: the next task (`setTimeout(0)`). */
  readonly nextFrame?: NextFrame;
  /** Milliseconds for `waitedMs` and the timeout; default `performance.now()`. */
  readonly now?: () => number;
}

/**
 * Internal seams of a registry for engine wiring (not part of the Game API): the Frame source, a
 * settle with its own Frame source, and the disposal.
 */
export interface WorkQueuesSeams {
  /** The Frame source of every later quiet Frame (browser: the loop's worked Frames). */
  setNextFrame(nextFrame: NextFrame): void;
  /**
   * `settle(options)` counting quiet Frames from `nextFrame` (`TestWorld.settle` steps a Tick). A
   * `nextFrame` promise that rejects ends the settle as not settled (no more Frames to work).
   */
  settleWith(options: SettleOptions | undefined, nextFrame: NextFrame): Promise<SettleReport>;
  /** The Game is disposed: waiting and later settles reject with TAE1111. Idempotent. */
  dispose(): void;
}

/** A new, empty Work Queue Registry. */
export function createWorkQueues(options: WorkQueuesOptions = {}): WorkQueues {
  return new WorkQueueRegistry(options);
}

/** The seams of a registry made by {@link createWorkQueues} (TypeError for any other object). */
export function workQueuesSeams(work: WorkQueues): WorkQueuesSeams {
  if (!(work instanceof WorkQueueRegistry)) {
    throw new TypeError("workQueuesSeams() needs a registry made by createWorkQueues()");
  }
  return work;
}

/** The next task: the default Frame source of a Game without a running loop. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Why a wait ended. */
type WaitEnd = "done" | "timeout" | "disposed";

/** The registry behind {@link createWorkQueues}. */
class WorkQueueRegistry implements WorkQueues, WorkQueuesSeams {
  readonly #queues: WorkQueue[] = [];
  #nextFrame: NextFrame;
  readonly #now: () => number;
  #disposed = false;
  /** Wakes every wait in progress when the registry is disposed. */
  readonly #disposeWaiters = new Set<() => void>();

  constructor(options: WorkQueuesOptions) {
    this.#nextFrame = options.nextFrame ?? nextTask;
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

  settle(options?: SettleOptions): Promise<SettleReport> {
    return this.settleWith(options, this.#nextFrame);
  }

  setNextFrame(nextFrame: NextFrame): void {
    this.#nextFrame = nextFrame;
  }

  async settleWith(
    options: SettleOptions = {},
    nextFrame: NextFrame,
  ): Promise<SettleReport> {
    this.#assertUsable();
    const selected = this.#select(options.queues);
    const timeoutMs = options.timeoutMs ?? SETTLE_TIMEOUT_MS;
    const quietFrames = Math.max(1, Math.floor(options.quietFrames ?? SETTLE_QUIET_FRAMES));
    const start = this.#now();
    const waitedFor: string[] = [];
    let rounds = 0;
    let quiet = 0;
    /** The `whenIdle()` calls in flight, by queue; each removes itself when it settles. */
    const waiting = new Map<WorkQueue, Promise<void>>();
    while (quiet < quietFrames) {
      const busy = pendingQueues(selected);
      for (const queue of busy) if (!waitedFor.includes(queue.name)) waitedFor.push(queue.name);
      const left = timeoutMs - (this.#now() - start);
      if (left <= 0) return this.#report(false, start, rounds, waitedFor, selected);
      let end: WaitEnd;
      if (busy.length === 0) {
        end = await this.#wait(nextFrame(), left, "timeout"); // a rejected Frame ends it
        quiet = end === "done" && !anyPending(selected) ? quiet + 1 : 0;
      } else {
        quiet = 0;
        if (startWaits(busy, waiting)) rounds++;
        // The Game's own Frames, not `nextFrame`: `TestWorld.settle` steps a Tick per quiet Frame
        // only, and a Frame source that rejects must not end a wait on a queue.
        const rescan = this.#nextFrame().catch(() => new Promise<never>(() => {}));
        end = await this.#wait(Promise.race([Promise.all(waiting.values()), rescan]), left, "done");
      }
      if (end === "disposed") break;
      if (end === "timeout") return this.#report(false, start, rounds, waitedFor, selected);
    }
    this.#assertUsable();
    return this.#report(true, start, rounds, waitedFor, selected);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const wake of [...this.#disposeWaiters]) wake();
    this.#disposeWaiters.clear();
  }

  #assertUsable(): void {
    if (this.#disposed) throw coreErrors.simulationDisposed({ method: "game.work.settle()" });
  }

  /** Waits for `work`, at most `ms`, and ends early when the registry is disposed. */
  #wait(work: Promise<unknown>, ms: number, onReject: WaitEnd): Promise<WaitEnd> {
    if (this.#disposed) return Promise.resolve("disposed");
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wake: (() => void) | undefined;
    const ended = new Promise<WaitEnd>((resolve) => {
      timer = setTimeout(() => resolve("timeout"), ms);
      wake = () => resolve("disposed");
      this.#disposeWaiters.add(wake);
      work.then(() => resolve("done"), () => resolve(onReject));
    });
    return ended.finally(() => {
      clearTimeout(timer);
      this.#disposeWaiters.delete(wake!);
    });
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

/**
 * Calls `whenIdle()` of each `busy` queue not in `waiting` and keeps the call there until it
 * settles (a rejected `whenIdle()` counts as settled). True when it started any.
 */
function startWaits(busy: readonly WorkQueue[], waiting: Map<WorkQueue, Promise<void>>): boolean {
  let started = false;
  for (const queue of busy) {
    if (waiting.has(queue)) continue;
    started = true;
    const settled = queue.whenIdle().then(() => {}, () => {}).finally(() => {
      if (waiting.get(queue) === settled) waiting.delete(queue);
    });
    waiting.set(queue, settled);
  }
  return started;
}

/** The queues of `queues` with pending work (allocates the result; once per round). */
function pendingQueues(queues: readonly WorkQueue[]): WorkQueue[] {
  const busy: WorkQueue[] = [];
  for (let i = 0; i < queues.length; i++) if (queues[i].pending() > 0) busy.push(queues[i]);
  return busy;
}

/**
 * True when any of `queues` has pending work: the per-Frame poll of a quiet settle, so it is an
 * index loop over `pending()` that allocates nothing (I4, `work_queues_alloc_test.ts`).
 */
export function anyPending(queues: readonly WorkQueue[]): boolean {
  for (let i = 0; i < queues.length; i++) if (queues[i].pending() > 0) return true;
  return false;
}
