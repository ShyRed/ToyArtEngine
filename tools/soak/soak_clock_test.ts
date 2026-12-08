/**
 * The soak clock (M18 §16.3): the run's time starts when the browser session is up, not before
 * its startup.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { SoakClock } from "./soak_clock.ts";

Deno.test("SoakClock reads 0 while starting and counts from start() afterwards", () => {
  let now = 1_000;
  const clock = new SoakClock(() => now);
  now += 80_000; // an 80 s browser startup
  assertEquals(clock.elapsedS(), 0, "the join sample sits at the origin");
  assert(!clock.started);
  clock.start();
  assert(clock.started);
  assert(clock.startedIso !== "");
  now += 30_000;
  assertEquals(clock.elapsedS(), 30);
  clock.start(); // a second start keeps the origin
  assertEquals(clock.elapsedS(), 30);
});
