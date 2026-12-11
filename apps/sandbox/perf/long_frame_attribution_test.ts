/**
 * Long Frame attribution of `probe:fps` (PERF-18, M23 contract §7.3) on stubbed data: the order
 * work, system, render, script outside the Frame callback, gc-or-browser; Long Animation Frames
 * joined by time overlap with their top three scripts; the largest render pass.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { LongFrame, RenderPassReport } from "@toyart/engine";
import { isFrameCallback, type LoafEntry, type LoafScript, topScripts } from "./loaf_observer.ts";
import {
  attributeLongFrame,
  attributionOf,
  largestPass,
  overlappingScripts,
} from "./long_frames.ts";

function longFrame(overrides: Partial<LongFrame> = {}): LongFrame {
  return {
    frame: 10,
    startMs: 1_000,
    frameMs: 80,
    simulationMs: 5,
    renderCpuMs: 10,
    topSystem: { name: "game.move", ms: 4 },
    work: [],
    cause: "outside",
    ...overrides,
  };
}

function script(overrides: Partial<LoafScript> = {}): LoafScript {
  return {
    startMs: 1_010,
    durationMs: 30,
    sourceURL: "https://localhost/assets/index.js",
    sourceFunctionName: "onMessage",
    invoker: "Worker.onmessage",
    invokerType: "event-listener",
    ...overrides,
  };
}

const FRAME_CALLBACK = script({
  sourceFunctionName: "frame",
  invoker: "FrameRequestCallback",
  invokerType: "user-callback",
  durationMs: 60,
});

Deno.test("attribution follows §7.3: work, system, render, then scripts, then gc-or-browser", () => {
  const work = longFrame({ cause: "work", work: ["texture-bakes", "generation-pool"] });
  assertEquals(attributionOf(work, []), "work:texture-bakes,generation-pool");
  const system = longFrame({ cause: "system", topSystem: { name: "physics.step", ms: 60 } });
  assertEquals(attributionOf(system, [script()]), "system:physics.step");
  assertEquals(attributionOf(longFrame({ cause: "render" }), [script()]), "render");
  assertEquals(attributionOf(longFrame(), [FRAME_CALLBACK, script()]), "script:onMessage");
  assertEquals(attributionOf(longFrame(), [FRAME_CALLBACK]), "gc-or-browser");
  assertEquals(attributionOf(longFrame(), []), "gc-or-browser");
});

Deno.test("a script is named by its function, else its invoker, else its URL", () => {
  const anonymous = script({ sourceFunctionName: "" });
  assertEquals(attributionOf(longFrame(), [anonymous]), "script:Worker.onmessage");
  const bare = script({ sourceFunctionName: "", invoker: "" });
  assertEquals(attributionOf(longFrame(), [bare]), "script:https://localhost/assets/index.js");
});

Deno.test("the engine Frame callback is a requestAnimationFrame user callback", () => {
  assertEquals(isFrameCallback(FRAME_CALLBACK), true);
  assertEquals(isFrameCallback(script()), false);
  assertEquals(
    isFrameCallback(script({ invokerType: "user-callback", invoker: "setTimeout" })),
    false,
  );
});

Deno.test("Long Animation Frames join by time overlap and keep the top three scripts", () => {
  const frame = longFrame({ startMs: 1_000, frameMs: 80 });
  const loafs: LoafEntry[] = [
    { startMs: 900, durationMs: 60, scripts: [script({ sourceFunctionName: "before" })] },
    {
      startMs: 990,
      durationMs: 70,
      scripts: [
        script({ sourceFunctionName: "a", durationMs: 5 }),
        script({ sourceFunctionName: "b", durationMs: 25 }),
      ],
    },
    {
      startMs: 1_060,
      durationMs: 55,
      scripts: [
        script({ sourceFunctionName: "c", durationMs: 40 }),
        script({ sourceFunctionName: "d", durationMs: 10 }),
      ],
    },
    { startMs: 1_080, durationMs: 60, scripts: [script({ sourceFunctionName: "after" })] },
  ];
  const names = overlappingScripts(frame, loafs).map((entry) => entry.sourceFunctionName);
  assertEquals(names, ["c", "b", "d"]);
  assertEquals(
    topScripts([script({ durationMs: 1 }), script({ durationMs: 2 })], 1)[0].durationMs,
    2,
  );
});

Deno.test("the largest render pass by draw calls; null without a report", () => {
  const stats = (drawCalls: number) => ({ drawCalls, triangles: 0, materials: 0 });
  const report = {
    passes: { scene: stats(140), outline: stats(30), impostor: stats(160), post: stats(1) },
    shadowMaps: [],
  } as unknown as RenderPassReport;
  assertEquals(largestPass(report), { name: "impostor", drawCalls: 160 });
  assertEquals(largestPass(null), null);
  assertEquals(largestPass({ passes: { scene: stats(0) }, shadowMaps: [] } as never), null);
});

Deno.test("attributeLongFrame copies the engine numbers and adds scripts and the pass", () => {
  const frame = longFrame({ cause: "render", renderCpuMs: 50 });
  const pass = { name: "scene", drawCalls: 140 };
  const loafs: LoafEntry[] = [{ startMs: 1_000, durationMs: 80, scripts: [FRAME_CALLBACK] }];
  assertEquals(attributeLongFrame(frame, loafs, pass), {
    frame: 10,
    startMs: 1_000,
    frameMs: 80,
    cause: "render",
    attribution: "render",
    simulationMs: 5,
    renderCpuMs: 50,
    topSystem: { name: "game.move", ms: 4 },
    work: [],
    largestPass: pass,
    scripts: [FRAME_CALLBACK],
  });
});
