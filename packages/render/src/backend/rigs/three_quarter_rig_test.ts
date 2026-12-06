/**
 * The three-quarter rig keeps the M01 behaviour: threeQuarterPose from style.camera, dead zone,
 * spring; M02 adds `camera.pitchDeg` on top of the style pitch.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { createSimulation, type DeepPartial, type EntityId, type Vec3, vec3 } from "@toyart/core";
import type { ComponentData } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { threeQuarterPose } from "../../camera/three_quarter_pose.ts";
import type { Camera } from "../../components.ts";
import { createRenderPlugin } from "../../render_plugin.ts";
import { cameraStyleFromVector, createCameraStyleValues } from "../../camera/camera_params.ts";
import { createRigPose, type RigFrame } from "./rig_types.ts";
import { ThreeQuarterRig } from "./three_quarter_rig.ts";

function setup(cameraData: DeepPartial<ComponentData<typeof Camera>> = {}) {
  const sim = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
  const style = sim.world.resource("style").preset;
  const camera = sim.world.spawn({ transform: {}, camera: cameraData });
  const frame: RigFrame = {
    camera,
    followed: vec3.create(),
    followedId: null as EntityId | null,
    own: vec3.create(),
    cameraStyle: cameraStyleFromVector(
      sim.world.resource("style").vector,
      createCameraStyleValues(),
    ),
    dt: 1 / 60,
    snap: true,
    aspect: 16 / 9,
    physics: undefined,
    bounds: undefined,
    groupDistance: 0,
  };
  return { style, camera, frame };
}

function assertVec(actual: Vec3, expected: Vec3, epsilon = 1e-9) {
  assertAlmostEquals(actual.x, expected.x, epsilon);
  assertAlmostEquals(actual.y, expected.y, epsilon);
  assertAlmostEquals(actual.z, expected.z, epsilon);
}

Deno.test("three-quarter rig: a snap gives threeQuarterPose with zoom and yaw, FOV and clip planes from style", () => {
  const { style, frame } = setup({ zoom: 1.5, yawDeg: 30 });
  vec3.set(frame.followed, 2, 0, -3);
  const out = createRigPose();
  new ThreeQuarterRig().update(frame, out);
  const expected = { position: vec3.create(), target: vec3.create() };
  threeQuarterPose(expected, { x: 2, y: style.camera.targetHeight, z: -3 }, style.camera, 1.5, 30);
  assertVec(out.position, expected.position);
  assertVec(out.target, expected.target);
  assertEquals([out.fovDeg, out.near, out.far], [
    style.camera.fovDeg,
    style.camera.near,
    style.camera.far,
  ]);
  assertEquals(out.yawDeg, style.camera.yawDeg + 30);
});

Deno.test("three-quarter rig: the dead zone keeps the aim still for small moves; larger moves spring after it", () => {
  const { style, frame } = setup();
  const rig = new ThreeQuarterRig();
  const out = createRigPose();
  rig.update(frame, out);
  frame.snap = false;
  vec3.set(frame.followed, style.camera.deadZone.width / 2 - 0.05, 0, 0);
  for (let index = 0; index < 240; index++) rig.update(frame, out);
  assertAlmostEquals(out.target.x, 0, 1e-4, "the focus stays; only the brief look-ahead decays");
  vec3.set(frame.followed, 5, 0, 0);
  for (let index = 0; index < 600; index++) rig.update(frame, out);
  assertAlmostEquals(out.target.x, 5 - style.camera.deadZone.width / 2, 1e-3);
});

Deno.test("three-quarter rig: camera.pitchDeg is added to style pitch", () => {
  const { style, frame } = setup({ pitchDeg: -12 });
  const out = createRigPose();
  new ThreeQuarterRig().update(frame, out);
  assertEquals(out.pitchDeg, style.camera.pitchDeg - 12);
  const dy = out.position.y - out.target.y;
  const flat = Math.hypot(out.position.x - out.target.x, out.position.z - out.target.z);
  assertAlmostEquals(Math.atan2(dy, flat) * 180 / Math.PI, style.camera.pitchDeg - 12, 1e-9);
});
