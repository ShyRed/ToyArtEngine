/**
 * The draw-call exceptions of the frame budget (M21 §18.3 note): an exception raises the ceiling of
 * its one case only, stays above the budget it replaces and names the milestone that removes it.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { readBudgets } from "../../../tools/perf/budgets.ts";
import { DRAW_CALL_EXCEPTIONS, drawCallLimit, FRAME_BUDGET_CASES } from "./frame_budget_cases.ts";

Deno.test("a draw-call exception applies to its Level and Quality only", () => {
  assertEquals(drawCallLimit("lookGlade", "high", 300), {
    drawCalls: 350,
    exception: DRAW_CALL_EXCEPTIONS[0],
  });
  assertEquals(drawCallLimit("lookGlade", "low", 120), { drawCalls: 120, exception: null });
  assertEquals(drawCallLimit("lookMeadow", "high", 300), { drawCalls: 300, exception: null });
});

Deno.test("every draw-call exception names a case, a later milestone and a ceiling above budget", async () => {
  const budgets = await readBudgets();
  for (const exception of DRAW_CALL_EXCEPTIONS) {
    const label = `${exception.level} at ${exception.quality}`;
    assert(
      FRAME_BUDGET_CASES.some((item) =>
        item.kind === "level" && item.level === exception.level &&
        item.quality === exception.quality
      ),
      `${label} is a frame budget case`,
    );
    const budget = exception.quality === "high"
      ? budgets.limits.frame.desktopHigh.drawCalls
      : budgets.limits.frame.mobileLow.drawCalls;
    assert(exception.drawCalls > budget, `${label}: the ceiling is above the budget ${budget}`);
    assert(/^M\d+ [A-Z]+-\d+$/.test(exception.until), `${label}: until "${exception.until}"`);
  }
});
