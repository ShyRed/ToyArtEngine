/**
 * Work Queues and the settle signal (QA-24, M24 contract §3.1, ADR 0131): the types every source of
 * asynchronous engine work and every test that waits for it share.
 *
 * A Work Queue is one named source of work (Texture Bakes, Generation Pool jobs, Asset loads, ...)
 * registered in the Game's Work Queue Registry (`game.work`, Resource `workQueues`). Settle waits
 * until no selected queue has pending work for a number of quiet Frames in a row.
 *
 * @module
 */

/** One named source of asynchronous engine work a test can wait for (ADR 0131). */
export interface WorkQueue {
  /** Kebab-case, unique per Game, e.g. "texture-bakes". */
  readonly name: string;
  /** Items not finished yet; 0 means idle. Cheap, synchronous, never allocates. */
  pending(): number;
  /** Items finished since the queue was created; never decreases. */
  completed(): number;
  /** Resolves once `pending()` is 0. May drain eagerly; such queues say so in their doc comment. */
  whenIdle(): Promise<void>;
}

/** A snapshot of every queue, for before-and-after checks. */
export interface PendingWork {
  /** Sum of `pending()` over the queues. */
  readonly total: number;
  /** Per queue, in registration order. */
  readonly queues: Readonly<
    Record<string, { readonly pending: number; readonly completed: number }>
  >;
}

/** Options of {@link WorkQueues.settle}. */
export interface SettleOptions {
  /** Default 60_000 (TUNED: the slowest Look Target cold open on SwiftShader at `high` is ~350 s,
   * but settle starts after `state().ready`, which already covers the Level warm-up). */
  readonly timeoutMs?: number;
  /** Only these queues; default every registered queue. Unknown names fail with TAE1205. */
  readonly queues?: readonly string[];
  /** Worked Frames in a row with nothing pending before settle resolves; default 2, min 1. */
  readonly quietFrames?: number;
}

/** What {@link WorkQueues.settle} resolves with: the Settle Report. */
export interface SettleReport {
  /** False when the timeout came first. */
  readonly settled: boolean;
  readonly waitedMs: number;
  /** Rounds of waiting on at least one queue. */
  readonly rounds: number;
  /** Queue names that had pending work at any round, in first-seen order. */
  readonly waitedFor: readonly string[];
  /** Queues still pending at the end (empty when settled). */
  readonly pending: Readonly<Record<string, number>>;
}

/** The Work Queue Registry of one Game: `game.work`, Resource `workQueues`. */
export interface WorkQueues {
  /** Registers a queue; returns its unregister function. A duplicate name fails with TAE1201. */
  register(queue: WorkQueue): () => void;
  /** Every registered queue, in registration order. */
  list(): readonly WorkQueue[];
  /** A snapshot of every queue's `pending` and `completed` (allocates one result object). */
  pendingWork(): PendingWork;
  /**
   * Resolves once no selected queue has pending work for `quietFrames` worked Frames in a row, or
   * with `settled: false` at the timeout. Rejects only with TAE1205 (unknown queue name) or
   * TAE1111 (Game disposed while waiting).
   */
  settle(options?: SettleOptions): Promise<SettleReport>;
}

/** A queue for code that only has "started" and "finished" events. */
export interface CountedQueue extends WorkQueue {
  /** `count` (default 1) items started; `pending()` grows by it. */
  started(count?: number): void;
  /** `count` (default 1) items finished; `pending()` shrinks and `completed()` grows by it. */
  finished(count?: number): void;
}
