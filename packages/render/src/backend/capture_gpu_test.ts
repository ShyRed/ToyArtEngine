/**
 * Capture and Quality switches on real WebGPU in Deno (M03 contract §8.5, §11.6, U3, U6, U9):
 * a deterministic capture after `step(n)` is byte-identical when repeated, renders at the capture
 * size, and a Quality switch round trip builds only inside its exemption (no TAE2013) and leaves the
 * next Frames build-free. Ignored without a WebGPU adapter.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, createSimulation } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { createRenderPlugin } from "../render_plugin.ts";
import {
  fakeCanvas,
  fakeContainer,
  gpuAdapterAvailable,
  harnessAddons,
  harnessThree,
  renderFrame,
} from "./gpu_test_harness.ts";
import { createRenderBackend, type MutableRenderStats } from "./render_backend.ts";
import { emptyRenderPassReport } from "../render_passes.ts";

const hasAdapter = await gpuAdapterAvailable();

async function setup() {
  const { three } = await harnessThree();
  const addons = await harnessAddons(three);
  const sim = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
  const world = sim.world;
  world.spawn({
    transform: { position: { x: 0, y: 0.5, z: 0 } },
    mesh: { shape: "sphere", color: "coral" },
  });
  world.spawn({
    transform: { position: { x: 1.5, y: 0.5, z: 0 } },
    mesh: { shape: "roundedBox", color: "tomato", family: "glossyPlastic" },
    readability: { role: "collectible" },
  });
  world.spawn({
    transform: { position: { x: 0, y: -0.05, z: 0 } },
    mesh: { shape: "box", size: { x: 10, y: 0.1, z: 8 }, family: "felt", color: "felt-grass" },
  });
  world.spawn({ transform: {}, camera: {} });
  const stats: MutableRenderStats = {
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
  const backend = await createRenderBackend({
    three,
    world,
    container: fakeContainer(320, 180),
    canvas: fakeCanvas(320, 180),
    preference: "webgpu",
    quality: "low",
    stats,
    addons,
    debugPreset: () => world.resource("style").preset,
  });
  const frame = () => {
    sim.step(1);
    backend.snapshot();
    renderFrame(backend);
  };
  return { sim, backend, stats, frame };
}

Deno.test({
  name:
    "capture: renders every pass at the capture size, not the canvas size; a non-blank opaque image",
  ignore: !hasAdapter,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const { sim, backend, frame } = await setup();
    try {
      for (let index = 0; index < 30; index++) frame();
      // The canvas is 320×180; the capture renders every pass at 640×360.
      const pixels = await backend.capturePixels({ width: 640, height: 360, deterministic: true });
      assertEquals([pixels.width, pixels.height, pixels.rgba.length], [640, 360, 640 * 360 * 4]);
      const seen = new Set<number>();
      for (let index = 0; index < pixels.rgba.length; index += 4 * 97) {
        seen.add(
          (pixels.rgba[index] << 16) | (pixels.rgba[index + 1] << 8) | pixels.rgba[index + 2],
        );
      }
      assert(seen.size > 4, `the capture shows the scene (${seen.size} colors)`);
      const first = pixels;
      // Alpha is opaque everywhere (the floor toe writes 1).
      for (let index = 3; index < first.rgba.length; index += 4 * 101) {
        assertEquals(first.rgba[index], 255);
      }
    } finally {
      backend.dispose();
      sim.dispose();
    }
  },
});

Deno.test({
  name: "deterministic capture after the same Ticks is byte-identical (U6)",
  ignore: !hasAdapter,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const { sim, backend, frame } = await setup();
    try {
      for (let index = 0; index < 30; index++) frame();
      const options = { width: 320, height: 180, deterministic: true } as const;
      const first = await backend.capturePixels(options);
      const second = await backend.capturePixels(options);
      const differing = first.rgba.findIndex((value, index) => value !== second.rgba[index]);
      assertEquals(differing, -1, "two deterministic captures of the same Tick are identical");
    } finally {
      backend.dispose();
      sim.dispose();
    }
  },
});

Deno.test({
  name: "quality switch round trip: builds only inside the switch, no TAE2013, build-free after",
  ignore: !hasAdapter,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const { sim, backend, stats, frame } = await setup();
    const logs = captureLogs();
    try {
      for (let index = 0; index < 5; index++) frame();
      for (const level of ["medium", "high", "low"] as const) {
        let settled = false;
        const done = backend.setQuality(level).finally(() => settled = true);
        for (let index = 0; index < 100 && !settled; index++) {
          frame(); // the switch starts at the next render.quality and compiles asynchronously
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        await done;
        assertEquals(backend.qualityLevel, level);
        frame();
        const before = { ...stats };
        for (let index = 0; index < 10; index++) frame();
        assertEquals(
          stats.nodeBuilds - before.nodeBuilds,
          0,
          `${level}: no builds after the switch`,
        );
        assertEquals(stats.pipelinesCreated - before.pipelinesCreated, 0, `${level}: no pipelines`);
      }
      const recompiles = logs.records.filter((record) => record.code === "TAE2013");
      assertEquals(recompiles.map((record) => record.message), []);
    } finally {
      logs.dispose();
      backend.dispose();
      sim.dispose();
    }
  },
});
