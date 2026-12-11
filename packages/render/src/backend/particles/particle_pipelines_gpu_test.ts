/**
 * Particle pipelines on a real GPU (REN-15, §9.3): with the full browser backend on every Quality
 * Preset, a burst of every particle preset builds its toy `particleSolid` / `particlePaper` /
 * `particleEmissive` pipeline without a WebGPU validation error. On `medium` and `high` the instance
 * matrices outgrow a uniform buffer and become a vertex buffer, so a mesh with one buffer per
 * particle attribute exceeded WebGPU's limit of 8 vertex buffers there and its particles never drew.
 * Ignored without a WebGPU adapter.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createSimulation, type Simulation } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import type { QualityLevel } from "../../quality.ts";
import { createRenderPlugin } from "../../render_plugin.ts";
import { emitParticles } from "../../particles/particle_burst.ts";
import { PARTICLE_PRESET_NAMES } from "../../particles/particle_presets.ts";
import {
  fakeCanvas,
  fakeContainer,
  gpuAdapterAvailable,
  harnessAddons,
  harnessThree,
  renderFrame,
} from "../gpu_test_harness.ts";
import { createRenderBackend, type MutableRenderStats } from "../render_backend.ts";
import { emptyRenderPassReport } from "../../render_passes.ts";

const hasAdapter = await gpuAdapterAvailable();
const WIDTH = 160;
const HEIGHT = 90;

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

function spawnScene(sim: Simulation): void {
  sim.world.spawn({ transform: { position: { x: 0, y: 2, z: 6 } }, camera: {} });
  sim.world.spawn({
    transform: { position: { x: 0, y: -0.05, z: 0 } },
    mesh: { shape: "box", size: { x: 6, y: 0.1, z: 6 }, family: "felt", color: "felt-grass" },
  });
}

async function renderEveryPreset(level: QualityLevel): Promise<void> {
  const { three } = await harnessThree();
  const addons = await harnessAddons(three);
  const sim = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
  spawnScene(sim);
  const stats = freshStats();
  const errors: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => errors.push(args.map(String).join(" "));
  const backend = await createRenderBackend({
    three,
    world: sim.world,
    container: fakeContainer(WIDTH, HEIGHT),
    canvas: fakeCanvas(WIDTH, HEIGHT),
    preference: "webgpu",
    quality: level,
    stats,
    addons,
    debugPreset: () => sim.world.resource("style").preset,
  });
  try {
    assertEquals(backend.backend, "webgpu");
    PARTICLE_PRESET_NAMES.forEach((preset, index) => {
      emitParticles(sim.world, preset, { x: index * 0.4 - 2, y: 1, z: 0 }, { count: 4 });
    });
    for (let frame = 0; frame < 4; frame++) {
      sim.step(1);
      backend.snapshot();
      renderFrame(backend);
    }
    // Pipeline errors arrive asynchronously (popErrorScope).
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert(stats.drawCalls > 0, `${level}: the pipeline draws`);
    assertEquals(
      errors.filter((message) => /pipeline|vertex buffer|WebGPU/i.test(message)),
      [],
      `${level}: no WebGPU pipeline error`,
    );
  } finally {
    console.error = originalError;
    backend.dispose();
    sim.dispose();
  }
}

for (const level of ["low", "medium", "high"] as const) {
  Deno.test({
    name: `GPU: every particle preset builds its pipeline on ${level} (≤ 8 vertex buffers)`,
    ignore: !hasAdapter,
    sanitizeOps: false,
    sanitizeResources: false,
    fn: () => renderEveryPreset(level),
  });
}
