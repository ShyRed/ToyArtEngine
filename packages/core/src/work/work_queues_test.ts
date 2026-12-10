import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { isToyArtError } from "../errors/toyart_error.ts";
import { createSimulation } from "../loop/simulation.ts";
import { createCountedQueue } from "./counted_queue.ts";
import type { SettleReport, WorkQueue } from "./work_queue.ts";
import { createWorkQueues, workQueuesSeams } from "./work_queues.ts";

/** A Frame source the test drives: `frames.next` resolves on the next `frames.work()`. */
function manualFrames() {
  let waiters: (() => void)[] = [];
  return {
    next: (): Promise<void> => new Promise((resolve) => waiters.push(resolve)),
    /** Works one Frame; resolves after its waiters ran. */
    async work(): Promise<void> {
      const woken = waiters;
      waiters = [];
      for (const wake of woken) wake();
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    get waiting(): number {
      return waiters.length;
    },
  };
}

/** A queue that is never idle. */
function stuckQueue(name: string): WorkQueue {
  return {
    name,
    pending: () => 1,
    completed: () => 0,
    whenIdle: () => new Promise(() => {}),
  };
}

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
  unregister(); // twice is harmless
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
  assert(error.message.includes("asset-loads"), error.message);
});

Deno.test("settle needs quietFrames worked Frames in a row with nothing pending", async () => {
  const frames = manualFrames();
  const work = createWorkQueues({ nextFrame: frames.next });
  work.register(createCountedQueue("asset-loads"));
  let report: unknown = null;
  const settling = work.settle({ quietFrames: 3 }).then((result) => report = result);
  await frames.work();
  await frames.work();
  assertEquals(report, null);
  await frames.work();
  await settling;
  assertEquals(report, {
    settled: true,
    waitedMs: (report as { waitedMs: number }).waitedMs,
    rounds: 0,
    waitedFor: [],
    pending: {},
  });
});

Deno.test("work that starts during a quiet Frame resets the count and adds a round", async () => {
  const frames = manualFrames();
  const work = createWorkQueues({ nextFrame: frames.next });
  const bakes = createCountedQueue("texture-bakes");
  const loads = createCountedQueue("asset-loads");
  work.register(bakes);
  work.register(loads);
  const settling = work.settle();
  await frames.work(); // quiet 1
  loads.started();
  await frames.work(); // not quiet: a load started
  assertEquals(frames.waiting, 1); // waiting on the load, rescanning at the next Frame (§3.2 CI)
  bakes.started();
  loads.finished();
  await new Promise((resolve) => setTimeout(resolve, 0));
  bakes.finished();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await frames.work();
  await frames.work();
  const report = await settling;
  assertEquals(report.settled, true);
  assertEquals(report.rounds, 2);
  assertEquals(report.waitedFor, ["asset-loads", "texture-bakes"]);
});

Deno.test("a queue that turns pending while another one holds the wait drains at the next Frame", async () => {
  const frames = manualFrames();
  const work = createWorkQueues({ nextFrame: frames.next });
  // `open-world-chunks` stands in for Chunks still building: idle only when the test says so.
  let chunksPending = 1;
  let chunksBuilt = () => {};
  const chunks: WorkQueue = {
    name: "open-world-chunks",
    pending: () => chunksPending,
    completed: () => 1 - chunksPending,
    whenIdle: () => new Promise((resolve) => chunksBuilt = resolve),
  };
  // `texture-bakes` drains: its whenIdle renders what waits at once.
  let deferredBakes = 0;
  let drains = 0;
  const bakes: WorkQueue = {
    name: "texture-bakes",
    pending: () => deferredBakes,
    completed: () => 0,
    whenIdle: () => {
      drains++;
      deferredBakes = 0;
      return Promise.resolve();
    },
  };
  work.register(chunks);
  work.register(bakes);
  const settling = work.settle({ timeoutMs: 10_000 });
  await new Promise((resolve) => setTimeout(resolve, 0)); // waiting on the Chunks
  deferredBakes = 4; // the last Chunks' materials defer their bakes
  await frames.work();
  assertEquals([drains, deferredBakes], [1, 0], "drained while the Chunks still build");
  chunksPending = 0;
  chunksBuilt();
  await frames.work();
  await frames.work();
  await frames.work();
  const report = await settling;
  assertEquals(report.settled, true);
  assertEquals(report.waitedFor, ["open-world-chunks", "texture-bakes"]);
  assertEquals(report.rounds, 2);
});

Deno.test("waitedFor lists queues in first-seen order", async () => {
  const work = createWorkQueues();
  const a = createCountedQueue("a-queue");
  const b = createCountedQueue("b-queue");
  work.register(a);
  work.register(b);
  b.started();
  const settling = work.settle();
  setTimeout(() => {
    b.finished();
    a.started();
    setTimeout(() => a.finished(), 0);
  }, 0);
  const report = await settling;
  assertEquals(report.waitedFor, ["b-queue", "a-queue"]);
  assertEquals(report.rounds, 2);
});

Deno.test("settle resolves settled false with the pending queues on a timeout", async () => {
  const work = createWorkQueues();
  work.register(stuckQueue("grass-heights"));
  work.register(createCountedQueue("asset-loads"));
  const report = await work.settle({ timeoutMs: 20 });
  assertEquals(report.settled, false);
  assertEquals(report.pending, { "grass-heights": 1 });
  assertEquals(report.waitedFor, ["grass-heights"]);
  assert(report.waitedMs >= 15, String(report.waitedMs));
});

Deno.test("settle times out while waiting for Frames that never come", async () => {
  const work = createWorkQueues({ nextFrame: () => new Promise(() => {}) });
  const report = await work.settle({ timeoutMs: 10 });
  assertEquals([report.settled, report.rounds], [false, 0]);
});

Deno.test("settle({ queues }) waits only for the named queues", async () => {
  const work = createWorkQueues();
  work.register(stuckQueue("open-world-chunks"));
  const loads = createCountedQueue("asset-loads");
  work.register(loads);
  const report = await work.settle({ queues: ["asset-loads"], timeoutMs: 1_000 });
  assertEquals([report.settled, report.waitedFor], [true, []]);
});

Deno.test("disposing the registry rejects a waiting settle and later settles with TAE1111", async () => {
  const work = createWorkQueues();
  work.register(stuckQueue("texture-bakes"));
  const settling = work.settle({ timeoutMs: 10_000 });
  workQueuesSeams(work).dispose();
  const error = await assertRejects(() => settling);
  assert(isToyArtError(error, "TAE1111"), String(error));
  const later = await assertRejects(() => work.settle());
  assert(isToyArtError(later, "TAE1111"), String(later));
});

Deno.test("settleWith counts quiet Frames from its own Frame source", async () => {
  const work = createWorkQueues({ nextFrame: () => new Promise(() => {}) });
  let frames = 0;
  const report = await workQueuesSeams(work).settleWith({ quietFrames: 4 }, () => {
    frames++;
    return Promise.resolve();
  });
  assertEquals([report.settled, frames], [true, 4]);
});

Deno.test("a Frame source that rejects ends settleWith as not settled", async () => {
  const work = createWorkQueues();
  const report = await workQueuesSeams(work).settleWith(
    { timeoutMs: 10_000 },
    () => Promise.reject(new Error("no more Ticks")),
  );
  assertEquals([report.settled, report.rounds], [false, 0]);
});

Deno.test("every Simulation has the workQueues Resource; dispose rejects a waiting settle", async () => {
  const simulation = createSimulation();
  const work = simulation.world.resource("workQueues");
  assertEquals(work.list(), []);
  work.register(stuckQueue("level-warm-up"));
  const settling = work.settle({ timeoutMs: 10_000 });
  simulation.dispose();
  const error = await assertRejects(() => settling);
  assert(isToyArtError(error, "TAE1111"), String(error));
});

/** A queue pending until `finish()`, whose `whenIdle()` ends at once (resolves, or rejects). */
function earlyIdleQueue(name: string, idle: "resolve" | "reject") {
  let pending = 1;
  let calls = 0;
  const queue: WorkQueue = {
    name,
    pending: () => pending,
    completed: () => 1 - pending,
    whenIdle: () => {
      calls++;
      return idle === "resolve" ? Promise.resolve() : Promise.reject(new Error("lost"));
    },
  };
  return {
    queue,
    finish: () => pending = 0,
    get calls(): number {
      return calls;
    },
  };
}

for (const idle of ["resolve", "reject"] as const) {
  Deno.test(`a whenIdle() that ${idle}s while still pending lets timers run (no spin)`, async () => {
    const work = createWorkQueues();
    const early = earlyIdleQueue("grass-heights", idle);
    work.register(early.queue);
    setTimeout(early.finish, 5);
    const report = await work.settle({ timeoutMs: 2_000 });
    assertEquals([report.settled, report.waitedFor], [true, ["grass-heights"]]);
    assert(report.rounds < 500, `rounds ${report.rounds}`);
    assert(early.calls < 500, `whenIdle calls ${early.calls}`);
  });
}

/** The next task. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

Deno.test("a queue unregistered while settle waits on it is neither awaited nor reported", async () => {
  const work = createWorkQueues();
  const unregister = work.register(stuckQueue("lost"));
  const settling = work.settle({ timeoutMs: 2_000 });
  await nextTask();
  unregister();
  const report = await settling;
  assertEquals([report.settled, report.waitedFor, report.pending], [true, ["lost"], {}]);
});

Deno.test("a named queue unregistered during settle is no longer awaited or reported", async () => {
  const work = createWorkQueues();
  work.register(createCountedQueue("asset-loads"));
  const unregister = work.register(stuckQueue("texture-bakes"));
  const settling = work.settle({ queues: ["asset-loads", "texture-bakes"], timeoutMs: 2_000 });
  await nextTask();
  unregister();
  const report = await settling;
  assertEquals([report.settled, report.pending], [true, {}]);
});

Deno.test("a queue registered while settle waits on another one is awaited and reported", async () => {
  const work = createWorkQueues();
  work.register(stuckQueue("texture-bakes"));
  const settling = work.settle({ timeoutMs: 50 });
  await nextTask();
  work.register(stuckQueue("sfx-renders"));
  const report = await settling;
  assertEquals(report.settled, false);
  assertEquals(report.waitedFor, ["texture-bakes", "sfx-renders"]);
  assertEquals(report.pending, { "texture-bakes": 1, "sfx-renders": 1 });
});

Deno.test("a pending queue registered during quiet Frames resets the count", async () => {
  const frames = manualFrames();
  const work = createWorkQueues({ nextFrame: frames.next });
  let report: SettleReport | null = null;
  const settling = work.settle().then((result) => report = result);
  await frames.work(); // quiet 1
  const sfx = createCountedQueue("sfx-renders");
  sfx.started();
  work.register(sfx);
  await frames.work(); // not quiet: the new queue is pending
  sfx.finished();
  await nextTask();
  await frames.work();
  assertEquals(report, null);
  await frames.work();
  await settling;
  assertEquals([report!.settled, report!.waitedFor], [true, ["sfx-renders"]]);
});
