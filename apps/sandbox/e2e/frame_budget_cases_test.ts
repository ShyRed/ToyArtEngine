/**
 * The frame budget cases (M21 §18.3 note, M23 §3.1): the demo Levels join after the Look Target
 * cases at `high` and `low`, every case names its app, and no draw-call exception is left (the
 * M21 `lookGlade` ceiling is removed); an exception, should a later milestone add one, raises the
 * ceiling of its one case only, stays above the budget it replaces and names the milestone that
 * removes it.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { readBudgets } from "../../../tools/perf/budgets.ts";
import { DEMO_LEVEL_IDS } from "../../demo/src/start_level.ts";
import {
  DRAW_CALL_EXCEPTIONS,
  drawCallLimit,
  FRAME_BUDGET_CASES,
  FRAME_BUDGET_DEMO_LEVELS,
  FRAME_BUDGET_LOOK_LEVELS,
  frameBudgetApp,
} from "./frame_budget_cases.ts";
import { frameBudgetWeightKey } from "./frame_budget_shards.ts";

Deno.test("M23 §3.1: no draw-call exception is left; every case gets the budget's ceiling", () => {
  assertEquals(DRAW_CALL_EXCEPTIONS, []);
  assertEquals(drawCallLimit("lookGlade", "high", 300), { drawCalls: 300, exception: null });
  assertEquals(drawCallLimit("lookGlade", "low", 120), { drawCalls: 120, exception: null });
});

Deno.test("M23 §3.1: the demo Levels follow the Look Targets at high, then at low", () => {
  assertEquals(FRAME_BUDGET_DEMO_LEVELS, Object.keys(DEMO_LEVEL_IDS), "the demo's ?level= names");
  const demo = FRAME_BUDGET_CASES.filter((item) => frameBudgetApp(item) === "demo");
  assertEquals(
    demo.map((item) => item.kind === "level" ? `${item.level}@${item.quality}` : item.kind),
    [
      ...FRAME_BUDGET_DEMO_LEVELS.map((level) => `${level}@high`),
      ...FRAME_BUDGET_DEMO_LEVELS.map((level) => `${level}@low`),
    ],
  );
  const lastLook = FRAME_BUDGET_CASES.findLastIndex((item) =>
    item.kind === "level" && FRAME_BUDGET_LOOK_LEVELS.includes(item.level)
  );
  const firstDemo = FRAME_BUDGET_CASES.findIndex((item) => frameBudgetApp(item) === "demo");
  assertEquals(firstDemo, lastLook + 1, "the demo cases come right after the Look Targets");
  assertEquals(FRAME_BUDGET_CASES.slice(firstDemo).length, demo.length, "and end the list");
  for (const item of demo) assert(item.kind === "level" && item.look === undefined);
});

Deno.test("M23 §3.1: sandbox cases default to the sandbox; demo weight keys are their own", () => {
  const sandbox = FRAME_BUDGET_CASES.filter((item) => frameBudgetApp(item) === "sandbox");
  for (const item of sandbox) assert(item.kind !== "level" || item.app === undefined);
  assertEquals(
    frameBudgetWeightKey({ kind: "level", app: "demo", level: "tabletop", quality: "low" }),
    "demo:tabletop@low",
  );
  assertEquals(
    frameBudgetWeightKey({ kind: "level", level: "lookGlade", quality: "high", look: true }),
    "lookGlade@high",
  );
  const keys = FRAME_BUDGET_CASES.map(frameBudgetWeightKey);
  assertEquals(new Set(keys).size, keys.length, "every case has its own weight key");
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
