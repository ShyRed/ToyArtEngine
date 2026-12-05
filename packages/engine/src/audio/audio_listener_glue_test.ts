/**
 * Listener pose rules (M14 contract §7.2, §16.3): an active `audioListener` wins; else the Audio
 * Feel's `target` (the camera's follow Entity, else the camera itself) or `cameraPlane` (camera x,
 * target y, z 0); forward from the camera's yaw.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { createSimulation, type Vec3 } from "@toyart/core";
import { createAudioPlugin } from "@toyart/audio";
import { createRenderPlugin, type ViewOverride } from "@toyart/render";
import { createStylePlugin } from "@toyart/style";
import {
  createListenerInputs,
  createListenerPose,
  ListenerGlue,
  resolveListenerPose,
} from "./audio_listener_glue.ts";

function assertVec(actual: Readonly<Vec3>, expected: Vec3): void {
  assertAlmostEquals(actual.x, expected.x, 1e-9);
  assertAlmostEquals(actual.y, expected.y, 1e-9);
  assertAlmostEquals(actual.z, expected.z, 1e-9);
}

Deno.test("an active audioListener wins over the camera target in both modes", () => {
  const inputs = createListenerInputs();
  inputs.hasListener = true;
  Object.assign(inputs.listener, { x: 1, y: 2, z: 3 });
  inputs.hasTarget = true;
  Object.assign(inputs.target, { x: 9, y: 9, z: 9 });
  inputs.cameraX = 50;
  for (const mode of ["target", "cameraPlane"] as const) {
    inputs.mode = mode;
    assertVec(resolveListenerPose(inputs, createListenerPose()).position, { x: 1, y: 2, z: 3 });
  }
});

Deno.test("target mode uses the camera target; cameraPlane uses camera x, target y and z 0", () => {
  const inputs = createListenerInputs();
  inputs.hasTarget = true;
  Object.assign(inputs.target, { x: 4, y: 1, z: -7 });
  inputs.cameraX = 6;
  inputs.mode = "target";
  assertVec(resolveListenerPose(inputs, createListenerPose()).position, { x: 4, y: 1, z: -7 });
  inputs.mode = "cameraPlane";
  assertVec(resolveListenerPose(inputs, createListenerPose()).position, { x: 6, y: 1, z: 0 });
  inputs.cameraX = NaN; // before the first drawn Frame: the target's x
  assertVec(resolveListenerPose(inputs, createListenerPose()).position, { x: 4, y: 1, z: 0 });
  inputs.hasTarget = false; // no camera: the origin
  inputs.mode = "target";
  assertVec(resolveListenerPose(inputs, createListenerPose()).position, { x: 0, y: 0, z: 0 });
});

Deno.test("forward follows the camera yaw on the horizontal plane (0 looks toward -z)", () => {
  const inputs = createListenerInputs();
  const pose = createListenerPose();
  inputs.yawDeg = 0;
  assertVec(resolveListenerPose(inputs, pose).forward, { x: 0, y: 0, z: -1 });
  inputs.yawDeg = 90; // counterclockwise seen from above: looking toward -x
  assertVec(resolveListenerPose(inputs, pose).forward, { x: -1, y: 0, z: 0 });
  inputs.yawDeg = 180;
  assertVec(resolveListenerPose(inputs, pose).forward, { x: 0, y: 0, z: 1 });
});

/** A World with render's and audio's Components (headless) and the style Resource. */
function world() {
  const simulation = createSimulation({
    plugins: [
      createStylePlugin(),
      createAudioPlugin({}, { headless: true }),
      createRenderPlugin({ mode: "headless" }),
    ],
  });
  return simulation;
}

Deno.test("the glue reads audioListener, the follow target and the camera yaw from the World", () => {
  const simulation = world();
  const w = simulation.world;
  const glue = new ListenerGlue();
  const player = w.spawn({ transform: { position: { x: 10, y: 1, z: -2 } } });
  const camera = w.spawn({
    transform: { position: { x: 0, y: 5, z: 8 } },
    camera: { rig: "follow", follow: player.id, yawDeg: 90 },
  });
  let pose = glue.update(w, "target", null);
  assertVec(pose.position, { x: 10, y: 1, z: -2 });
  assertVec(pose.forward, { x: -1, y: 0, z: 0 });

  const view = { currentView: () => ({ position: { x: 3, y: 5, z: 8 } }) as ViewOverride };
  pose = glue.update(w, "cameraPlane", view);
  assertVec(pose.position, { x: 3, y: 1, z: 0 });

  // Without a follow Entity the camera aims at its own transform.
  w.add(camera, "camera", { follow: null });
  pose = glue.update(w, "target", null);
  assertVec(pose.position, { x: 0, y: 5, z: 8 });

  // An active audioListener wins; an inactive one is skipped.
  const ears = w.spawn({ transform: { position: { x: -4, y: 0, z: 4 } }, audioListener: {} });
  pose = glue.update(w, "target", null);
  assertVec(pose.position, { x: -4, y: 0, z: 4 });
  w.add(ears, "audioListener", { active: false });
  pose = glue.update(w, "target", null);
  assertVec(pose.position, { x: 0, y: 5, z: 8 });
  assertEquals(glue.inputs.hasListener, false);
  simulation.dispose();
});
