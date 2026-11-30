/**
 * Editor camera math (M08 §8.2): the angle convention, look, fly speed, pan, dolly, orbit keeping
 * the distance, framing with the 20 % margin, the preset views and the 2.5D initial views; plus
 * the controller applying a View Override and clearing it on suspend.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { viewDirection } from "@toyart/render";
import type { ViewOverride } from "../host.ts";
import {
  anglesOf,
  dolly,
  FALLBACK_VIEW,
  fly,
  FLY_SPEED_M_S,
  forwardOf,
  frameBounds,
  initialView,
  look,
  orbit,
  pan,
  presetView,
  projectThroughView,
} from "./camera_math.ts";
import { createEditorCamera } from "./editor_camera.ts";

const level: ViewOverride = {
  ...FALLBACK_VIEW,
  position: { x: 0, y: 0, z: 0 },
  pitchDeg: 0,
  yawDeg: 0,
};

Deno.test("yaw 0 looks along -Z, yaw 90 along -X, pitch 90 down; anglesOf inverts", () => {
  const f0 = forwardOf({ yawDeg: 0, pitchDeg: 0 });
  assertAlmostEquals(f0.z, -1);
  assertAlmostEquals(forwardOf({ yawDeg: 90, pitchDeg: 0 }).x, -1);
  assertAlmostEquals(forwardOf({ yawDeg: 0, pitchDeg: 90 }).y, -1);
  const angles = anglesOf(forwardOf({ yawDeg: 30, pitchDeg: -20 }));
  assertAlmostEquals(angles.yawDeg, 30, 1e-9);
  assertAlmostEquals(angles.pitchDeg, -20, 1e-9);
});

Deno.test("look turns and clamps pitch; fly moves at 8 m/s, ×3 with Shift", () => {
  const turned = look(level, -50, -1000);
  assertAlmostEquals(turned.yawDeg, 10);
  assertAlmostEquals(turned.pitchDeg, -89.9);
  assertAlmostEquals(
    fly(level, { right: 0, up: 0, forward: 1 }, 1, false).position.z,
    -FLY_SPEED_M_S,
  );
  assertAlmostEquals(fly(level, { right: 1, up: 0, forward: 0 }, 0.5, true).position.x, 12);
});

Deno.test("pan follows the pointer; dolly moves toward the ray or zooms orthographic", () => {
  const ortho: ViewOverride = { ...level, projection: "orthographic", orthoHeight: 10 };
  // 10 m over 100 px: dragging 10 px right moves the camera 1 m left.
  assertAlmostEquals(pan(ortho, 10, 0, 100, 10).position.x, -1);
  assertAlmostEquals(pan(ortho, 0, 10, 100, 10).position.y, 1);
  assertAlmostEquals(dolly(level, 1, { x: 0, y: 0, z: -1 }, 10).position.z, -1.5);
  assertEquals(dolly(ortho, 1, { x: 0, y: 0, z: -1 }, 10).orthoHeight < 10, true);
});

Deno.test("orbit keeps the distance to the pivot and looks at it", () => {
  const view = { ...level, position: { x: 0, y: 0, z: 10 } };
  const pivot = { x: 0, y: 0, z: 0 };
  const turned = orbit(view, pivot, 100, 0);
  const p = turned.position;
  assertAlmostEquals(Math.hypot(p.x, p.y, p.z), 10, 1e-9);
  const f = forwardOf(turned);
  assertAlmostEquals(p.x + f.x * 10, 0, 1e-9);
  assertAlmostEquals(p.z + f.z * 10, 0, 1e-9);
});

Deno.test("frameBounds fits the box with a margin; presets look down the axes", () => {
  const ortho: ViewOverride = { ...level, projection: "orthographic" };
  const framed = frameBounds(ortho, { x: -1, y: -1, z: -1 }, { x: 1, y: 1, z: 1 });
  assertAlmostEquals(framed.orthoHeight, Math.sqrt(3) * 2 * 1.2);
  const top = presetView(level, "top", { x: 1, y: 0, z: 2 }, 12);
  assertEquals([top.projection, top.pitchDeg, top.orthoHeight], ["orthographic", 90, 12]);
  assertEquals([top.position.x, top.position.z], [1, 2]);
  const front = presetView(level, "front", { x: 0, y: 0, z: 0 }, 5);
  assertAlmostEquals(forwardOf(front).x, -1);
  const side = presetView(level, "side", { x: 0, y: 0, z: 0 }, 5);
  assertAlmostEquals(forwardOf(side).z, -1);
});

Deno.test("2.5D initial views: side-scroller is Side orthographic at the game camera's height", () => {
  const game: ViewOverride = { ...level, position: { x: 3, y: 2, z: 10 }, fovDeg: 60 };
  const side = initialView(game, "sideScroller");
  assertEquals(side.projection, "orthographic");
  assertAlmostEquals(side.orthoHeight, 2 * 10 * Math.tan(Math.PI / 6));
  assertEquals([side.position.x, side.position.y], [3, 2]);
  assertEquals(initialView(game, "topDown"), game);
  assertEquals(
    initialView({ ...game, projection: "orthographic" }, "full3d").projection,
    "perspective",
  );
});

Deno.test("the controller applies the override and clears it while suspended", () => {
  const applied: (ViewOverride | null)[] = [];
  const camera = createEditorCamera({
    renderer: {
      setViewOverride: (view) => applied.push(view),
      currentView: () => ({ ...level, position: { x: 1, y: 2, z: 3 } }),
    },
    viewportHeight: () => 100,
    pivot: () => null,
  });
  camera.activate("full3d");
  assertEquals(applied.at(-1)?.position, { x: 1, y: 2, z: 3 });
  assertEquals(camera.pointerDown({ x: 0, y: 0, button: 2, altKey: false }), true);
  assertEquals(camera.key("KeyW", true, false), true);
  camera.update(0.5);
  assertAlmostEquals(applied.at(-1)!.position.z, 3 - 4);
  camera.pointerUp();
  camera.suspend();
  assertEquals(applied.at(-1), null);
  assertEquals(camera.pointerDown({ x: 0, y: 0, button: 2, altKey: false }), false);
});

Deno.test("forwardOf matches render's View Override direction (§8.1 angle convention)", () => {
  for (const [yawDeg, pitchDeg] of [[0, 0], [90, 0], [35, 28], [-120, 90], [200, -45]]) {
    const expected = viewDirection({ x: 0, y: 0, z: 0 }, yawDeg, pitchDeg);
    const actual = forwardOf({ yawDeg, pitchDeg });
    assertAlmostEquals(actual.x, expected.x, 1e-12);
    assertAlmostEquals(actual.y, expected.y, 1e-12);
    assertAlmostEquals(actual.z, expected.z, 1e-12);
  }
});

Deno.test("projectThroughView: the view centre is the viewport centre; right and up move as expected", () => {
  const view: ViewOverride = { ...level, position: { x: 0, y: 0, z: 10 }, fovDeg: 90 };
  const centre = projectThroughView(view, { x: 0, y: 0, z: 0 }, 200, 100)!;
  assertAlmostEquals(centre.x, 100, 1e-9);
  assertAlmostEquals(centre.y, 50, 1e-9);
  // fov 90 at depth 10: half height 10 m, half width 20 m (aspect 2).
  const corner = projectThroughView(view, { x: 20, y: 10, z: 0 }, 200, 100)!;
  assertAlmostEquals(corner.x, 200, 1e-9);
  assertAlmostEquals(corner.y, 0, 1e-9);
  assertEquals(projectThroughView(view, { x: 0, y: 0, z: 20 }, 200, 100), null, "behind");
  const top = presetView(view, "top", { x: 0, y: 0, z: 0 }, 10);
  const east = projectThroughView(top, { x: 5, y: 0, z: 0 }, 100, 100)!;
  assertAlmostEquals(east.x, 100, 1e-9);
  assertAlmostEquals(east.y, 50, 1e-9);
});
