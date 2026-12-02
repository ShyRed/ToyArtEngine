/**
 * The main-thread apply queue of generated content (M11 contract §11.7, invariant 6): results from
 * the Generation Pool enter a FIFO of tasks; each Frame runs tasks until
 * {@link GENERATION_APPLY_BUDGET_MS} is spent. A task is sliced work: every `step()` call does at
 * most one slice (for example {@link GENERATION_APPLY_VERTICES} vertex colors) and returns true
 * once the task is complete, so no single step exceeds the budget by much.
 *
 * Three-free and clock-injected, so the budget logic is unit-tested without a GPU.
 *
 * @module
 */

/** Main-thread time per Frame spent applying generation results, ms (TUNED). */
export const GENERATION_APPLY_BUDGET_MS = 4;
/**
 * Most vertices one apply slice colors (TUNED). A slice runs to its end even past the budget, so
 * it stays a fraction of it: 16 384 vertices are about 1 ms on a desktop CPU; 65 536 were 20 ms
 * and more on a CI runner with SwiftShader.
 */
export const GENERATION_APPLY_VERTICES = 16384;

/** A sliced unit of apply work. */
export interface ApplyTask {
  /** Does one slice; true when the task is complete (it is then removed from the queue). */
  step(): boolean;
  /** Called instead of further steps when the task is dropped (owner despawned, superseded). */
  cancel?(): void;
}

/** A FIFO of apply tasks run under a per-Frame time budget (see the module doc). */
export class ApplyQueue {
  readonly #tasks: ApplyTask[] = [];
  readonly #now: () => number;
  readonly #budgetMs: number;
  #head = 0;
  #applied = 0;
  #idleWaiters: (() => void)[] = [];

  /** `now` defaults to `performance.now` (outside the Simulation; never reaches pixels). */
  constructor(options: { readonly now?: () => number; readonly budgetMs?: number } = {}) {
    this.#now = options.now ?? (() => performance.now());
    this.#budgetMs = options.budgetMs ?? GENERATION_APPLY_BUDGET_MS;
  }

  /** Tasks waiting or partly done. */
  get pending(): number {
    return this.#tasks.length - this.#head;
  }

  /** Tasks completed since creation. */
  get applied(): number {
    return this.#applied;
  }

  /** Appends a task. */
  push(task: ApplyTask): void {
    this.#tasks.push(task);
  }

  /** Drops every queued task matching `predicate` (calls its `cancel`). */
  drop(predicate: (task: ApplyTask) => boolean): void {
    let write = this.#head;
    for (let read = this.#head; read < this.#tasks.length; read++) {
      const task = this.#tasks[read];
      if (predicate(task)) task.cancel?.();
      else this.#tasks[write++] = task;
    }
    this.#tasks.length = write;
    this.#settle();
  }

  /**
   * Runs tasks in order until the budget is spent or the queue is empty; at least one step runs
   * per call when work is pending, so the queue always progresses. Returns the steps run.
   */
  run(): number {
    if (this.pending === 0) return 0;
    const start = this.#now();
    let steps = 0;
    while (this.#head < this.#tasks.length) {
      const task = this.#tasks[this.#head];
      steps++;
      if (task.step()) {
        this.#head++;
        this.#applied++;
      }
      if (this.#now() - start >= this.#budgetMs) break;
    }
    this.#settle();
    return steps;
  }

  /** Resolves once the queue is empty (at once when it already is). */
  whenEmpty(): Promise<void> {
    if (this.pending === 0) return Promise.resolve();
    return new Promise((resolve) => this.#idleWaiters.push(resolve));
  }

  /** Cancels every task and wakes the waiters. */
  clear(): void {
    this.drop(() => true);
  }

  #settle(): void {
    if (this.#head > 64 && this.#head * 2 > this.#tasks.length) {
      this.#tasks.splice(0, this.#head);
      this.#head = 0;
    }
    if (this.pending === 0) {
      this.#tasks.length = 0;
      this.#head = 0;
      const waiters = this.#idleWaiters;
      this.#idleWaiters = [];
      for (const wake of waiters) wake();
    }
  }
}
