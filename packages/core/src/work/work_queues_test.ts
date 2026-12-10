import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { isToyArtError } from "../errors/toyart_error.ts";
import { createSimulation } from "../loop/simulation.ts";
import { createCountedQueue } from "./counted_queue.ts";
import { createWorkQueues } from "./work_queues.ts";

Deno.test("a counted queue counts pending and completed items and resolves whenIdle", async () => {
  const queue = createCountedQueue("asset-loads");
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

Deno.test("the registry lists queues in order, snapshots them and unregisters", () => {
  const work = createWorkQueues();
  const bakes = createCountedQueue("texture-bakes");
  const loads = createCountedQueue("asset-loads");
  work.register(bakes);
  const unregister = work.register(loads);
  bakes.started(3);
  assertEquals(work.list().map((queue) => queue.name), ["texture-bakes", "asset-loads"]);
  assertEquals(work.pendingWork(), {
    total: 3,
    queues: {
      "texture-bakes": { pending: 3, completed: 0 },
      "asset-loads": { pending: 0, completed: 0 },
    },
  });
  unregister();
  assertEquals(work.list().map((queue) => queue.name), ["texture-bakes"]);
});

Deno.test("a duplicate queue name fails with TAE1201", () => {
  const work = createWorkQueues();
  work.register(createCountedQueue("asset-loads"));
  const error = assertThrows(() => work.register(createCountedQueue("asset-loads")));
  assert(isToyArtError(error, "TAE1201"), String(error));
});

Deno.test("settle with an unknown queue name rejects with TAE1205", async () => {
  const work = createWorkQueues();
  work.register(createCountedQueue("asset-loads"));
  const error = await assertRejects(() => work.settle({ queues: ["asset-lods"] }));
  assert(isToyArtError(error, "TAE1205"), String(error));
});

Deno.test("settle waits for pending queues and reports them", async () => {
  const work = createWorkQueues();
  const loads = createCountedQueue("asset-loads");
  work.register(loads);
  loads.started();
  const settling = work.settle();
  loads.finished();
  const report = await settling;
  assertEquals(report.settled, true);
  assertEquals(report.waitedFor, ["asset-loads"]);
  assertEquals(report.pending, {});
});

Deno.test("every Simulation has the workQueues Resource", () => {
  const simulation = createSimulation();
  assertEquals(simulation.world.resource("workQueues").list(), []);
  simulation.dispose();
});
