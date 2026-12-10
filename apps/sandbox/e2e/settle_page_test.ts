import { assert, assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import type { PendingWork, SettleReport } from "@toyart/engine";
import {
  changedQueues,
  E2E_SETTLE_TIMEOUT_MS,
  e2eSettleOptions,
  measureBetweenSnapshots,
  SLOW_SETTLE_LOG_MS,
  slowSettleLine,
} from "./settle_page.ts";

function snapshot(queues: PendingWork["queues"]): PendingWork {
  let total = 0;
  for (const { pending } of Object.values(queues)) total += pending;
  return { total, queues };
}

/** A snapshot source that returns `snapshots` in turn and counts its calls. */
function snapshotsOf(...snapshots: PendingWork[]) {
  const calls = { count: 0 };
  return {
    calls,
    next: () => Promise.resolve(snapshots[Math.min(calls.count++, snapshots.length - 1)]),
  };
}

function report(waitedMs: number, rounds: number, waitedFor: string[]): SettleReport {
  return { settled: true, waitedMs, rounds, waitedFor, pending: {} };
}

const QUIET = snapshot({
  "texture-bakes": { pending: 0, completed: 4 },
  "scene-compiles": { pending: 0, completed: 2 },
});

Deno.test("changedQueues names queues whose completed changed or that are pending", () => {
  const before = snapshot({
    "texture-bakes": { pending: 0, completed: 4 },
    "asset-loads": { pending: 0, completed: 10 },
    "grass-heights": { pending: 0, completed: 2 },
  });
  const after = snapshot({
    "texture-bakes": { pending: 0, completed: 5 },
    "asset-loads": { pending: 0, completed: 10 },
    "grass-heights": { pending: 1, completed: 2 },
  });
  assertEquals(changedQueues(before, after), ["texture-bakes", "grass-heights"]);
  assertEquals(changedQueues(before, before), []);
});

Deno.test("measureBetweenSnapshots snapshots before and after the measurement and returns it", async () => {
  const order: string[] = [];
  const source = snapshotsOf(QUIET, QUIET);
  const result = await measureBetweenSnapshots(
    () => {
      order.push("snapshot");
      return source.next();
    },
    "capture",
    () => {
      order.push("measure");
      return Promise.resolve(42);
    },
  );
  assertEquals(result, 42);
  assertEquals(order, ["snapshot", "measure", "snapshot"]);
});

Deno.test("measureBetweenSnapshots fails with TAE9052 naming work that landed meanwhile", async () => {
  const landed = snapshot({
    "texture-bakes": { pending: 0, completed: 5 },
    "scene-compiles": { pending: 0, completed: 2 },
  });
  const error = await assertRejects(() =>
    measureBetweenSnapshots(
      snapshotsOf(QUIET, landed).next,
      "visual look-glade-ultra",
      () => Promise.resolve("pixels"),
    )
  );
  assertEquals((error as { code?: string }).code, "TAE9052");
  const message = (error as Error).message;
  assertStringIncludes(message, '"visual look-glade-ultra"');
  assertStringIncludes(message, "texture-bakes");
  assert(!message.includes("scene-compiles"), message);
});

Deno.test("measureBetweenSnapshots fails at once on a page that was not settled first", async () => {
  // A queue pending in the first snapshot fails the measurement even when it is idle by the
  // second one with the same completed count: the measured state was not final when it started.
  const busy = snapshot({
    "texture-bakes": { pending: 0, completed: 4 },
    "scene-compiles": { pending: 1, completed: 2 },
  });
  const error = await assertRejects(() =>
    measureBetweenSnapshots(snapshotsOf(busy, QUIET).next, "frame budget", () => Promise.resolve())
  );
  assertEquals((error as { code?: string }).code, "TAE9052");
  assertStringIncludes((error as Error).message, "scene-compiles");
});

Deno.test("measureBetweenSnapshots takes no snapshot after a measurement that throws", async () => {
  const source = snapshotsOf(QUIET, QUIET);
  await assertRejects(
    () => measureBetweenSnapshots(source.next, "capture", () => Promise.reject(new Error("lost"))),
    Error,
    "lost",
  );
  assertEquals(source.calls.count, 1);
});

Deno.test("slowSettleLine logs only settles of SLOW_SETTLE_LOG_MS or more", () => {
  assertEquals(slowSettleLine(report(SLOW_SETTLE_LOG_MS - 1, 3, ["texture-bakes"])), null);
  assertEquals(
    slowSettleLine(report(12_345, 2, ["texture-bakes", "impostor-bakes"])),
    "settle: 12.3 s, 2 rounds, waited for texture-bakes, impostor-bakes",
  );
  // Slow quiet Frames alone (no queue was pending): the wait was the Frames themselves.
  assertEquals(
    slowSettleLine(report(SLOW_SETTLE_LOG_MS, 1, [])),
    "settle: 5.0 s, 1 round, waited for nothing",
  );
});

Deno.test("ADR 0136: settlePage waits up to a hang guard by default; an explicit limit wins", () => {
  // Five times the engine's 60 s default: a slow runner's settle is not a failure.
  assertEquals(E2E_SETTLE_TIMEOUT_MS, 300_000);
  assertEquals(e2eSettleOptions(), { timeoutMs: E2E_SETTLE_TIMEOUT_MS });
  assertEquals(e2eSettleOptions({ queues: ["texture-bakes"] }), {
    queues: ["texture-bakes"],
    timeoutMs: E2E_SETTLE_TIMEOUT_MS,
  });
  assertEquals(e2eSettleOptions({ timeoutMs: 1_000 }), { timeoutMs: 1_000 });
});
