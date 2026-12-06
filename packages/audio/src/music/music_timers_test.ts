/**
 * The unnested beat timeout (`music_timers.ts`): it runs its callback once, and clearing it before
 * or after the message hop cancels it.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { clearUnnestedTimeout, GLOBAL_MUSIC_TIMERS, unnestedTimeout } from "./music_timers.ts";

/** Resolves after `ms` of real time. */
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

Deno.test("unnestedTimeout runs its callback once after the delay", async () => {
  let calls = 0;
  unnestedTimeout(() => calls++, 1);
  assertEquals(calls, 0, "never synchronously");
  await wait(50);
  assertEquals(calls, 1);
});

Deno.test("clearing cancels before and after the timer is armed", async () => {
  let calls = 0;
  clearUnnestedTimeout(unnestedTimeout(() => calls++, 1));
  const armed = unnestedTimeout(() => calls++, 40);
  await wait(5); // the message hop has armed the timer by now
  clearUnnestedTimeout(armed);
  await wait(80);
  assertEquals(calls, 0);
});

Deno.test("the global music timers use the unnested timeout", async () => {
  const order: string[] = [];
  GLOBAL_MUSIC_TIMERS.setTimeout(() => order.push("a"), 1);
  const cancelled = GLOBAL_MUSIC_TIMERS.setTimeout(() => order.push("b"), 1);
  GLOBAL_MUSIC_TIMERS.clearTimeout(cancelled);
  await wait(50);
  assertEquals(order, ["a"]);
});
