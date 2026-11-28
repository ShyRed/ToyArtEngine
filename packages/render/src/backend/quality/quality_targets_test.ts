/**
 * The browser backend's Quality switch targets (M03 contract §8.5): the pixel ratio cap of the new
 * level reaches the drawing buffer only at the swap (step 6), never in step 2, so a resize while
 * the switch compiles keeps the shown level's cap; the swap disposes the previous pipeline.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { qualitySettings } from "../../quality.ts";
import type { PostPipeline } from "../post/post_pipeline.ts";
import type { ThreeModule, WebGPURenderer } from "../three_types.ts";
import { createQualityTargets } from "./quality_targets.ts";

function fakePipeline(name: string, events: string[]): PostPipeline {
  return { dispose: () => events.push(`dispose:${name}`) } as unknown as PostPipeline;
}

Deno.test("quality targets: step 2 applies settings only; the swap shows the new pixel ratio cap", () => {
  const events: string[] = [];
  const backend = { pipeline: fakePipeline("high", events) };
  const targets = createQualityTargets({
    three: {} as ThreeModule,
    renderer: {
      setPixelRatio: () => events.push("renderer.setPixelRatio"),
    } as unknown as WebGPURenderer,
    counters: { beginQualitySwitch() {}, endQualitySwitch() {} },
    backend,
    buildPipeline: (level) => fakePipeline(level, events),
    apply: (level) => events.push(`apply:${level}`),
    showPixelRatioCap: (cap) => events.push(`showPixelRatioCap:${cap}`),
    afterSwap: () => events.push("afterSwap"),
  });
  targets.applySettings("low");
  assertEquals(events, ["apply:low"], "no pixel ratio change before the swap");
  const next = targets.buildPipeline("low");
  targets.swap(next, "low");
  assertEquals(events, [
    "apply:low",
    `showPixelRatioCap:${qualitySettings("low").pixelRatioCap}`,
    "dispose:high",
    "afterSwap",
  ]);
  assertEquals(backend.pipeline, next);
});
