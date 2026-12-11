/**
 * The limits of the starters' `frame-budget` step (M23 §3.2): the Budget File's frame limits per
 * Quality, the starter exceptions' ceilings, TAE9733 naming the largest pass and the notice for a
 * case within its exception.
 *
 * @module
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { readBudgets } from "../perf/budgets.ts";
import { record, sample } from "./frame_budget_sample_fixture.ts";
import {
  frameBudgetBreach,
  frameBudgetExceptionNotice,
  STARTER_FRAME_BUDGET_EXCEPTIONS,
  starterFrameLimits,
} from "./template_smoke_frame_limits.ts";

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

Deno.test("starterFrameLimits: the Budget File per Quality, an exception's ceiling for its case only", async () => {
  const budgets = await readBudgets();
  const high = budgets.limits.frame.desktopHigh;
  const low = budgets.limits.frame.mobileLow;
  assertEquals(starterFrameLimits(budgets, "toyart-topdown", "high"), {
    drawCalls: high.drawCalls,
    triangles: high.triangles,
    exception: null,
  });
  assertEquals(starterFrameLimits(budgets, "toyart-openworld", "low"), {
    drawCalls: low.drawCalls,
    triangles: low.triangles,
    exception: null,
  });
  const openWorld = starterFrameLimits(budgets, "toyart-openworld", "high");
  assertEquals(openWorld.drawCalls, high.drawCalls, "the draw limit is not excepted");
  assertEquals(openWorld.triangles, 2_300_000, "the triangle ceiling (TUNED, M23 §3.2 note)");
  assertEquals(
    starterFrameLimits(budgets, "toyart-openworld", "high", []).triangles,
    high.triangles,
  );
});

Deno.test("M23 I1: the starter exceptions only hold the open-world high triangles, above the Budget File", async () => {
  const budgets = await readBudgets();
  assertEquals(
    STARTER_FRAME_BUDGET_EXCEPTIONS.map((item) => [item.template, item.quality]),
    [["toyart-openworld", "high"]],
  );
  for (const exception of STARTER_FRAME_BUDGET_EXCEPTIONS) {
    assertEquals(exception.drawCalls, undefined, "no draw-call exception");
    assertEquals(budgets.limits.frame.desktopHigh.triangles, 1_500_000, "the limit is not raised");
  }
});

Deno.test("the open-world starter at high: its measured 2.17 M triangles pass, a regression past the ceiling fails", async () => {
  const budgets = await readBudgets();
  const measured = record("toyart-openworld", "level.meadow", "high", sample(170, 2_150_000));
  assertEquals(measured.trianglePeak.triangles, 2_168_000);
  assertEquals(frameBudgetBreach("toyart-openworld", measured, budgets), null);
  const notice = frameBudgetExceptionNotice("toyart-openworld", measured, budgets);
  assertStringIncludes(notice ?? "", "2168000 triangles (limit 1500000)");
  assertStringIncludes(notice ?? "", "awaits an owner decision");
  const regressed = record("toyart-openworld", "level.meadow", "high", sample(170, 2_400_000));
  const breach = frameBudgetBreach("toyart-openworld", regressed, budgets);
  assertEquals(breach?.code, "TAE9733");
  assertStringIncludes(breach?.message ?? "", "triangles, the limit is 2300000");
  const overDraws = record("toyart-openworld", "level.meadow", "high", sample(400, 1000));
  assertEquals(frameBudgetBreach("toyart-openworld", overDraws, budgets)?.code, "TAE9733");
  const within = record("toyart-openworld", "level.meadow", "high", sample(170, 1_000_000));
  assertEquals(frameBudgetExceptionNotice("toyart-openworld", within, budgets), null);
  assertEquals(frameBudgetExceptionNotice("toyart-topdown", measured, budgets), null);
});
