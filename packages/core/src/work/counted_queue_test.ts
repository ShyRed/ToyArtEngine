import { assertEquals } from "@std/assert";
import { createCountedQueue } from "./counted_queue.ts";

Deno.test("a counted queue counts pending and completed items and resolves whenIdle", async () => {
  const queue = createCountedQueue("asset-loads");
  assertEquals(queue.name, "asset-loads");
  await queue.whenIdle();
  queue.started(2);
  let idle = false;
  const waiting = queue.whenIdle().then(() => idle = true);
  queue.finished();
  await Promise.resolve();
  assertEquals([queue.pending(), queue.completed(), idle], [1, 1, false]);
  queue.finished();
  await waiting;
  assertEquals([queue.pending(), queue.completed(), idle], [0, 2, true]);
});

Deno.test("a counted queue never goes below 0 and completed never decreases", () => {
  const queue = createCountedQueue("sfx-renders");
  queue.finished(3);
  assertEquals([queue.pending(), queue.completed()], [0, 0]);
  queue.started(2);
  queue.finished(5);
  assertEquals([queue.pending(), queue.completed()], [0, 2]);
});

Deno.test("whenIdle of a counted queue resolves every waiter once, at 0", async () => {
  const queue = createCountedQueue("generation-cache-writes");
  queue.started();
  const order: string[] = [];
  const first = queue.whenIdle().then(() => order.push("first"));
  const second = queue.whenIdle().then(() => order.push("second"));
  queue.started();
  queue.finished();
  await Promise.resolve();
  assertEquals(order, []);
  queue.finished();
  await Promise.all([first, second]);
  assertEquals(order, ["first", "second"]);
});
