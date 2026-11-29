/**
 * Clip-time event detection (ANI-06, M04 §13.3 step 6): events in (from, to], wrap-around for
 * looping clips, several crossings in time order.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { EventWindow, findCrossedEvents } from "./clip_events.ts";

const footsteps = { times: Float64Array.of(0, 0.25, 0.75), names: ["tap", "left", "right"] };

function crossed(from: number, to: number, wrapped = false): string[] {
  const window = new EventWindow();
  window.from = from;
  window.to = to;
  window.wrapped = wrapped;
  findCrossedEvents(footsteps, window);
  return [...window.indices.subarray(0, window.count)].map((i) => footsteps.names[i]);
}

Deno.test("an event fires when its time lies in (from, to]", () => {
  assertEquals(crossed(0.2, 0.25), ["left"]);
  assertEquals(crossed(0.25, 0.3), [], "exclusive start: no double fire");
  assertEquals(crossed(0.1, 0.2), []);
  assertEquals(crossed(0, 0.8), ["left", "right"], "several in one Tick, in time order");
});

Deno.test("a wrapped clock covers (from, end] then [0, to], in time order", () => {
  assertEquals(crossed(0.7, 0.3, true), ["right", "tap", "left"]);
  assertEquals(crossed(0.9, 0.01, true), ["tap"], "an event at 0 fires on the wrap");
});
