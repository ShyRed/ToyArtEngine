/**
 * A fake Work Queue in a sandbox page (QA-24, M24 contract §11.1): registered on the page's Game
 * (`globalThis.game`, the sandbox's automation-gated handle) so an e2e case can prove that pending
 * work fails `settlePage()` (TAE9051) and work landing during a capture fails `measureSettled()`
 * (TAE9052), each naming the queue. Not a test file.
 *
 * @module
 */

import type { Page } from "playwright";

/** The page side of a fake queue: `started()` / `finished()` move its counts. */
interface FakeQueueHandle {
  started(): void;
  finished(): void;
  unregister(): void;
}

/** The handles of the page's fake queues, by name. */
type FakeQueues = Record<string, FakeQueueHandle>;

/** Controls of a fake queue registered in a page. */
export interface FakeWorkQueue {
  /** One more piece of pending work. */
  start(): Promise<void>;
  /** One pending piece completes (pending - 1, completed + 1). */
  finish(): Promise<void>;
  /** Removes the queue from the page's registry. */
  unregister(): Promise<void>;
}

/** Registers a Work Queue named `name` on the page's Game, with nothing pending. */
export async function registerFakeWorkQueue(page: Page, name: string): Promise<FakeWorkQueue> {
  await page.evaluate((queueName) => {
    type Queue = {
      name: string;
      pending(): number;
      completed(): number;
      whenIdle(): Promise<void>;
    };
    const scope = globalThis as unknown as {
      game: { work: { register(queue: Queue): () => void } };
      __fakeWorkQueues?: Record<string, unknown>;
    };
    let pending = 0;
    let completed = 0;
    let idle: (() => void)[] = [];
    const unregister = scope.game.work.register({
      name: queueName,
      pending: () => pending,
      completed: () => completed,
      whenIdle: () =>
        pending === 0 ? Promise.resolve() : new Promise((resolve) => idle.push(resolve)),
    });
    scope.__fakeWorkQueues ??= {};
    scope.__fakeWorkQueues[queueName] = {
      started: () => void pending++,
      finished: () => {
        pending--;
        completed++;
        if (pending > 0) return;
        const waiting = idle;
        idle = [];
        for (const resolve of waiting) resolve();
      },
      unregister,
    };
  }, name);
  const call = (method: keyof FakeQueueHandle) =>
    page.evaluate(({ queueName, method }) => {
      const queues = (globalThis as unknown as { __fakeWorkQueues: FakeQueues }).__fakeWorkQueues;
      queues[queueName][method]();
    }, { queueName: name, method });
  return {
    start: () => call("started"),
    finish: () => call("finished"),
    unregister: () => call("unregister"),
  };
}
