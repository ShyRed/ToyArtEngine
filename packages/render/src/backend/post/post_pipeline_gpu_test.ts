/**
 * The post pipeline on real WebGPU in Deno (M03 contract §8.1, §8.5; GTAO replaced by the
 * harness pass-through): every Quality Preset's graph compiles and draws (the `high` edge ink and
 * the `floor` MRT channel included), and Quality round trips free each old graph's render targets
 * (no GPU texture growth), and the `floor` channel bounds an opaque blob shadow on `medium` as
 * the alpha cap does on `low` (checklist item 5) while outline hulls stay as dark as on `low`.
 * Ignored without a WebGPU adapter.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, createSimulation, type Simulation } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import type { QualityLevel } from "../../quality.ts";
import { createRenderPlugin } from "../../render_plugin.ts";
import {
  fakeCanvas,
  fakeContainer,
  gpuAdapterAvailable,
  harnessAddons,
  harnessThree,
  renderFrame,
} from "../gpu_test_harness.ts";
import {
  createRenderBackend,
  type MutableRenderStats,
  type RenderBackend,
} from "../render_backend.ts";
import type { ThreeModule } from "../three_types.ts";
import { emptyRenderPassReport } from "../../render_passes.ts";

const hasAdapter = await gpuAdapterAvailable();

/** The renderer member the leak check reads. */
interface MemoryInfo {
  readonly info: { readonly memory: { readonly textures: number } };
}

function freshStats(): MutableRenderStats {
  return {
    fps: 0,
    frameMs: 0,
    drawCalls: 0,
    triangles: 0,
    objects: 0,
    programs: 0,
    nodeBuilds: 0,
    pipelinesCreated: 0,
    pipelines: 0,
    pipelinesSinceWarmUp: 0,
    passes: emptyRenderPassReport(),
    materials: 0,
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
  };
}

/** A backend over a small scene, plus the renderer it created (for `info.memory`). */
async function startBackend(
  level: QualityLevel,
  playerY = 0.5,
  outline: "auto" | "never" = "auto",
) {
  const harness = await harnessThree();
  let renderer: MemoryInfo | null = null;
  const Base = harness.three.WebGPURenderer as unknown as new (parameters: unknown) => MemoryInfo;
  class Recorded extends Base {
    constructor(parameters: unknown) {
      super(parameters);
      renderer = this;
    }
  }
  const three = { ...harness.three, WebGPURenderer: Recorded } as unknown as ThreeModule;
  const addons = await harnessAddons(three);
  const sim = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
  sim.world.spawn({
    transform: { position: { x: 0, y: playerY, z: 0 } },
    mesh: { shape: "sphere", color: "coral" },
    readability: { role: "player" },
    styleOverride: { outline },
  });
  sim.world.spawn({
    transform: { position: { x: 0, y: -0.05, z: 0 } },
    mesh: { shape: "box", size: { x: 8, y: 0.1, z: 8 }, family: "felt", color: "felt-grass" },
  });
  sim.world.spawn({ transform: {}, camera: {} });
  const stats = freshStats();
  const backend = await createRenderBackend({
    three,
    world: sim.world,
    container: fakeContainer(320, 180),
    canvas: fakeCanvas(320, 180),
    preference: "webgpu",
    quality: level,
    stats,
    addons,
    debugPreset: () => sim.world.resource("style").preset,
  });
  if (renderer === null) throw new Error("the backend created no renderer");
  return { sim, backend, stats, renderer: renderer as MemoryInfo };
}

function frame(sim: Simulation, backend: RenderBackend): void {
  sim.step(1);
  backend.snapshot();
  renderFrame(backend);
}

async function switchTo(sim: Simulation, backend: RenderBackend, level: QualityLevel) {
  let settled = false;
  const done = backend.setQuality(level).finally(() => settled = true);
  for (let index = 0; index < 100 && !settled; index++) {
    frame(sim, backend); // the switch starts at the next render.quality and compiles asynchronously
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  await done;
  // Texture Bakes the cache missed render one per Frame after a switch (M21 §11.2): let every
  // re-bake at the new size land, so texture counts compare settled states.
  await backend.bakes?.whenIdle();
  for (let index = 0; index < 3; index++) frame(sim, backend);
}

Deno.test({
  name: "post pipeline on WebGPU: high inks environment edges when the style turns them on",
  ignore: !hasAdapter,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const logs = captureLogs();
    const { sim, backend, stats } = await startBackend("high");
    try {
      const style = sim.world.resource("style");
      style.push({ post: { grain: 0 } }); // grain changes every Tick: keep the two captures comparable
      for (let index = 0; index < 5; index++) frame(sim, backend);
      assertEquals(backend.effects.edgePass, true);
      assertEquals(backend.effects.ao, true);
      assert(stats.drawCalls > 0, "the high graph draws");
      const capture = { width: 320, height: 180, deterministic: true } as const;
      const before = await backend.capturePixels(capture);
      const targets = [
        "characters",
        "interactive",
        "collectibles",
        "hazards",
        "environment",
      ] as const;
      style.push({ outline: { targets: [...targets] } });
      for (let index = 0; index < 3; index++) frame(sim, backend);
      const after = await backend.capturePixels(capture);
      let darker = 0;
      let brighter = 0;
      for (let index = 0; index < before.rgba.length; index += 4) {
        const delta = after.rgba[index] + after.rgba[index + 1] + after.rgba[index + 2] -
          (before.rgba[index] + before.rgba[index + 1] + before.rgba[index + 2]);
        if (delta < -6) darker++;
        if (delta > 6) brighter++;
      }
      assert(darker > 100, `edge ink darkens the silhouettes (${darker} pixels)`);
      assertEquals(brighter, 0, "ink only darkens");
      assertEquals(logs.records.filter((record) => record.level === "error"), []);
    } finally {
      logs.dispose();
      backend.dispose();
      sim.dispose();
    }
  },
});

Deno.test({
  name: "post pipeline on WebGPU: Quality round trips do not grow GPU textures",
  ignore: !hasAdapter,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const { sim, backend, renderer } = await startBackend("medium");
    try {
      for (let index = 0; index < 5; index++) frame(sim, backend);
      await switchTo(sim, backend, "low");
      await switchTo(sim, backend, "medium");
      const baseline = renderer.info.memory.textures;
      for (let round = 0; round < 3; round++) {
        await switchTo(sim, backend, "low");
        await switchTo(sim, backend, "high");
        await switchTo(sim, backend, "medium");
      }
      assertEquals(renderer.info.memory.textures, baseline, "textures after 3 round trips");
    } finally {
      backend.dispose();
      sim.dispose();
    }
  },
});

Deno.test({
  name: "post pipeline on WebGPU: ultra renders contact shadows, PCSS and MSAA without errors",
  ignore: !hasAdapter,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const logs = captureLogs();
    const { sim, backend, stats } = await startBackend("ultra");
    try {
      for (let index = 0; index < 5; index++) frame(sim, backend);
      assertEquals(backend.effects.antialias, "msaa4");
      assert(stats.drawCalls > 0, "the ultra graph draws");
      const pixels = await backend.capturePixels({ width: 160, height: 90, deterministic: true });
      let lit = 0;
      for (let index = 0; index < pixels.rgba.length; index += 4) {
        if (pixels.rgba[index] + pixels.rgba[index + 1] + pixels.rgba[index + 2] > 30) lit++;
      }
      assert(lit > 1000, `the ultra Frame is not black (${lit} lit pixels)`);
      assertEquals(logs.records.filter((record) => record.level === "error"), []);
    } finally {
      logs.dispose();
      backend.dispose();
      sim.dispose();
    }
  },
});

/**
 * Sum of R + G + B of the darkest pixel of a deterministic capture of a floating player sphere over
 * the board: its blob shadow at `blobOpacity`, its outline hull on (`auto`) or off (`never`).
 */
async function darkestPixel(
  level: QualityLevel,
  blobOpacity: number,
  outline: "auto" | "never",
): Promise<number> {
  const { sim, backend } = await startBackend(level, 1.2, outline);
  try {
    sim.world.resource("style").push({
      post: { grain: 0, vignette: { intensity: 0 } },
      lighting: { blobShadow: { opacity: blobOpacity, radiusScale: 1.5 } },
    });
    for (let index = 0; index < 5; index++) frame(sim, backend);
    const pixels = await backend.capturePixels({ width: 320, height: 180, deterministic: true });
    let darkest = Infinity;
    for (let index = 0; index < pixels.rgba.length; index += 4) {
      darkest = Math.min(
        darkest,
        pixels.rgba[index] + pixels.rgba[index + 1] + pixels.rgba[index + 2],
      );
    }
    return darkest;
  } finally {
    backend.dispose();
    sim.dispose();
  }
}

Deno.test({
  name: "post pipeline on WebGPU: the floor channel bounds an opaque blob shadow on medium",
  ignore: !hasAdapter,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    // low caps the blob alpha at 1 − minBrightness; medium lifts the cap and relies on the floor
    // MRT channel (§7.4), so it must end up at least about as bright as low under the same blob.
    const low = await darkestPixel("low", 1, "never");
    const medium = await darkestPixel("medium", 1, "never");
    assert(medium >= low * 0.9, `medium darkest ${medium} vs low ${low}`);
  },
});

Deno.test({
  name: "post pipeline on WebGPU: an outline hull clears the floor below it (not lifted on medium)",
  ignore: !hasAdapter,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    // Without blobs the darkest pixel is the player's hull outline over the board. A hull that
    // kept the board's floor would be lifted to minBrightness × the board's lit color on medium.
    const low = await darkestPixel("low", 0, "auto");
    const medium = await darkestPixel("medium", 0, "auto");
    assert(medium <= low * 1.03, `medium outline ${medium} vs low ${low}`);
  },
});
