/**
 * The shared per-Frame bake budget (M23 contract §9.3): Texture Bakes and Impostor bakes draw from
 * one budget per worked Frame, and an overspend by either rests both.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { BAKE_FRAME_BUDGET_MS } from "./bake_pacing.ts";
import { FrameBakeBudget } from "./frame_bake_budget.ts";

/** One consumer: submits `costMs` whenever the budget is open, counting its submits. */
function consumer(budget: FrameBakeBudget, costMs: number) {
  const bake = {
    submits: 0,
    frame() {
      if (!budget.open) return;
      bake.submits++;
      budget.spend(costMs);
    },
  };
  return bake;
}

Deno.test("FrameBakeBudget: two consumers share one budget per Frame", () => {
  const budget = new FrameBakeBudget();
  assertEquals(budget.budgetMs, BAKE_FRAME_BUDGET_MS);
  const textures = consumer(budget, 1);
  const impostors = consumer(budget, 1);
  budget.beginFrame();
  textures.frame();
  impostors.frame();
  assert(budget.open, "2 of 3 ms spent: the Frame stays open");
  textures.frame();
  assert(!budget.open, "3 ms spent: the Frame is closed");
  impostors.frame();
  assertEquals([textures.submits, impostors.submits], [2, 1]);
  assertEquals(budget.restFrames, 0, "within the budget: no rest Frame");
  budget.beginFrame();
  assert(budget.open, "the next Frame has a fresh budget");
});

Deno.test("FrameBakeBudget: an overspend by one consumer rests the other too", () => {
  const budget = new FrameBakeBudget();
  const textures = consumer(budget, 10); // a 10 ms bake: 3 Frames of rest (ceil(10/3) - 1)
  const impostors = consumer(budget, 1);
  budget.beginFrame();
  textures.frame();
  impostors.frame();
  assertEquals([textures.submits, impostors.submits], [1, 0], "closed after the overspend");
  assertEquals(budget.restFrames, 3);
  for (let frame = 0; frame < 3; frame++) {
    budget.beginFrame();
    impostors.frame();
    textures.frame();
  }
  assertEquals([textures.submits, impostors.submits], [1, 0], "three rest Frames for both");
  budget.beginFrame();
  impostors.frame();
  assertEquals(impostors.submits, 1, "the budget opens again after the rest");
});

Deno.test("FrameBakeBudget: the Frame's total decides the rest, whoever submitted", () => {
  const budget = new FrameBakeBudget();
  budget.beginFrame();
  budget.spend(2);
  assert(budget.open);
  budget.spend(5); // 7 ms in one Frame: ceil(7/3) - 1 = 2 rest Frames
  assertEquals(budget.restFrames, 2);
  budget.spend(Number.NaN);
  budget.spend(-1);
  assertEquals(budget.restFrames, 2, "no time, no change");
});
