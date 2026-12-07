/**
 * User Timing marks of the profiler (DEV-10; M18 contract §5.1): with `marks`, one
 * `toyart:frame` mark per Frame and one measure per phase run, never per System; without `marks`,
 * nothing; `clearUserTiming` removes only the profiler's entries.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createSimulation } from "../loop/simulation.ts";
import { clearUserTiming, FRAME_MARK } from "./user_timing.ts";

function entries(name: string): number {
  return performance.getEntriesByName(name).length;
}

Deno.test("marks write a frame mark per Frame and a measure per phase run", () => {
  clearUserTiming();
  const simulation = createSimulation({ profile: "marks" });
  simulation.step(2);
  simulation.step(0);
  assertEquals(entries(FRAME_MARK), 2);
  assertEquals(entries("toyart:tick"), 2);
  assertEquals(entries("toyart:input"), 2);
  assertEquals(entries("toyart:postRender"), 2);
  assertEquals(entries("core.time"), 0, "never per System");
  clearUserTiming();
  assertEquals([entries(FRAME_MARK), entries("toyart:tick")], [0, 0]);
});

Deno.test("profiling without marks writes no User Timing entries", () => {
  clearUserTiming();
  const simulation = createSimulation({ profile: true });
  simulation.step(1);
  assertEquals([entries(FRAME_MARK), entries("toyart:tick")], [0, 0]);
  performance.mark("someone.else");
  clearUserTiming();
  assertEquals(entries("someone.else"), 1, "other entries stay");
  performance.clearMarks("someone.else");
});
