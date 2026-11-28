/**
 * Seconds to Ticks for the demo's Tick-counted timers.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { ticksFor } from "./ticks.ts";

Deno.test("ticksFor: the pickup squash (0.15 s + 0.12 s) is 16 Ticks at 60 Hz, never below 1", () => {
  assertEquals(ticksFor(0.15 + 0.12, 1 / 60), 16);
  assertEquals(ticksFor(0.5, 1 / 30), 15);
  assertEquals(ticksFor(0, 1 / 60), 1);
});
