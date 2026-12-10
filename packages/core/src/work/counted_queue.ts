/**
 * `createCountedQueue()` (QA-24, M24 contract §3.1): a ready-made Work Queue for code that only has
 * "started" and "finished" events, such as Asset loads or Generation Cache writes.
 *
 * @module
 */

import type { CountedQueue } from "./work_queue.ts";

/** A {@link CountedQueue} named `name`: `started()` and `finished()` move its counters. */
export function createCountedQueue(name: string): CountedQueue {
  return new CountedWorkQueue(name);
}

/** The counters and idle waiters of one counted queue. */
class CountedWorkQueue implements CountedQueue {
  readonly name: string;
  #pending = 0;
  #completed = 0;
  #idle: (() => void)[] = [];

  constructor(name: string) {
    this.name = name;
  }

  pending(): number {
    return this.#pending;
  }

  completed(): number {
    return this.#completed;
  }

  whenIdle(): Promise<void> {
    if (this.#pending === 0) return Promise.resolve();
    return new Promise((resolve) => this.#idle.push(resolve));
  }

  started(count = 1): void {
    this.#pending += count;
  }

  finished(count = 1): void {
    const done = Math.min(count, this.#pending);
    this.#pending -= done;
    this.#completed += done;
    if (this.#pending > 0 || this.#idle.length === 0) return;
    const waiters = this.#idle;
    this.#idle = [];
    for (const resolve of waiters) resolve();
  }
}
