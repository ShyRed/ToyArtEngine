/**
 * Exit criterion 3, real WebGPU in Deno (M03 contract §16.1, invariants U1 and U3): the browser
 * backend draws the post pipeline of `low` and of `medium` (GTAO replaced by a pass-through in the
 * harness) over a sphere grid of every Material Family plus a lineup of gameplay roles with
 * outline hulls, and renders a Frame after every Tick of 2 s Diorama → Storybook and
 * Storybook → Diorama transitions: no node build, no new pipeline, an unchanged program count.
 * Ignored without a WebGPU adapter.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, createSimulation, type Simulation } from "@toyart/core";
import { createStylePlugin, MATERIAL_FAMILIES } from "@toyart/style";
import type { QualityLevel } from "../quality.ts";
import { createRenderPlugin } from "../render_plugin.ts";
import {
  fakeCanvas,
  fakeContainer,
  gpuAdapterAvailable,
  harnessAddons,
  harnessThree,
  renderFrame,
} from "./gpu_test_harness.ts";
import {
  createRenderBackend,
  type MutableRenderStats,
  type RenderBackend,
} from "./render_backend.ts";
import { emptyRenderPassReport } from "../render_passes.ts";

const hasAdapter = await gpuAdapterAvailable();
const WIDTH = 320;
const HEIGHT = 180;

/** The reference sphere grid (one per family) plus a lineup with every gameplay role. */
function spawnScene(sim: Simulation): void {
  const world = sim.world;
  MATERIAL_FAMILIES.forEach((family, index) => {
    world.spawn({
      transform: { position: { x: (index % 5) * 2 - 4, y: 0.5, z: Math.floor(index / 5) * 2 - 2 } },
      mesh: { shape: "sphere", family, color: "coral" },
    });
  });
  const roles = ["player", "character", "interactive", "collectible", "hazard"] as const;
  roles.forEach((role, index) => {
    world.spawn({
      transform: { position: { x: index * 1.5 - 3, y: 0.5, z: 3 } },
      mesh: { shape: index % 2 === 0 ? "capsule" : "roundedBox", color: "coral" },
      readability: { role },
    });
  });
  world.spawn({
    transform: { position: { x: 0, y: -0.05, z: 0 } },
    mesh: { shape: "box", size: { x: 14, y: 0.1, z: 10 }, family: "felt", color: "felt-grass" },
  });
  world.spawn({ transform: { position: { x: 1, y: 2, z: 1 } }, light: { kind: "point" } });
  world.spawn({ transform: {}, camera: {} });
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

/** One Tick, the render snapshot, one rendered Frame. */
function tickAndRender(sim: Simulation, backend: RenderBackend): void {
  sim.step(1);
  backend.snapshot();
  renderFrame(backend);
}

async function measureTransitions(level: QualityLevel): Promise<void> {
  const { three } = await harnessThree();
  const addons = await harnessAddons(three);
  const sim = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
  spawnScene(sim);
  const stats = freshStats();
  const logs = captureLogs();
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
    for (let frame = 0; frame < 3; frame++) tickAndRender(sim, backend);
    await backend.prewarm();
    for (let frame = 0; frame < 3; frame++) tickAndRender(sim, backend);
    assert(stats.nodeBuilds > 0 && stats.programs > 0, "the warm-up built the scene");
    assert(stats.drawCalls > 0, "the pipeline draws");

    const style = sim.world.resource("style");
    for (const target of ["storybook", "diorama"] as const) {
      const before = { ...stats };
      style.transition(target, { durationS: 2 });
      for (let tick = 0; tick < 122; tick++) tickAndRender(sim, backend);
      assertEquals(style.transitioning, false, `${level}: the transition to ${target} finished`);
      assertEquals(stats.nodeBuilds - before.nodeBuilds, 0, `${level} → ${target}: node builds`);
      assertEquals(
        stats.pipelinesCreated - before.pipelinesCreated,
        0,
        `${level} → ${target}: pipelines created`,
      );
      assertEquals(stats.programs, before.programs, `${level} → ${target}: live programs`);
    }
    const recompiles = logs.records.filter((record) => record.code === "TAE2013");
    assertEquals(
      recompiles.map((record) => record.message),
      [],
      `${level}: the guard log is empty`,
    );
  } finally {
    logs.dispose();
    backend.dispose();
    sim.dispose();
  }
}

Deno.test({
  name: "zero recompiles on WebGPU: low, 2 s Diorama → Storybook → Diorama, a Frame per Tick",
  ignore: !hasAdapter,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: () => measureTransitions("low"),
});

Deno.test({
  name: "zero recompiles on WebGPU: medium (AO pass-through), 2 s Diorama → Storybook → Diorama",
  ignore: !hasAdapter,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: () => measureTransitions("medium"),
});
