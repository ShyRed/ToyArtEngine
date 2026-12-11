/**
 * The M02 render Plugin seams (§8.4): no `perspective` option (render reads the core Resource), the
 * camera rig follows the `perspective` Resource, and the backend hands the injected CameraPhysics
 * and the Renderer's shakeScale to the camera; shakeScale defaults to 0 under prefers-reduced-motion.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createSimulation, type EntityId, type Vec3 } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { type CameraPhysics, createRenderPlugin } from "./render_plugin.ts";
import type { PostAddons } from "./backend/three_types_post.ts";
import {
  createRenderBackend,
  type MutableRenderStats,
  type RenderBackend,
} from "./backend/render_backend.ts";
import { standIn, standInThree } from "./backend/three_stand_in.ts";
import { emptyRenderPassReport } from "./render_passes.ts";

Deno.test("render plugin: RenderPluginOptions has no perspective option (M02 §8.4)", () => {
  // @ts-expect-error: the Perspective comes from the core `perspective` Resource since M02.
  const plugin = createRenderPlugin({ mode: "headless", perspective: "sideScroller" });
  assertEquals(plugin.name, "render");
});

/** A stand-in backend whose camera records its FOV, plus a CameraPhysics that counts casts. */
async function backendWithCamera(options: { shakeScale: number }) {
  const sim = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "browser" })],
  });
  const { three, members } = standInThree();
  let created: Record<PropertyKey, unknown> = {};
  members.PerspectiveCamera = function () {
    created = standIn(); // keeps every write, so the test reads back the FOV render.camera set
    created.aspect = 16 / 9;
    return created;
  };
  const camera = {
    get fov() {
      return created.fov;
    },
  };
  let casts = 0;
  const cameraPhysics: CameraPhysics = {
    castSphere(
      _o: Readonly<Vec3>,
      _d: Readonly<Vec3>,
      _m: number,
      _r: number,
      _i: EntityId | null,
    ) {
      casts++;
      return null;
    },
    grounded: () => undefined,
    groundY: () => undefined,
    groundBelow: () => null,
  };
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
  const backend: RenderBackend = await createRenderBackend({
    three,
    world: sim.world,
    container: { clientWidth: 800, clientHeight: 600 } as HTMLElement,
    canvas: new EventTarget() as HTMLCanvasElement,
    preference: "auto",
    quality: "high",
    stats,
    addons: standIn() as unknown as PostAddons,
    debugPreset: () => sim.world.resource("style").preset,
    cameraPhysics,
    shake: options,
  });
  const frame = () => {
    sim.advance(1 / 60);
    backend.style();
    backend.sync();
    backend.camera();
    backend.lights();
  };
  return { sim, backend, camera, casts: () => casts, frame };
}

Deno.test("render plugin: the camera rig follows the core perspective Resource", async () => {
  const { sim, backend, camera, frame } = await backendWithCamera({ shakeScale: 1 });
  try {
    sim.world.spawn({ transform: {}, camera: { blendSeconds: 0 } });
    frame();
    assertEquals(camera.fov, sim.world.resource("style").preset.camera.fovDeg, "threeQuarter");
    sim.world.resource("perspective").set("sideScroller");
    frame();
    assertEquals(camera.fov, 20, "sideScroller");
  } finally {
    backend.dispose();
    sim.dispose();
  }
});

Deno.test("render plugin: the backend passes CameraPhysics and shakeScale to the camera", async () => {
  const { sim, backend, camera, casts, frame } = await backendWithCamera({ shakeScale: 0 });
  try {
    const player = sim.world.spawn({ transform: {} });
    sim.world.spawn({ transform: {}, camera: { rig: "follow", follow: player.id, zoomPunch: 1 } });
    frame();
    frame();
    assertEquals(casts(), 2, "one avoidance cast per Frame");
    assertEquals(camera.fov, 50, "shakeScale 0 turns the zoom punch off");
  } finally {
    backend.dispose();
    sim.dispose();
  }
});

Deno.test("render plugin: shakeScale is 0 with prefers-reduced-motion, 1 without", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
  const stub = (reduce: boolean) =>
    Object.defineProperty(globalThis, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: reduce && query === "(prefers-reduced-motion: reduce)",
      }),
    });
  try {
    stub(true);
    assertEquals(createRenderPlugin({ mode: "browser" }).renderer!.shakeScale, 0);
    stub(false);
    assertEquals(createRenderPlugin({ mode: "browser" }).renderer!.shakeScale, 1);
  } finally {
    if (original === undefined) delete (globalThis as { matchMedia?: unknown }).matchMedia;
    else Object.defineProperty(globalThis, "matchMedia", original);
  }
});

Deno.test("render plugin: renderer.models reads the backend's model slot counts (zeros before start, M04 §12.7)", () => {
  const plugin = createRenderPlugin({ mode: "browser" });
  const renderer = plugin.renderer!;
  assertEquals(renderer.models, {
    static: 0,
    skinned: 0,
    placeholders: 0,
    loading: 0,
    skinnedSampled: 0,
  });
  const counts = { static: 1, skinned: 2, placeholders: 1, loading: 3 };
  (renderer as unknown as { backendInstance: unknown }).backendInstance = { models: () => counts };
  assertEquals(renderer.models, counts);
});
