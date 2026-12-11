/**
 * The limits of the starters' `frame-budget` step (M23 §3.2): the Budget File's frame limits per
 * Quality for every starter, and TAE9733 naming the largest pass.
 *
 * @module
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { readBudgets } from "../perf/budgets.ts";
import { record, sample } from "./frame_budget_sample_fixture.ts";
import { frameBudgetBreach, starterFrameLimits } from "./template_smoke_frame_limits.ts";

Deno.test("frameBudgetBreach: TAE9733 names the case and its largest pass, by draws or triangles", async () => {
  const budgets = await readBudgets();
  const meadow = (quality: "low" | "high", item: ReturnType<typeof sample>) =>
    record("toyart-openworld", "level.meadow", quality, item);
  assertEquals(
    frameBudgetBreach("toyart-openworld", meadow("low", sample(50, 1000)), budgets),
    null,
  );
  const draws = frameBudgetBreach("toyart-openworld", meadow("low", sample(150, 1000)), budgets);
  assertEquals(draws?.code, "TAE9733");
  assertStringIncludes(draws?.message ?? "", `"level.meadow at low": 162 draw calls`);
  assertStringIncludes(draws?.message ?? "", "Largest pass: scene (150)");
  const garden = record("toyart-topdown", "level.garden", "high", sample(50, 2_000_000));
  const triangles = frameBudgetBreach("toyart-topdown", garden, budgets);
  assertEquals(triangles?.code, "TAE9733");
  assertStringIncludes(triangles?.message ?? "", "triangles, the limit is 1500000");
  assertStringIncludes(triangles?.message ?? "", "Largest pass: grass (2000000)");
});

Deno.test("starterFrameLimits: the Budget File's limits per Quality, never raised (M23 I1)", async () => {
  const budgets = await readBudgets();
  assertEquals(starterFrameLimits(budgets, "high"), { drawCalls: 300, triangles: 1_500_000 });
  assertEquals(starterFrameLimits(budgets, "low"), { drawCalls: 120, triangles: 300_000 });
});

Deno.test("the open-world starter at high: its measured 1.34 M triangles pass, 1.5 M is the limit", async () => {
  const budgets = await readBudgets();
  const measured = record("toyart-openworld", "level.meadow", "high", sample(260, 1_340_000));
  assertEquals(frameBudgetBreach("toyart-openworld", measured, budgets), null);
  const regressed = record("toyart-openworld", "level.meadow", "high", sample(260, 1_600_000));
  const breach = frameBudgetBreach("toyart-openworld", regressed, budgets);
  assertEquals(breach?.code, "TAE9733");
  assertStringIncludes(breach?.message ?? "", "triangles, the limit is 1500000");
});
