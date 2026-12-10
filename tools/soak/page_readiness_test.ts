/**
 * The soak browser's heap reference waits until the page settles (M24 §3.5): "ready" when
 * `__toyart.settle()` settled, "unsettled" with the pending queues otherwise.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { pageReadiness } from "./page_readiness.ts";

type Report = { settled: boolean; pending: Record<string, number> };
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
      return Promise.resolve({ settled: true, pending: {} });
    },
  };
  assertEquals(await withToyart(fake, () => pageReadiness(1_000)), {
    readiness: "ready",
    pending: {},
  });
  assertEquals(asked, [1_000]);
});

Deno.test("pageReadiness reports an unsettled page with its pending Work Queues", async () => {
  const pending = { "open-world-chunks": 3, "generated-content": 1 };
  const fake: Fake = { settle: () => Promise.resolve({ settled: false, pending }) };
  assertEquals(await withToyart(fake, () => pageReadiness(20)), {
    readiness: "unsettled",
    pending,
  });
});

Deno.test("pageReadiness has nothing to wait for without __toyart.settle", async () => {
  assertEquals(await withToyart(undefined, () => pageReadiness(20)), {
    readiness: "ready",
    pending: {},
  });
  assertEquals(await withToyart({}, () => pageReadiness(20)), { readiness: "ready", pending: {} });
});
