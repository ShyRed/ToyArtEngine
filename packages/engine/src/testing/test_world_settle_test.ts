/**
 * `TestWorld.settle()` (QA-24, M24 contract §3.6): one Tick per quiet Frame, waiting through a busy
 * Work Queue, at most `maxTicks`, TAE9051 with the pending queues when it does not settle, and the
 * engine's headless queues registered.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { createCountedQueue, defineLevel, isToyArtError, type WorkQueue } from "../../mod.ts";
import { createTestWorld } from "./create_test_world.ts";

const level = defineLevel({ name: "testWorldSettle" });

Deno.test("TestWorld.settle steps one Tick per quiet Frame", async () => {
  const world = await createTestWorld({ level });
  try {
    const before = world.game.time.tick;
    const report = await world.settle({ quietFrames: 3 });
    assertEquals(report.settled, true);
    assertEquals(world.game.time.tick - before, 3);
  } finally {
    await world.dispose();
  }
});

Deno.test("TestWorld.settle waits for a busy queue, then counts quiet Ticks", async () => {
  const world = await createTestWorld({ level });
  try {
    const queue = createCountedQueue("test-world-work");
    world.game.work.register(queue);
    queue.started();
    setTimeout(() => queue.finished(), 5);
    const report = await world.settle();
    assertEquals([report.settled, report.rounds, report.waitedFor], [true, 1, ["test-world-work"]]);
  } finally {
    await world.dispose();
  }
});

Deno.test("TestWorld.settle fails with TAE9051 naming the pending queue", async () => {
  const world = await createTestWorld({ level });
  try {
    const stuck: WorkQueue = {
      name: "never-idle",
      pending: () => 1,
      completed: () => 0,
      whenIdle: () => new Promise(() => {}),
    };
    world.game.work.register(stuck);
    const error = await assertRejects(() => world.settle({ timeoutMs: 20 }));
    assert(isToyArtError(error, "TAE9051"), String(error));
    assert(error.message.includes("never-idle 1"), error.message);
  } finally {
    await world.dispose();
  }
});

Deno.test("TestWorld.settle steps no Tick while a queue is pending (Tick-driven work needs step)", async () => {
  const world = await createTestWorld({ level });
  try {
    const queue = createCountedQueue("ticks-down");
    world.game.work.register(queue);
    queue.started(); // finished only by a Tick, like a System counting it down
    const before = world.game.time.tick;
    const error = await assertRejects(() => world.settle({ timeoutMs: 20 }));
    assert(isToyArtError(error, "TAE9051"), String(error));
    assert(error.message.includes("0 Ticks stepped"), error.message);
    assertEquals(world.game.time.tick, before);
    world.step(); // the test steps the Tick-driven work itself
    queue.finished();
    assertEquals((await world.settle()).settled, true);
  } finally {
    await world.dispose();
  }
});

Deno.test("TestWorld.settle stops after maxTicks with TAE9051", async () => {
  const world = await createTestWorld({ level });
  try {
    const before = world.game.time.tick;
    const error = await assertRejects(() => world.settle({ quietFrames: 10, maxTicks: 4 }));
    assert(isToyArtError(error, "TAE9051"), String(error));
    assertEquals(world.game.time.tick - before, 4);
  } finally {
    await world.dispose();
  }
});

Deno.test("a headless Game registers the engine's headless Work Queues", async () => {
  const world = await createTestWorld({ level });
  try {
    const names = world.game.work.list().map((queue) => queue.name);
    for (
      const name of [
        "asset-loads",
        "generation-pool",
        "generation-cache-writes",
        "level-warm-up",
        "toy-figures",
        "open-world-chunks",
      ]
    ) assert(names.includes(name), `${name} in ${names.join(", ")}`);
    for (const name of ["texture-bakes", "impostor-bakes", "sfx-renders"]) {
      assert(!names.includes(name), `${name} has no owner in a headless Game`);
    }
    const settled = await world.settle();
    assertEquals(settled.pending, {});
  } finally {
    await world.dispose();
  }
});
