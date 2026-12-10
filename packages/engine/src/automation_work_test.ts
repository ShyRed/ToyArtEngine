/**
 * `game.work` and `__toyart.settle()` / `__toyart.pendingWork()` (QA-24, M24 contract §3.3): the
 * Game handle exposes the `workQueues` Resource, and the automation members forward to it.
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import { createCountedQueue, createGame, defineLevel } from "../mod.ts";

const level = defineLevel({ name: "automationWorkTest" });

Deno.test("game.work is the workQueues Resource and __toyart forwards to it", async () => {
  const game = createGame({ headless: true, level });
  await game.start();
  await game.loadAutomation();
  try {
    assertStrictEquals(game.work, game.world.resource("workQueues"));
    const queue = createCountedQueue("test-work");
    const unregister = game.work.register(queue);
    queue.started();
    assertEquals(game.automation!.pendingWork().queues["test-work"], { pending: 1, completed: 0 });
    const settling = game.automation!.settle({ queues: ["test-work"] });
    queue.finished();
    const report = await settling;
    assertEquals([report.settled, report.waitedFor], [true, ["test-work"]]);
    unregister();
  } finally {
    game.stop();
  }
});
