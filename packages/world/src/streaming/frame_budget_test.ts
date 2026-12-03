/**
 * The activation frame budget (M13 §5, PERF-10): hasTime, carried time, p95 over 600 Frames and
 * the over-budget counter.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { FRAME_BUDGET_WINDOW, FrameBudget, STREAMING_FRAME_BUDGET_MS } from "./frame_budget.ts";

/** A manual clock. */
function clock() {
  const state = { now: 0 };
  return { state, now: () => state.now };
}

Deno.test("a Frame runs units while hasTime and records lastMs and maxMs", () => {
  const time = clock();
  const budget = new FrameBudget(STREAMING_FRAME_BUDGET_MS, time.now);
  assertEquals(budget.hasTime(), false, "no time outside a Frame");
  budget.begin();
  let units = 0;
  while (budget.hasTime()) {
    time.state.now += 0.5;
    budget.spend(0.5);
    units++;
  }
  budget.end();
  assertEquals(units, 4);
  assertEquals(budget.stats.lastMs, 2);
  assertEquals(budget.stats.maxMs, 2);
  assertEquals(budget.stats.frames, 1);
  assertEquals(budget.stats.overBudgetFrames, 0);
});

Deno.test("carried time counts toward the budget and the clock stops a Frame without spend", () => {
  const time = clock();
  const budget = new FrameBudget(2, time.now);
  budget.begin(1.5);
  assert(budget.hasTime());
  time.state.now += 0.6;
  assertEquals(budget.hasTime(), false, "the clock passed the budget");
  budget.end();
  assertEquals(budget.stats.lastMs, 1.5);
  budget.begin(5);
  assertEquals(budget.hasTime(), false);
  budget.end();
  assertEquals(budget.stats.maxMs, 5);
  assertThrows(() => new FrameBudget(0), RangeError);
});

Deno.test("a unit started after the budget was spent counts an over-budget Frame", () => {
  const time = clock();
  const budget = new FrameBudget(2, time.now);
  budget.begin();
  budget.spend(2.5); // one slow unit is not a scheduler bug
  budget.end();
  assertEquals(budget.stats.overBudgetFrames, 0);
  budget.begin();
  budget.spend(2);
  budget.spend(0.1); // started without hasTime()
  budget.end();
  assertEquals(budget.stats.overBudgetFrames, 1);
});

Deno.test("p95 looks at the last 600 Frames", () => {
  const time = clock();
  const budget = new FrameBudget(2, time.now);
  for (let i = 0; i < 100; i++) {
    budget.begin();
    budget.spend(i < 95 ? 1 : 3);
    budget.end();
  }
  assertEquals(budget.stats.p95Ms, 1);
  budget.begin();
  budget.spend(3);
  budget.end();
  assertEquals(budget.stats.p95Ms, 3);
  for (let i = 0; i < FRAME_BUDGET_WINDOW; i++) {
    budget.begin();
    budget.spend(0.25);
    budget.end();
  }
  assertEquals(budget.stats.p95Ms, 0.25, "older Frames left the window");
  assertEquals(budget.stats.maxMs, 3);
  assertEquals(budget.stats.frames, 701);
});
