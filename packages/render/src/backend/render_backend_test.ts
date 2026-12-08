/**
 * The render backend against a stand-in three.js module (`three_stand_in.ts`): the real render
 * System bodies write no Component data (REN-02, invariant 6), removed lights are disposed, and a
 * failed renderer init leaves no unhandled rejection.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { createSimulation, isToyArtError, type Simulation } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { qualitySettings } from "../quality.ts";
import { createRenderPlugin } from "../render_plugin.ts";
import { createRenderer } from "./create_renderer.ts";
import {
  createRenderBackend,
  type MutableRenderStats,
  type RenderBackend,
} from "./render_backend.ts";
import { standIn, standInThree } from "./three_stand_in.ts";
import type { ThreeModule } from "./three_types.ts";
import type { PostAddons } from "./three_types_post.ts";

function simulation(): Simulation {
  return createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "browser" })],
  });
}

function backendFor(sim: Simulation, three: ThreeModule): Promise<RenderBackend> {
  const stats: MutableRenderStats = {
    fps: 0,
    frameMs: 0,
    drawCalls: 0,
    triangles: 0,
    objects: 0,
    programs: 0,
    nodeBuilds: 0,
    pipelinesCreated: 0,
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
  };
  return createRenderBackend({
    three,
    world: sim.world,
    container: { clientWidth: 800, clientHeight: 600 } as HTMLElement,
    canvas: new EventTarget() as HTMLCanvasElement,
    preference: "auto",
    quality: "high",
    stats,
    addons: standIn() as unknown as PostAddons,
    debugPreset: () => sim.world.resource("style").preset,
  });
}

/** Run every render System body once per Frame, in §7.3 order. */
function runFrames(sim: Simulation, backend: RenderBackend, frames: number): void {
  for (let frame = 0; frame < frames; frame++) {
    sim.advance(1 / 60);
    backend.snapshot();
    backend.quality();
    backend.style();
    backend.sync();
    backend.particles();
    backend.camera();
    backend.lights();
    backend.cull();
    backend.draw();
  }
}

Deno.test("the render System bodies write no Component data (REN-02, invariant 6)", async () => {
  const sim = simulation();
  const world = sim.world;
  const toy = world.spawn({
    transform: { position: { x: 1, y: 2, z: 3 } },
    mesh: { shape: "sphere", color: "coral", castShadow: true },
  });
  const camera = world.spawn({ transform: {}, camera: { follow: toy.id } });
  const lamp = world.spawn({
    transform: { position: { x: 2, y: 2, z: 0 } },
    light: { kind: "point", intensity: 2, range: 5, castShadow: true },
  });
  const backend = await backendFor(sim, standInThree().three);
  const dataOf = () =>
    JSON.stringify([world.get(toy.id), world.get(camera.id), world.get(lamp.id)]);
  const before = dataOf();
  try {
    runFrames(sim, backend, 3);
    assert(backend.objectOf(toy.id) !== undefined, "render.sync created the toy's object");
    assertEquals(dataOf(), before);
  } finally {
    backend.dispose();
    sim.dispose();
  }
});

Deno.test("light Entities never create or dispose lights; dispose() frees the fixed pool (U8)", async () => {
  const { three, members } = standInThree();
  const created: string[] = [];
  const disposed: string[] = [];
  const countingLight = (kind: string) =>
    function () {
      created.push(kind);
      const light = standIn();
      light.dispose = () => disposed.push(kind);
      return light;
    };
  members.PointLight = countingLight("point");
  members.SpotLight = countingLight("spot");
  const sim = simulation();
  const world = sim.world;
  const a = world.spawn({ transform: {}, light: { kind: "point" } });
  const b = world.spawn({ transform: {}, light: { kind: "point" } });
  const backend = await backendFor(sim, three);
  const pool = created.length;
  try {
    runFrames(sim, backend, 1);
    world.despawn(a);
    b.light.kind = "spot";
    for (let index = 0; index < 20; index++) {
      world.spawn({ transform: {}, light: { kind: "point" } });
    }
    runFrames(sim, backend, 2);
    assertEquals(created.length, pool, "spawns, despawns and kind changes create no light");
    assertEquals(disposed, []);
  } finally {
    backend.dispose();
    sim.dispose();
  }
  assertEquals(disposed.length, pool, "dispose() frees every pool light (shadow maps included)");
});

Deno.test("a failed renderer init rejects with TAE2001 and leaves no unhandled rejection", async () => {
  const { three, members } = standInThree();
  members.WebGPURenderer = function () {
    const failure = Promise.reject(new Error("no GPU adapter"));
    failure.catch(() => {}); // three keeps the rejected init promise; only its users observe it
    return {
      init: () => failure,
      // three.js 0.187: dispose() awaits the pending init first, so it rejects too.
      dispose: async () => {
        await failure;
      },
    };
  };
  const error = await assertRejects(() =>
    createRenderer(three, {} as HTMLCanvasElement, "auto", qualitySettings("high"))
  );
  assert(isToyArtError(error, "TAE2001"), String(error));
  // Let the dispose() rejection settle; Deno fails the test on an unhandled rejection.
  await new Promise((resolve) => setTimeout(resolve, 0));
});

Deno.test("a WebGPU start that never settles falls back to a WebGL2 renderer (auto)", async () => {
  const { three, members } = standInThree();
  const forced: boolean[] = [];
  members.WebGPURenderer = function (parameters: { forceWebGL: boolean }) {
    forced.push(parameters.forceWebGL);
    const renderer = standIn();
    // A browser whose requestAdapter() never answers: WebGPU init hangs; WebGL2 starts.
    renderer.init = () => parameters.forceWebGL ? Promise.resolve() : new Promise(() => {});
    renderer.dispose = () => {};
    renderer.backend = { isWebGPUBackend: !parameters.forceWebGL };
    return renderer;
  };
  const created = await createRenderer(
    three,
    {} as HTMLCanvasElement,
    "auto",
    qualitySettings("low"),
    10,
  );
  assertEquals(created.backend, "webgl2");
  assertEquals(forced, [false, true]);
});
