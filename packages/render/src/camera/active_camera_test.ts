import { assertEquals, assertStrictEquals } from "@std/assert";
import { createSimulation, type Simulation } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { createRenderPlugin } from "../render_plugin.ts";
import {
  activeCameraYawDeg,
  resolveCameraRig,
  selectActiveCamera,
  selectUsedCamera,
  usedCameraYawDeg,
} from "./active_camera.ts";

function simulation(perspective: "full3d" | "topDown" | "sideScroller" = "full3d"): Simulation {
  return createSimulation({
    perspective,
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
}

Deno.test("selectUsedCamera: the highest priority wins, then the lowest id; inactive cameras never", () => {
  const world = simulation().world;
  const low = world.spawn({ camera: {} });
  const high = world.spawn({ camera: { priority: 2 } });
  const tie = world.spawn({ camera: { priority: 2 } });
  const inactive = world.spawn({ camera: { priority: 9, active: false } });
  const cameras = world.query({ with: ["camera"] }).entities;
  assertStrictEquals(selectUsedCamera(cameras), high);
  high.camera.active = false;
  assertStrictEquals(selectUsedCamera(cameras), tie);
  tie.camera.priority = -1;
  assertStrictEquals(selectUsedCamera(cameras), low);
  low.camera.active = false;
  tie.camera.active = false;
  assertStrictEquals(selectUsedCamera(cameras), undefined);
  inactive.camera.active = true;
  assertStrictEquals(selectUsedCamera(cameras), inactive);
});

Deno.test("selectUsedCamera: the order of the list does not matter", () => {
  const world = simulation().world;
  const a = world.spawn({ camera: { priority: 1 } });
  const b = world.spawn({ camera: { priority: 1 } });
  assertStrictEquals(selectUsedCamera([b, a]), a);
  assertStrictEquals(selectUsedCamera([a, b]), a);
  assertStrictEquals(selectUsedCamera([]), undefined);
});

Deno.test("resolveCameraRig: auto maps full3d and topDown to threeQuarter, sideScroller to sideScroller", () => {
  const world = simulation().world;
  const camera = world.spawn({ camera: {} }).camera;
  assertEquals(resolveCameraRig(camera, "full3d"), "threeQuarter");
  assertEquals(resolveCameraRig(camera, "topDown"), "threeQuarter");
  assertEquals(resolveCameraRig(camera, "sideScroller"), "sideScroller");
});

Deno.test("resolveCameraRig: an explicit rig wins over the Perspective", () => {
  const world = simulation().world;
  for (const rig of ["threeQuarter", "sideScroller", "follow", "orbit", "free"] as const) {
    const camera = world.spawn({ camera: { rig } }).camera;
    for (const perspective of ["full3d", "topDown", "sideScroller"] as const) {
      assertEquals(resolveCameraRig(camera, perspective), rig);
    }
  }
});

Deno.test("usedCameraYawDeg: 0 without a used camera", () => {
  const world = simulation().world;
  assertEquals(usedCameraYawDeg(world), 0);
  world.spawn({ camera: { yawDeg: 30, active: false } });
  assertEquals(usedCameraYawDeg(world), 0);
});

Deno.test("usedCameraYawDeg: threeQuarter adds style.camera.yawDeg; follow/orbit/free use yawDeg; sideScroller 0", () => {
  const sim = simulation();
  const world = sim.world;
  const styleYaw = world.resource("style").preset.camera.yawDeg; // test only: not a hot path
  const camera = world.spawn({ camera: { yawDeg: 30 } });
  assertEquals(usedCameraYawDeg(world), styleYaw + 30);
  for (const rig of ["follow", "orbit", "free"] as const) {
    camera.camera.rig = rig;
    assertEquals(usedCameraYawDeg(world), 30, rig);
  }
  camera.camera.rig = "sideScroller";
  assertEquals(usedCameraYawDeg(world), 0);
  camera.camera.rig = "auto";
  world.resource("perspective").set("sideScroller");
  assertEquals(usedCameraYawDeg(world), 0, "auto follows the perspective Resource");
  world.resource("perspective").set("topDown");
  assertEquals(usedCameraYawDeg(world), styleYaw + 30);
});

Deno.test("usedCameraYawDeg: reads the used camera (priority), not the first one", () => {
  const world = simulation().world;
  world.spawn({ camera: { rig: "follow", yawDeg: 10 } });
  const zone = world.spawn({ camera: { rig: "follow", yawDeg: 75, priority: 1, active: false } });
  assertEquals(usedCameraYawDeg(world), 10);
  zone.camera.active = true;
  assertEquals(usedCameraYawDeg(world), 75);
});

Deno.test("the deprecated M02 names are the same functions", () => {
  assertStrictEquals(selectActiveCamera, selectUsedCamera);
  assertStrictEquals(activeCameraYawDeg, usedCameraYawDeg);
});

Deno.test("usedCameraYawDeg: reads camera.yawDeg from the Tick-evaluated Style Vector", () => {
  const world = simulation().world;
  world.spawn({ camera: { yawDeg: 30 } });
  world.resource("style").set("diorama", [{ camera: { yawDeg: 20 } }]);
  assertEquals(usedCameraYawDeg(world), 50);
  world.resource("style").set("storybook");
  assertEquals(usedCameraYawDeg(world), 30);
});
