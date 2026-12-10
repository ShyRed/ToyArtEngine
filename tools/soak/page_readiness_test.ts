/**
 * The soak browser's heap reference waits until the page settles (M24 §3.5): "ready" when
 * `__toyart.settle()` settled, "unsettled" with the pending queues otherwise.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { describeSettle, pageReadiness, READY_AT_ONCE } from "./page_readiness.ts";

type Report = {
  settled: boolean;
  pending: Record<string, number>;
  waitedMs: number;
  rounds: number;
  waitedFor: string[];
};
type Fake = { settle?(options: { timeoutMs: number }): Promise<Report> };

async function withToyart<T>(toyart: Fake | undefined, run: () => Promise<T>): Promise<T> {
  const global = globalThis as { __toyart?: Fake };
  const before = global.__toyart;
  global.__toyart = toyart;
  try {
    return await run();
  } finally {
    global.__toyart = before;
  }
}

Deno.test("pageReadiness is ready once the page settled, passing its timeout on", async () => {
  const asked: number[] = [];
  const fake: Fake = {
    settle: ({ timeoutMs }) => {
      asked.push(timeoutMs);
      return Promise.resolve({
        settled: true,
        pending: {},
        waitedMs: 1_250,
        rounds: 2,
        waitedFor: ["open-world-chunks", "texture-bakes"],
      });
    },
  };
  assertEquals(await withToyart(fake, () => pageReadiness(1_000)), {
    readiness: "ready",
    pending: {},
    waitedMs: 1_250,
    rounds: 2,
    waitedFor: ["open-world-chunks", "texture-bakes"],
  });
  assertEquals(asked, [1_000]);
});

Deno.test("pageReadiness reports an unsettled page with its pending Work Queues", async () => {
  const pending = { "open-world-chunks": 3, "generated-content": 1 };
  const waitedFor = ["open-world-chunks", "generated-content"];
  const fake: Fake = {
    settle: () => Promise.resolve({ settled: false, pending, waitedMs: 20, rounds: 1, waitedFor }),
  };
  assertEquals(await withToyart(fake, () => pageReadiness(20)), {
    readiness: "unsettled",
    pending,
    waitedMs: 20,
    rounds: 1,
    waitedFor,
  });
});

Deno.test("pageReadiness has nothing to wait for without __toyart.settle", async () => {
  assertEquals(await withToyart(undefined, () => pageReadiness(20)), READY_AT_ONCE);
  assertEquals(await withToyart({}, () => pageReadiness(20)), READY_AT_ONCE);
});

Deno.test("describeSettle says how long the page waited, for what, and what is still pending", () => {
  assertEquals(describeSettle(READY_AT_ONCE), "settled after 0.0 s, 0 rounds, waited for nothing");
  assertEquals(
    describeSettle({
      readiness: "ready",
      pending: {},
      waitedMs: 27_400,
      rounds: 1,
      waitedFor: ["open-world-chunks"],
    }),
    "settled after 27.4 s, 1 round, waited for open-world-chunks",
  );
  assertEquals(
    describeSettle({
      readiness: "unsettled",
      pending: { "texture-bakes": 4 },
      waitedMs: 60_000,
      rounds: 3,
      waitedFor: ["open-world-chunks", "texture-bakes"],
    }),
    "not settled after 60.0 s, 3 rounds, waited for open-world-chunks, texture-bakes; " +
      'pending {"texture-bakes":4}',
  );
});
