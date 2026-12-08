/**
 * The pipeline count, pipelines since warm-up and the pipeline budget (M21 contract §9.2).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { RenderCounters } from "../render_counters.ts";
import { livePipelineCount, PipelineBudgetCheck, PipelinesSinceWarmUp } from "./pipeline_count.ts";

Deno.test("livePipelineCount: render pipelines in three's cache, compute pipelines not", () => {
  assertEquals(livePipelineCount({}), 0, "before init");
  const caches = new Map<string, { isComputePipeline?: boolean }>([
    ["a", {}],
    ["b", {}],
    ["c", { isComputePipeline: true }],
  ]);
  assertEquals(livePipelineCount({ _pipelines: { caches } }), 2);
});

Deno.test("PipelinesSinceWarmUp: only pipelines outside the exemption count, from the last warm-up", () => {
  const since = new PipelinesSinceWarmUp();
  since.created(false);
  since.created(true);
  assertEquals(since.count, 1);
  since.markWarmedUp();
  assertEquals(since.count, 0);
  since.created(true);
  assertEquals(since.count, 0, "captures and switches are exempt");
  since.created(false);
  assertEquals(since.count, 1);
});

Deno.test("RenderCounters: pipelinesSinceWarmUp follows the exemption window", () => {
  const backend = {
    createProgram: () => ({}),
    createRenderPipeline: () => ({}),
    createComputePipeline: () => ({}),
  };
  const counters = new RenderCounters({
    debug: { onNodeBuilderCreated: null },
    info: { memory: { programs: 0 } },
    backend,
    _nodes: { get: () => ({}), getForRender: () => ({}) },
  });
  counters.beginQualitySwitch();
  backend.createRenderPipeline();
  counters.endQualitySwitch();
  counters.markWarmedUp();
  backend.createRenderPipeline();
  backend.createComputePipeline();
  assertEquals(counters.pipelinesCreated, 3);
  assertEquals(counters.pipelinesSinceWarmUp, 2);
  assertEquals(counters.pipelines, 0, "no three pipeline cache in this stand-in");
  counters.dispose();
});

Deno.test("PipelineBudgetCheck: TAE2023 once per Level and Quality above the budget", () => {
  const logs = captureLogs();
  try {
    const check = new PipelineBudgetCheck();
    assertEquals(check.check("meadow", "high", 128, 128), false, "at the budget");
    assertEquals(check.check("meadow", "high", 129, 128), true);
    assertEquals(check.check("meadow", "high", 140, 128), false, "once per Level and Quality");
    assertEquals(check.check("meadow", "ultra", 170, 160), true);
    assertEquals(check.check("glade", "high", 129, 128), true);
    const warnings = logs.records.filter((record) => record.code === "TAE2023");
    assertEquals(warnings.length, 3);
    assertEquals(warnings[0].level, "warn");
  } finally {
    logs.dispose();
  }
});
