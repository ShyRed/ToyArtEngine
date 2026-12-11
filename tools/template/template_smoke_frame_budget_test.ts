/**
 * The starters' `frame-budget` step of `template:smoke` (M23 §3.2) over stubbed pages: the case
 * URLs, the settle and sampling rules (TAE9051, TAE9052, I3, no outline in a shadow map), the
 * report file and TAE9733 naming the largest pass. No browser.
 *
 * @module
 */

import { assert, assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import type { PendingWork, RenderPassReport, SettleReport } from "@toyart/engine";
import { noRenderPasses } from "../../packages/engine/src/profiling/render_pass_entries.ts";
import type { FrameSample } from "../../apps/sandbox/e2e/frame_budget_passes.ts";
import { readBudgets } from "../perf/budgets.ts";
import { TEMPLATE_SHORT_NAMES } from "./template_smoke_arguments.ts";
import {
  FRAME_BUDGET_QUALITIES,
  FRAME_BUDGET_STEP_MS,
  frameBudgetBreach,
  frameBudgetPageUrl,
  type FrameBudgetProbe,
  frameBudgetReportPath,
  measureFrameBudgetCase,
  runTemplateFrameBudget,
  STARTER_START_LEVELS,
} from "./template_smoke_frame_budget.ts";

/** A sample whose scene and grass passes and one shadow map drew. */
function sample(scene: number, grassTriangles: number, shadow = 10, outlineInShadow = 0) {
  const report = noRenderPasses() as unknown as {
    passes: Record<string, { drawCalls: number; triangles: number; materials: number }>;
    shadowMaps: unknown[];
  };
  report.passes.scene = { drawCalls: scene, triangles: scene * 100, materials: 3 };
  report.passes.grass = { drawCalls: 2, triangles: grassTriangles, materials: 1 };
  report.shadowMaps.push({
    drawCalls: shadow,
    triangles: shadow * 100,
    materials: 1,
    tagged: outlineInShadow > 0 ? { outline: outlineInShadow } : {},
  });
  return {
    drawCalls: scene + 2 + shadow,
    triangles: scene * 100 + grassTriangles + shadow * 100,
    passes: report as unknown as RenderPassReport,
  } satisfies FrameSample;
}

/** A settled report. */
const SETTLED: SettleReport = { settled: true, waitedMs: 5, rounds: 1, waitedFor: [], pending: {} };

/** Pending work with every queue idle and `completed` as given. */
function work(completed: number): PendingWork {
  return { total: 0, queues: { "room-content": { pending: 0, completed } } };
}

/** A stub page probe that returns `samples` in turn. */
function stubProbe(
  samples: readonly FrameSample[],
  options: { settle?: SettleReport; workAfter?: number } = {},
): FrameBudgetProbe & { frames: number; snapshots: number } {
  let next = 0;
  return {
    frames: 0,
    snapshots: 0,
    settle: () => Promise.resolve(options.settle ?? SETTLED),
    pendingWork() {
      this.snapshots++;
      return Promise.resolve(work(this.snapshots > 1 ? options.workAfter ?? 1 : 1));
    },
    waitFrames(frames) {
      this.frames += frames;
      return Promise.resolve();
    },
    sample: () => Promise.resolve(samples[Math.min(next++, samples.length - 1)]),
  };
}

Deno.test("M23 §3.2: the start Level of each Starter Template, as its Project Definition names it", async () => {
  const starters = TEMPLATE_SHORT_NAMES.filter((name) => name !== "toyart-game");
  assertEquals(Object.keys(STARTER_START_LEVELS).sort(), [...starters].sort());
  for (const template of starters) {
    const project = await Deno.readTextFile(
      new URL(`../../templates/content/${template}/client/toyart.project.ts`, import.meta.url),
    );
    assertStringIncludes(project, `startLevel: "${STARTER_START_LEVELS[template]}"`, template);
  }
  assertEquals(FRAME_BUDGET_QUALITIES, ["low", "high"]);
  assertEquals(FRAME_BUDGET_STEP_MS, 240_000, "4 minutes (TUNED)");
});

Deno.test("frameBudgetPageUrl opens the start Level on WebGL2 with automation", () => {
  assertEquals(
    frameBudgetPageUrl("http://127.0.0.1:5123/", "level.meadow-1", "low"),
    "http://127.0.0.1:5123/?automation=1&renderer=webgl2&quality=low&level=level.meadow-1",
  );
});

Deno.test("frameBudgetReportPath: frame-budget-<template>.json in the report folder, or none", () => {
  assertEquals(
    frameBudgetReportPath("toyart-topdown", "/r/template-report/"),
    "/r/template-report/frame-budget-toyart-topdown.json",
  );
  assertEquals(frameBudgetReportPath("toyart-topdown", null), null);
  assertEquals(frameBudgetReportPath("toyart-topdown", ""), null);
});

Deno.test("measureFrameBudgetCase: settles, samples five times three Frames apart, keeps the peaks", async () => {
  const probe = stubProbe([sample(40, 1000), sample(60, 500), sample(50, 9000)]);
  const peak = await measureFrameBudgetCase(probe, "case", Date.now() + 60_000);
  assertEquals(probe.frames, 15);
  assertEquals(probe.snapshots, 2, "one pendingWork() before and one after the samples");
  assertEquals(peak.drawCallPeak.drawCalls, 72);
  assertEquals(peak.trianglePeak.triangles, 5000 + 9000 + 1000);
});

Deno.test("measureFrameBudgetCase: TAE9051 unsettled, TAE9052 work meanwhile, I3 and outline checks", async () => {
  const deadline = Date.now() + 60_000;
  const unsettled = stubProbe([sample(40, 0)], {
    settle: { ...SETTLED, settled: false, pending: { "room-content": 1 } },
  });
  const notSettled = await assertRejects(() => measureFrameBudgetCase(unsettled, "c", deadline));
  assertStringIncludes(String(notSettled), "TAE9051");
  const busy = stubProbe([sample(40, 0)], { workAfter: 2 });
  const during = await assertRejects(() => measureFrameBudgetCase(busy, "c", deadline));
  assertStringIncludes(String(during), "TAE9052");
  const wrongSum = { ...sample(40, 0), drawCalls: 1 };
  const sum = await assertRejects(() =>
    measureFrameBudgetCase(stubProbe([wrongSum]), "c", deadline)
  );
  assertStringIncludes(String(sum), "(I3)");
  const hull = await assertRejects(() =>
    measureFrameBudgetCase(stubProbe([sample(40, 0, 10, 2)]), "c", deadline)
  );
  assertStringIncludes(String(hull), "shadow[0] 2");
});

Deno.test("frameBudgetBreach: TAE9733 names the case and its largest pass, by draws or triangles", async () => {
  const budgets = await readBudgets();
  const record = (quality: "low" | "high", item: FrameSample) => ({
    app: "toyart-openworld",
    level: "level.meadow",
    quality,
    ...item,
    trianglePeak: item,
  });
  assertEquals(
    frameBudgetBreach("toyart-openworld", record("low", sample(50, 1000)), budgets),
    null,
  );
  const draws = frameBudgetBreach("toyart-openworld", record("low", sample(150, 1000)), budgets);
  assertEquals(draws?.code, "TAE9733");
  assertStringIncludes(draws?.message ?? "", `"level.meadow at low": 162 draw calls`);
  assertStringIncludes(draws?.message ?? "", "Largest pass: scene (150)");
  const triangles = frameBudgetBreach(
    "toyart-openworld",
    record("high", sample(50, 2_000_000)),
    budgets,
  );
  assertEquals(triangles?.code, "TAE9733");
  assertStringIncludes(triangles?.message ?? "", "triangles, the limit is");
  assertStringIncludes(triangles?.message ?? "", "Largest pass: grass (2000000)");
});

Deno.test("runTemplateFrameBudget measures low then high, writes the report, then fails the breach", async () => {
  const budgets = await readBudgets();
  const dir = await Deno.makeTempDir();
  const opened: string[] = [];
  let closed = 0;
  const open = (url: string) => {
    opened.push(url);
    const draws = url.includes("quality=low") ? 200 : 100; // low is over its 120 draw calls
    return Promise.resolve({
      probe: stubProbe([sample(draws, 1000)]),
      close: () => {
        closed++;
        return Promise.resolve();
      },
    });
  };
  try {
    const options = {
      template: "toyart-topdown",
      origin: "http://127.0.0.1:1",
      startLevel: "level.garden",
      budgets,
      reportDir: dir,
      deadline: Date.now() + 60_000,
    };
    const error = await assertRejects(() => runTemplateFrameBudget(options, open));
    assertStringIncludes(String(error), "TAE9733");
    assertStringIncludes(String(error), "level.garden at low");
    assertEquals(opened.map((url) => new URL(url).searchParams.get("quality")), ["low", "high"]);
    assertEquals(closed, 2, "every page closed");
    const report = JSON.parse(
      await Deno.readTextFile(`${dir}/frame-budget-toyart-topdown.json`),
    );
    assertEquals(report.template, "toyart-topdown");
    assertEquals(
      report.cases.map((item: { quality: string; drawCalls: number }) => [
        item.quality,
        item.drawCalls,
      ]),
      [["low", 212], ["high", 112]],
      "both cases recorded before the failure",
    );
    assert(report.cases.every((item: { app: string }) => item.app === "toyart-topdown"));
    const within = await runTemplateFrameBudget(
      { ...options, reportDir: null },
      () =>
        Promise.resolve({ probe: stubProbe([sample(60, 1000)]), close: () => Promise.resolve() }),
    );
    assertEquals(within.length, 2);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
