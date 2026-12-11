/**
 * The M03 automation methods (contract §12.5): style(), setStyle(), quality(), setQuality(),
 * renderInfo(), capturePixels(), frameTimes() and screenRect(). Headless Games report quality
 * "none", reject setQuality/capturePixels and throw from screenRect with TAE2002 and return [] from
 * frameTimes(); with a renderer every method forwards to it and returns JSON.
 *
 * @module
 */

import {
  assert,
  assertEquals,
  assertNotStrictEquals,
  assertRejects,
  assertThrows,
} from "@std/assert";
import {
  createGame,
  defineLevel,
  type Entity,
  type HeadlessGame,
  isToyArtError,
  type QualityLevel,
  type RenderEffects,
  type Renderer,
  setLogLevel,
} from "../mod.ts";
import { createStyleAutomation } from "./automation_style.ts";
import { createLogBook } from "./log_book.ts";
import { emptyRenderPassReport } from "../../render/src/render_passes.ts";

/** A started headless Game with one toy. */
async function startedGame(): Promise<HeadlessGame> {
  const game = createGame({
    headless: true,
    level: defineLevel({ name: "automationStyle", entities: [{ transform: {} }] }),
  });
  await game.start();
  return game;
}

function finish(game: HeadlessGame): void {
  game.stop();
  setLogLevel("*", "info");
}

/** Whether `error` is a ToyArtError with `code`. */
function hasCode(error: unknown, code: string): boolean {
  return isToyArtError(error) && error.code === code;
}

Deno.test("style() is a JSON snapshot; setStyle sets at once or transitions with durationS > 0", async () => {
  const game = await startedGame();
  try {
    const automation = await game.loadAutomation();
    const first = automation.style();
    assertEquals(first.base, { blend: { diorama: 1 }, overrides: 0 });
    assertEquals(first.layers, []);
    assertEquals(first.transitioning, false);
    assertEquals(JSON.parse(JSON.stringify(first)), first);

    automation.setStyle({ blend: { diorama: 0.5, storybook: 0.5 } });
    assertEquals(automation.style().base.blend, { diorama: 0.5, storybook: 0.5 });
    assertEquals(automation.style().transitioning, false);
    assert(automation.style().version > first.version);

    automation.setStyle("storybook", { durationS: 0.5 });
    assertEquals(automation.style().transitioning, true);
    game.step(31);
    assertEquals(automation.style().transitioning, false);
    assertEquals(automation.style().base.blend, { storybook: 1 });

    game.style.push({ post: { vignette: { intensity: 0.2 } } }, { id: "dim" });
    game.step(1);
    assertEquals(automation.style().layers.map((layer) => layer.id), ["dim"]);
    const error = assertThrows(() => automation.setStyle("storybok" as never));
    assert(hasCode(error, "TAE4003"));
    assert(automation.errors().some((entry) => entry.code === "TAE4003"), "recorded in errors()");
  } finally {
    finish(game);
  }
});

Deno.test("headless: quality none, renderInfo zeros, setQuality/capturePixels reject and screenRect throws TAE2002", async () => {
  const game = await startedGame();
  try {
    const automation = await game.loadAutomation();
    assertEquals(automation.quality(), { level: "none", auto: false, switching: false });
    const info = automation.renderInfo();
    assertEquals([info.backend, info.quality, info.adapter], ["none", "none", "unknown"]);
    assertEquals([info.programs, info.nodeBuilds, info.drawCalls], [0, 0, 0]);
    assertEquals(info.effects.hullRoles, []);
    assertEquals(info.passes, emptyRenderPassReport(), "M24 §4.3: every pass 0 headless");
    assert(hasCode(await assertRejects(() => automation.setQuality("low")), "TAE2002"));
    assert(hasCode(await assertRejects(() => automation.capturePixels()), "TAE2002"));
    assertEquals(automation.frameTimes(), []);
    const id = game.world.entities[0].id;
    assert(
      hasCode(assertThrows(() => automation.screenRect(id, { width: 64, height: 32 })), "TAE2002"),
    );
  } finally {
    finish(game);
  }
});

/** A renderer stand-in that records the calls automation forwards. */
function fakeRenderer(): { renderer: Renderer; calls: string[] } {
  const calls: string[] = [];
  const effects: RenderEffects = {
    ao: false,
    edgePass: false,
    bloom: true,
    dof: "lite",
    antialias: "fxaa",
    outline: "hull",
    hullRoles: ["player", "collectible", "hazard"],
    shadowMapSize: 0,
  };
  let quality: QualityLevel = "high";
  const renderer = {
    backend: "webgl2",
    canvas: null,
    stats: {
      fps: 60,
      frameMs: 16,
      drawCalls: 12,
      triangles: 3400,
      objects: 9,
      programs: 38,
      nodeBuilds: 120,
      pipelinesCreated: 40,
      pipelines: 0,
      pipelinesSinceWarmUp: 0,
      passes: emptyRenderPassReport(),
      materials: 17,
      gpuMs: null,
      scale: 1,
      generated: {
        batches: 0,
        instances: 0,
        visibleInstances: 0,
        staticBatches: 0,
        pendingJobs: 0,
        appliedJobs: 0,
      },
      owners: { batches: 0, owners: 0, drawnOwners: 0 },
    },
    capture: () => Promise.reject(new Error("unused")),
    capturePixels: (options?: { deterministic?: boolean; width?: number; height?: number }) => {
      calls.push(`capturePixels ${JSON.stringify(options)}`);
      return Promise.resolve({
        width: 2,
        height: 1,
        rgba: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
      });
    },
    objectOf: () => undefined,
    shakeScale: 1,
    adapter: "swiftshader",
    frameTimes: () => [16, 17],
    screenRect: (entity: Entity, width: number, height: number) => {
      calls.push(`screenRect ${entity.id} ${width}x${height}`);
      return { x: 1, y: 2, width: 3, height: 4 };
    },
    get quality() {
      return quality;
    },
    qualitySwitching: false,
    effects,
    setQuality: (level: QualityLevel) => {
      calls.push(`setQuality ${level}`);
      quality = level;
      return Promise.resolve();
    },
    autoQuality: true,
    resolutionScale: 1,
    prewarm: () => Promise.resolve(),
    dynamicResolution: { enabled: true, scale: 1, ceiling: 1 },
    deviceLosses: 0,
    recovering: false,
    animationLod: { enabled: true, nearM: 20, midM: 50 },
    accessibility: {
      tiltShiftScale: 1,
      cameraLagScale: 1,
      outlineScale: 1,
      outlineOpacityFloor: 0,
      flashIntensityScale: 1,
      bloomScale: 1,
    },
    flash: () => true,
    flashStats: {
      requested: 0,
      suppressed: 0,
      guardOnsets: 0,
      guardDamped: 0,
      outputOnsetsMaxPerSecond: 0,
    },
    time: { nowS: 0, frozen: false, freeze() {}, unfreeze() {} },
    environment: {
      weight: 1,
      mapSize: 0,
      probe: new Float32Array(27),
      stats: { regenerations: 0, lastRegenerationMs: 0, version: 0 },
      invalidate() {},
    },
    bakes: {
      stats: { resident: 0, gpuBytes: 0, rendered: 0, cacheHits: 0, cacheMisses: 0, totalMs: 0 },
      whenIdle: () => Promise.resolve(),
      whenCached: () => Promise.resolve(),
    },
    grass: { stats: { blades: 0, cards: 0, tiles: 0, benders: 0 } },
    impostors: { stats: { species: 0, instances: 0, atlasBytes: 0, bakedMs: 0 } },
  } satisfies Renderer;
  return { renderer, calls };
}

Deno.test("with a renderer: quality, setQuality, renderInfo (the built graph's effects), capturePixels, frameTimes, screenRect", async () => {
  const game = await startedGame();
  try {
    const { renderer, calls } = fakeRenderer();
    const automation = createStyleAutomation(
      { game, renderer, isReady: () => true, assertUsable: () => {}, logBook: createLogBook() },
      (_method, fn) => fn(),
    );
    assertEquals(automation.quality(), { level: "high", auto: true, switching: false });
    await automation.setQuality("low");
    assertEquals(automation.quality().level, "low");
    const info = automation.renderInfo();
    assertEquals(info.backend, "webgl2");
    assertEquals(info.adapter, "swiftshader");
    assertEquals(info.quality, "low");
    assertEquals([info.programs, info.nodeBuilds, info.pipelinesCreated], [38, 120, 40]);
    assertEquals([info.drawCalls, info.triangles, info.materials], [12, 3400, 17]);
    assertEquals(info.effects.antialias, "fxaa", "the built graph, not the settings table");
    assertEquals(info.effects.hullRoles, ["player", "collectible", "hazard"]);
    assertEquals(info.passes, renderer.stats.passes, "M24 §4.3: renderer.stats.passes");
    assertNotStrictEquals(info.passes, renderer.stats.passes, "a copy, not the live report");
    assertEquals(JSON.parse(JSON.stringify(info)), info);

    const pixels = await automation.capturePixels({ width: 2, height: 1, deterministic: true });
    assertEquals(pixels, { width: 2, height: 1, rgba: btoa("\x01\x02\x03\x04\x05\x06\x07\x08") });
    assertEquals(automation.frameTimes(), [16, 17]);
    const id = game.world.entities[0].id;
    assertEquals(automation.screenRect(id, { width: 640, height: 360 }), {
      x: 1,
      y: 2,
      width: 3,
      height: 4,
    });
    assertEquals(
      automation.screenRect(99_999, { width: 640, height: 360 }),
      null,
      "no such Entity",
    );
    assertEquals(calls, [
      "setQuality low",
      'capturePixels {"width":2,"height":1,"deterministic":true}',
      `screenRect ${id} 640x360`,
    ]);
  } finally {
    finish(game);
  }
});
