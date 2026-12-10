/**
 * The Quality switch sequence (M03 contract §8.5) with real post pipelines over a recording TSL
 * stand-in and a renderer whose `compileAsync` must never be called: steps 1–6 in order, one
 * warm-up render, the pixel ratio only at the swap, the guard exemption open until after the
 * warm-up, supersede, TAE2008 restore, TAE2009, and the projection rebuild.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { captureLogs, isToyArtError } from "@toyart/core";
import type { QualityLevel } from "../../quality.ts";
import { PostPipeline } from "../post/post_pipeline.ts";
import { createPostUniforms } from "../post/post_uniforms.ts";
import { recordingThree, recordOf } from "../post/recording_tsl.ts";
import type { Scene, WebGPURenderer } from "../three_types.ts";
import { QualityController, type QualityTargets } from "./quality_controller.ts";
import type { AdaptiveFrameSample } from "./adaptive_quality.ts";

function harness(options: { failCompileFor?: QualityLevel } = {}) {
  const recording = recordingThree();
  const events: string[] = [];
  let exemptions = 0;
  const renderer = {
    setRenderTarget() {},
    setPixelRatio: () => events.push("pixelRatio"),
    setSize() {},
    compileAsync: () => {
      throw new Error("renderer.compileAsync must not be used (the pass has its own context)");
    },
  } as unknown as WebGPURenderer;
  const uniforms = createPostUniforms(recording.three);
  const build = (level: QualityLevel) => {
    const pipeline = new PostPipeline({
      three: recording.three,
      addons: recording.addons,
      renderer,
      scene: {} as Scene,
      camera: {},
      level,
      backend: "webgpu",
      uniforms,
      tickTime: 0,
      floorOutput: recording.tsl.vec4(0, 0, 0, 0),
      edgeInk: (input) => input.color,
    });
    const compile = pipeline.compile.bind(pipeline);
    pipeline.compile = async () => {
      events.push(`compile:${level}:exempt=${exemptions > 0}`);
      if (options.failCompileFor === level) throw new Error("shader error");
      await compile();
    };
    return pipeline;
  };
  const targets: QualityTargets<PostPipeline> & { current: PostPipeline } = {
    counters: {
      beginQualitySwitch: () => {
        exemptions++;
        events.push("begin");
      },
      endQualitySwitch: () => {
        exemptions--;
        events.push("end");
      },
    },
    current: build("high"),
    applySettings: (level) => events.push(`settings:${level}`),
    buildPipeline: (level) => {
      events.push(`build:${level}`);
      return build(level);
    },
    warmUp: (pipeline) => {
      events.push(`warmUp:${pipeline.level}:exempt=${exemptions > 0}`);
      pipeline.renderTo({ width: 1, height: 1, dispose() {} }, 1, 1);
    },
    swap: (pipeline, level) => {
      renderer.setPixelRatio(level === "low" ? 1 : 2);
      events.push(`swap:${level}`);
      targets.current.dispose();
      targets.current = pipeline;
    },
  };
  events.length = 0;
  const controller = new QualityController(targets, "high", false);
  return { controller, targets, events, recording, exemptions: () => exemptions };
}

/** One worked Frame of `intervalMs` at 60 fps, dynamic resolution at its floor. */
function sample(intervalMs: number): AdaptiveFrameSample {
  return {
    intervalMs,
    targetMs: 1000 / 60,
    gpuMs: NaN,
    frameWorkMs: NaN,
    dynamicAtFloor: true,
    dynamicAtCeiling: false,
    targetRelaxed: false,
  };
}

Deno.test("whenIdle resolves after the switch and completed counts it (M24 quality-switch)", async () => {
  const { controller } = harness();
  await controller.whenIdle(); // nothing pending
  const done = controller.request("low");
  let idle = false;
  const waiting = controller.whenIdle().then(() => idle = true);
  assertEquals([controller.busy, controller.completed], [true, 0]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(idle, false, "a pending switch waits for its Frame boundary");
  await settle(controller);
  await Promise.all([done, waiting]);
  assertEquals([idle, controller.busy, controller.completed], [true, false, 1]);
});

/** Runs Frames until the controller is idle. */
async function settle(controller: QualityController<PostPipeline>) {
  for (let frame = 0; frame < 10 && controller.busy; frame++) {
    controller.frame(sample(16));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

Deno.test("quality switch: steps 1–6 in order at the next Frame boundary", async () => {
  const { controller, targets, events, recording, exemptions } = harness();
  const done = controller.request("low");
  assertEquals(events, [], "nothing happens before the next render.quality");
  assertEquals(controller.level, "high");
  controller.frame(sample(16));
  assertEquals(controller.switching, true);
  await settle(controller);
  await done;
  assertEquals(events, [
    "begin",
    "settings:low",
    "build:low",
    "compile:low:exempt=true",
    "warmUp:low:exempt=true",
    "pixelRatio",
    "swap:low",
    "end",
  ]);
  assertEquals(controller.level, "low");
  assertEquals(controller.switching, false);
  assertEquals(exemptions(), 0);
  // The new pipeline compiled through its scene pass (never renderer.compileAsync) and rendered
  // once (the warm-up) before it was shown.
  const pass = recording.passes.at(-1)?.node;
  assertEquals(recordOf(pass)?.extras.compiles, 1);
  assertEquals(recording.pipelines.at(-1)?.renders, 1);
  assertEquals(targets.current.level, "low");
});

Deno.test("quality switch: same level resolves at once; unknown level throws TAE2009", async () => {
  const { controller, events } = harness();
  await controller.request("high");
  assertEquals(events, []);
  const error = assertThrows(() => controller.request("extreme" as QualityLevel));
  assert(isToyArtError(error, "TAE2009"));
});

Deno.test("quality switch: a newer request supersedes a pending one", async () => {
  const { controller, events } = harness();
  const first = controller.request("low");
  const second = controller.request("medium");
  await settle(controller);
  await Promise.all([first, second]);
  assertEquals(events.filter((event) => event.startsWith("build:")), ["build:medium"]);
  assertEquals(controller.level, "medium");
});

Deno.test("quality switch: a compile failure logs TAE2008, restores the previous level and rejects", async () => {
  const { controller, targets, events } = harness({ failCompileFor: "medium" });
  const logs = captureLogs();
  try {
    const before = targets.current;
    // Observe the rejection right away (it lands during settle()).
    const done = controller.request("medium").then(() => null, (error: unknown) => error);
    await settle(controller);
    const error = await done;
    assert(isToyArtError(error, "TAE2008"));
    assertEquals(logs.records.filter((record) => record.code === "TAE2008").length, 1);
    assertEquals(controller.level, "high");
    assertEquals(targets.current, before);
    assertEquals(events.includes("settings:high"), true, "previous settings restored");
    assertEquals(events.at(-1), "end");
    assertEquals(events.includes("pixelRatio"), false);
  } finally {
    logs.dispose();
  }
});

Deno.test("quality switch: a projection change runs the same sequence for the same level", async () => {
  const { controller, events } = harness();
  const done = controller.rebuild();
  await settle(controller);
  await done;
  assertEquals(events, [
    "begin",
    "settings:high",
    "build:high",
    "compile:high:exempt=true",
    "warmUp:high:exempt=true",
    "pixelRatio",
    "swap:high",
    "end",
  ]);
});

Deno.test("prewarm: compiles and warms up the current pipeline inside the exemption", async () => {
  const { controller, events, exemptions } = harness();
  await controller.prewarm();
  assertEquals(events, ["begin", "compile:high:exempt=true", "warmUp:high:exempt=true", "end"]);
  assertEquals(exemptions(), 0);
});

Deno.test("adaptive quality: a slow 3 s at the dynamic resolution floor steps down one level and logs TAE2014", async () => {
  const { controller } = harness();
  controller.autoQuality = true;
  const logs = captureLogs();
  try {
    for (let frame = 0; frame < 120 + 130; frame++) controller.frame(sample(30));
    await settle(controller);
    assertEquals(controller.level, "medium");
    assertEquals(logs.records.filter((record) => record.code === "TAE2014").length, 1);
  } finally {
    logs.dispose();
  }
});

Deno.test("adaptive quality: off while the render clock is frozen (M21 §16)", async () => {
  const { controller } = harness();
  controller.autoQuality = true;
  controller.frozen = true;
  for (let frame = 0; frame < 120 + 400; frame++) controller.frame(sample(30));
  await settle(controller);
  assertEquals(controller.level, "high");
  assertEquals(controller.probing, false);
});
