/**
 * The soak browser's heap reference waits for the settled Open World and then for idle generation
 * (M18 §16.3).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { pageReadiness } from "./page_readiness.ts";

type Fake = {
  openWorld?: { whenSettled(options: { timeoutMs: number }): Promise<void> };
  generation?: { whenIdle(): Promise<void> };
};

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

const settled = { whenSettled: () => Promise.resolve() };
const idle = { whenIdle: () => Promise.resolve() };
const never = () => new Promise<void>(() => {});

Deno.test("pageReadiness is ready once the Open World settled and generation is idle", async () => {
  const order: string[] = [];
  const fake: Fake = {
    openWorld: {
      whenSettled: () => Promise.resolve().then(() => void order.push("settled")),
    },
    generation: {
      whenIdle: () => {
        order.push("idle asked");
        return Promise.resolve();
      },
    },
  };
  assertEquals(await withToyart(fake, () => pageReadiness(1_000)), "ready");
  assertEquals(order, ["settled", "idle asked"], "generation is asked only after the settle");
});

Deno.test("pageReadiness reports an Open World that did not settle", async () => {
  const fake: Fake = {
    openWorld: { whenSettled: () => Promise.reject(new Error("timed out")) },
    generation: idle,
  };
  assertEquals(await withToyart(fake, () => pageReadiness(1_000)), "unsettled");
});

Deno.test("pageReadiness reports generation still running at the deadline", async () => {
  const fake: Fake = { openWorld: settled, generation: { whenIdle: never } };
  assertEquals(await withToyart(fake, () => pageReadiness(20)), "generating");
});

Deno.test("pageReadiness has nothing to wait for without an Open World or generation", async () => {
  assertEquals(await withToyart(undefined, () => pageReadiness(20)), "ready");
  assertEquals(await withToyart({ generation: idle }, () => pageReadiness(20)), "ready");
  assertEquals(await withToyart({ openWorld: settled }, () => pageReadiness(20)), "ready");
});

Deno.test("pageReadiness counts a rejected whenIdle (no procgen Plugin) as idle", async () => {
  const fake: Fake = {
    openWorld: settled,
    generation: { whenIdle: () => Promise.reject(new Error("TAE: no generation")) },
  };
  assertEquals(await withToyart(fake, () => pageReadiness(1_000)), "ready");
});
