/**
 * The editor seams wired into the browser backend (M08 §6, §8.1, §15.3), against the stand-in
 * three.js module: the View Override draws (perspective and orthographic) and is reported by
 * `currentView()`, the editor layer is drawn only while it is set, editor-hidden Entities are not
 * drawn, and the facade keeps settings made before start.
 */

import { assert, assertEquals } from "@std/assert";
import { OrthographicCamera, PerspectiveCamera } from "three";
import { createSimulation, type Simulation } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { createRenderPlugin } from "../render_plugin.ts";
import type { ViewOverride } from "../renderer.ts";
import { RendererFacade } from "../renderer_facade.ts";
import {
  createRenderBackend,
  type MutableRenderStats,
  type RenderBackend,
} from "./render_backend.ts";
import { standIn, standInThree } from "./three_stand_in.ts";
import type { PostAddons } from "./three_types_post.ts";
import { emptyRenderPassReport } from "../render_passes.ts";

/** A Simulation with an active camera (no TAE2004 per Frame). */
function simulation(): Simulation {
  const sim = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "browser" })],
  });
  sim.world.spawn({ transform: {}, camera: {} });
  return sim;
}

function backendFor(sim: Simulation): Promise<RenderBackend> {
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
  return createRenderBackend({
    three: standInThree().three,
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

function frame(sim: Simulation, backend: RenderBackend): void {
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

const ORTHO: ViewOverride = {
  position: { x: 0, y: 5, z: 20 },
  yawDeg: 0,
  pitchDeg: 0,
  projection: "orthographic",
  fovDeg: 40,
  orthoHeight: 12,
  near: 0.1,
  far: 500,
};

Deno.test("the View Override is drawn and reported; the editor layer shows only while it is set", async () => {
  const sim = simulation();
  const backend = await backendFor(sim);
  const editorOnly = sim.world.spawn({ transform: {}, mesh: { layer: "editor" } });
  assertEquals(backend.editor.lastView, null, "nothing drawn yet");
  frame(sim, backend);
  const object = backend.objectOf(editorOnly.id) as { visible: boolean };
  assertEquals(object.visible, false);
  assertEquals(backend.editor.lastView?.projection, "perspective", "the game camera's view");

  backend.editor.setOverride(ORTHO);
  frame(sim, backend);
  assertEquals(object.visible, true);
  assertEquals(backend.editor.lastView, ORTHO);

  backend.editor.setOverride({ ...ORTHO, projection: "perspective" });
  frame(sim, backend);
  assertEquals(backend.editor.lastView?.projection, "perspective");

  backend.editor.setOverride(null);
  frame(sim, backend);
  assertEquals(object.visible, false);
  backend.dispose();
  sim.dispose();
});

Deno.test("editor-hidden Entities are not drawn and not pickable; locked ones are drawn", async () => {
  const sim = simulation();
  const backend = await backendFor(sim);
  const hidden = sim.world.spawn({ transform: {}, mesh: {} });
  const locked = sim.world.spawn({ transform: {}, mesh: {} });
  backend.editor.visibility.setHidden([hidden.id]);
  backend.editor.visibility.setLocked([locked.id]);
  frame(sim, backend);
  assertEquals((backend.objectOf(hidden.id) as { visible: boolean }).visible, false);
  assertEquals((backend.objectOf(locked.id) as { visible: boolean }).visible, true);
  assertEquals(backend.editor.visibility.pickable(locked.id), false);
  backend.editor.visibility.setHidden([]);
  frame(sim, backend);
  assertEquals((backend.objectOf(hidden.id) as { visible: boolean }).visible, true);
  backend.dispose();
  sim.dispose();
});

Deno.test("the facade keeps editor settings made before start and answers 'nothing' meanwhile", async () => {
  const facade = new RendererFacade("high", 1);
  const sim = simulation();
  const entity = sim.world.spawn({ transform: {}, mesh: {} });
  facade.setViewOverride(ORTHO);
  facade.setEditorHidden([entity]);
  facade.setSelectionOutline([entity]);
  assertEquals(facade.pick(10, 10), null);
  assertEquals(facade.pickRect({ x: 0, y: 0, width: 10, height: 10 }), []);
  assertEquals(facade.currentView(), null);
  const ray = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
  assertEquals(facade.screenRay(1, 1, ray), false);
  let rejected = false;
  await facade.thumbnail({ mesh: "mesh.toy" }).catch(() => rejected = true);
  assert(rejected, "TAE2002 before start");

  const backend = await backendFor(sim);
  facade.applyEditorPreference(backend);
  assertEquals(backend.editor.override?.projection, "orthographic");
  assertEquals([...backend.editor.visibility.hidden], [entity.id]);
  assertEquals(backend.editor.outline.selected, [entity.id]);
  backend.dispose();
  sim.dispose();
});

Deno.test("setViewOverride projects through the new view before the next Frame (gizmos follow at once)", async () => {
  const sim = simulation();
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
  const { three, members } = standInThree();
  // Real cameras, so the projection has real matrices.
  members.PerspectiveCamera = PerspectiveCamera;
  members.OrthographicCamera = OrthographicCamera;
  // A renderer stand-in with a real CSS size (the projection needs one).
  members.WebGPURenderer = function standInRenderer() {
    const renderer = standIn();
    renderer.getSize = (target: { x: number; y: number }) => {
      target.x = 800;
      target.y = 600;
      return target;
    };
    return renderer;
  };
  const backend = await createRenderBackend({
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
  frame(sim, backend);
  const out = { x: 0, y: 0, depth: 0 };
  // Yaw 0 looks toward -Z: a point 10 m in front of the view lands in the canvas centre.
  for (const projection of ["orthographic", "perspective"] as const) {
    const view: ViewOverride = { ...ORTHO, projection, position: { x: 3, y: 2, z: 30 } };
    backend.setViewOverride(view);
    assert(backend.projectPoint({ x: 3, y: 2, z: 20 }, out), projection);
    assertEquals([Math.round(out.x), Math.round(out.y)], [400, 300], projection);
  }
  backend.dispose();
  sim.dispose();
});
