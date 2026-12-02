/**
 * The apply queue (§11.7): FIFO order, the per-Frame budget, at least one step per run, drop and
 * the idle promise. A fake clock advances by each step's cost.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { ApplyQueue, type ApplyTask, GENERATION_APPLY_BUDGET_MS } from "./apply_queue.ts";

function clock() {
  const state = { time: 0 };
  return { state, now: () => state.time };
}

function task(log: string[], name: string, slices: number, costMs: number, time: { time: number }) {
  let left = slices;
  return {
    name,
    step(): boolean {
      time.time += costMs;
      log.push(name);
      return --left === 0;
    },
    cancel() {
      log.push(`cancel ${name}`);
    },
  } satisfies ApplyTask & { name: string };
}

Deno.test("apply queue: runs FIFO until the 4 ms budget is spent", () => {
  assertEquals(GENERATION_APPLY_BUDGET_MS, 4);
  const { state, now } = clock();
  const queue = new ApplyQueue({ now });
  const log: string[] = [];
  queue.push(task(log, "a", 3, 1, state));
  queue.push(task(log, "b", 2, 1, state));
  assertEquals(queue.run(), 4, "4 slices of 1 ms fit the budget");
  assertEquals(log, ["a", "a", "a", "b"]);
  assertEquals([queue.pending, queue.applied], [1, 1]);
  queue.run();
  assertEquals([queue.pending, queue.applied], [0, 2]);
});

Deno.test("apply queue: one slice over budget still runs, so the queue always progresses", () => {
  const { state, now } = clock();
  const queue = new ApplyQueue({ now });
  const log: string[] = [];
  queue.push(task(log, "slow", 2, 10, state));
  assertEquals(queue.run(), 1);
  assertEquals(queue.run(), 1);
  assertEquals(queue.pending, 0);
});

Deno.test("apply queue: drop cancels matching tasks; whenEmpty resolves when drained", async () => {
  const { state, now } = clock();
  const queue = new ApplyQueue({ now });
  const log: string[] = [];
  const a = task(log, "a", 1, 1, state);
  queue.push(a);
  queue.push(task(log, "b", 1, 1, state));
  let idle = false;
  const waiting = queue.whenEmpty().then(() => idle = true);
  queue.drop((t) => t === a);
  assertEquals(log, ["cancel a"]);
  await Promise.resolve();
  assertEquals(idle, false);
  queue.run();
  await waiting;
  assertEquals(idle, true);
  assertEquals(log, ["cancel a", "b"]);
});
