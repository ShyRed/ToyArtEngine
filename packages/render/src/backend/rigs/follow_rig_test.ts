/**
 * Follow and orbit rigs (REN-03) with a fake CameraPhysics: rigSettings distance, pitch limits and
 * spring, camera avoidance (pull in at once, recover at 4 m/s, minimum 0.6 m), and the free rig.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  createSimulation,
  type DeepPartial,
  type EntityId,
  type EntityWith,
  type Vec3,
  vec3,
} from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { followPose } from "../../camera/follow_pose.ts";
import type { Camera } from "../../components.ts";
import { type CameraPhysics, createRenderPlugin } from "../../render_plugin.ts";
import type { ComponentData } from "@toyart/core";
import { FollowRig } from "./follow_rig.ts";
import { FreeRig } from "./free_rig.ts";
import { createCameraStyleValues } from "../../camera/camera_params.ts";
import { createRigPose, type RigFrame } from "./rig_types.ts";

const DT = 1 / 60;

function cameraEntity(data: DeepPartial<ComponentData<typeof Camera>>): EntityWith<"camera"> {
  const sim = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
  return sim.world.spawn({ transform: {}, camera: data });
}

function frameFor(camera: EntityWith<"camera">, physics?: CameraPhysics): RigFrame {
  return {
    camera,
    followed: vec3.create(),
    followedId: 7 as EntityId,
    own: vec3.create(),
    cameraStyle: createCameraStyleValues(), // follow, orbit and free never read it
    dt: DT,
    snap: true,
    aspect: 16 / 9,
    physics,
    bounds: undefined,
    groupDistance: 0,
  };
}

/** A fake seam: castSphere answers `hit` and records its arguments. */
function fakePhysics(): CameraPhysics & {
  hit: number | null;
  calls: {
    origin: Vec3;
    direction: Vec3;
    maxDistance: number;
    radius: number;
    ignore: EntityId | null;
  }[];
} {
  const physics = {
    hit: null as number | null,
    calls: [] as {
      origin: Vec3;
      direction: Vec3;
      maxDistance: number;
      radius: number;
      ignore: EntityId | null;
    }[],
    castSphere(
      origin: Readonly<Vec3>,
      direction: Readonly<Vec3>,
      maxDistance: number,
      radius: number,
      ignore: EntityId | null,
    ) {
      physics.calls.push({
        origin: { ...origin },
        direction: { ...direction },
        maxDistance,
        radius,
        ignore,
      });
      return physics.hit;
    },
    grounded: () => undefined,
    groundY: () => undefined,
    groundBelow: () => null,
  };
  return physics;
}

function distanceOf(pose: { position: Vec3; target: Vec3 }): number {
  return vec3.distance(pose.position, pose.target);
}

Deno.test("follow rig: defaults aim 0.5 m above the target, 6 m back at 20°, FOV 50", () => {
  const rig = new FollowRig(true);
  const frame = frameFor(cameraEntity({ rig: "follow", collision: false }));
  vec3.set(frame.followed, 2, 1, 3);
  const out = createRigPose();
  rig.update(frame, out);
  const expected = { position: vec3.create(), target: vec3.create() };
  followPose(expected, { x: 2, y: 1.5, z: 3 }, 0, 20, 6);
  assertEquals(out.target, expected.target);
  assertEquals(out.position, expected.position);
  assertEquals([out.fovDeg, out.near, out.far, out.distance, out.pitchDeg], [50, 0.1, 400, 6, 20]);
});

Deno.test("follow rig: rigSettings distance × zoom, yawDeg and pitch clamped to the custom limits", () => {
  const camera = cameraEntity({
    rig: "follow",
    collision: false,
    zoom: 1.5,
    yawDeg: 90,
    pitchDeg: 50,
    rigSettings: { distance: 10, minPitchDeg: 0, maxPitchDeg: 45 },
  });
  const rig = new FollowRig(true);
  const out = createRigPose();
  rig.update(frameFor(camera), out);
  assertAlmostEquals(distanceOf(out), 15, 1e-9);
  assertEquals(out.pitchDeg, 45, "20 + 50 clamped to maxPitchDeg 45");
  assertEquals(out.yawDeg, 90);
  assert(out.position.x > out.target.x, "yaw 90° puts the camera on +X");
  camera.camera.pitchDeg = -40;
  rig.update(frameFor(camera), out);
  assertEquals(out.pitchDeg, 0, "clamped to minPitchDeg 0");
});

Deno.test("follow rig: an inverted pitch range uses the default limits (-20°..60°)", () => {
  const camera = cameraEntity({
    rig: "follow",
    collision: false,
    pitchDeg: 80,
    rigSettings: { minPitchDeg: 50, maxPitchDeg: 10 },
  });
  const out = createRigPose();
  new FollowRig(true).update(frameFor(camera), out);
  assertEquals(out.pitchDeg, 60);
});

/** Aim height after `ticks` Frames of a 1 m step up of the target, for a spring setting. */
function aimAfterStep(rigSettings: { stiffness: number; damping: number }, ticks: number): number {
  const rig = new FollowRig(true);
  const frame = frameFor(cameraEntity({ rig: "follow", collision: false, rigSettings }));
  const out = createRigPose();
  rig.update(frame, out);
  frame.snap = false;
  vec3.set(frame.followed, 0, 1, 0);
  for (let tick = 0; tick < ticks; tick++) rig.update(frame, out);
  return out.target.y - 0.5;
}

Deno.test("follow rig: the aim spring uses rigSettings stiffness and damping", () => {
  const soft = aimAfterStep({ stiffness: 120, damping: 20 }, 10);
  const stiff = aimAfterStep({ stiffness: 400, damping: 40 }, 10);
  const heavy = aimAfterStep({ stiffness: 120, damping: 80 }, 10);
  assert(soft > 0 && soft < 1, `the default spring lags (${soft})`);
  assert(stiff > soft, `a stiffer spring is closer (${stiff} > ${soft})`);
  assert(heavy < soft, `more damping is slower (${heavy} < ${soft})`);
  assertAlmostEquals(aimAfterStep({ stiffness: 120, damping: 20 }, 300), 1, 1e-6);
});

Deno.test("orbit rig: no spring, the aim follows the target at once", () => {
  const rig = new FollowRig(false);
  const frame = frameFor(cameraEntity({ rig: "orbit", collision: false }));
  const out = createRigPose();
  rig.update(frame, out);
  frame.snap = false;
  vec3.set(frame.followed, 4, 2, -1);
  rig.update(frame, out);
  assertEquals(out.target, { x: 4, y: 2.5, z: -1 });
});

Deno.test("follow rig: avoidance casts a 0.2 m sphere from the aim toward the camera, ignoring the followed Entity", () => {
  const physics = fakePhysics();
  const rig = new FollowRig(true);
  const out = createRigPose();
  rig.update(frameFor(cameraEntity({ rig: "follow" }), physics), out);
  assertEquals(physics.calls.length, 1);
  const call = physics.calls[0];
  assertEquals([call.maxDistance, call.radius, call.ignore], [6, 0.2, 7]);
  assertEquals(call.origin, { x: 0, y: 0.5, z: 0 });
  assertAlmostEquals(vec3.length(call.direction), 1, 1e-12);
  const toCamera = vec3.sub(vec3.create(), out.position, out.target);
  assertAlmostEquals(vec3.dot(toCamera, call.direction), 6, 1e-9, "points at the camera");
});

Deno.test("follow rig: a hit pulls the camera in at once, recovery is 4 m/s, never below 0.6 m", () => {
  const physics = fakePhysics();
  const rig = new FollowRig(true);
  const frame = frameFor(cameraEntity({ rig: "follow" }), physics);
  const out = createRigPose();
  rig.update(frame, out);
  assertAlmostEquals(distanceOf(out), 6, 1e-9);
  frame.snap = false;
  physics.hit = 2;
  rig.update(frame, out);
  assertAlmostEquals(distanceOf(out), 1.95, 1e-9);
  physics.hit = null;
  rig.update(frame, out);
  assertAlmostEquals(distanceOf(out), 1.95 + 4 * DT, 1e-9);
  physics.hit = 0.1;
  rig.update(frame, out);
  assertAlmostEquals(distanceOf(out), 0.6, 1e-9);
});

Deno.test("follow rig: collision false or no seam means no cast and the full distance", () => {
  const physics = fakePhysics();
  physics.hit = 1;
  const out = createRigPose();
  new FollowRig(true).update(
    frameFor(cameraEntity({ rig: "follow", collision: false }), physics),
    out,
  );
  assertEquals(physics.calls.length, 0);
  assertAlmostEquals(distanceOf(out), 6, 1e-9);
  new FollowRig(false).update(frameFor(cameraEntity({ rig: "orbit" })), out);
  assertAlmostEquals(distanceOf(out), 6, 1e-9);
});

Deno.test("free rig: sits at its own transform and looks along yaw/pitch, pitch clamped to ±89°", () => {
  const camera = cameraEntity({ rig: "free", yawDeg: 0, pitchDeg: 30 });
  const frame = frameFor(camera);
  vec3.set(frame.own, 1, 2, 3);
  const out = createRigPose();
  const rig = new FreeRig();
  rig.update(frame, out);
  assertEquals(out.position, { x: 1, y: 2, z: 3 });
  assert(out.target.z < 3 && out.target.y < 2, "yaw 0 looks toward -Z, positive pitch looks down");
  assertAlmostEquals(
    Math.atan2(2 - out.target.y, 3 - out.target.z) * 180 / Math.PI,
    30,
    1e-9,
  );
  assertEquals([out.fovDeg, out.near, out.far], [60, 0.1, 400]);
  camera.camera.pitchDeg = 120;
  rig.update(frame, out);
  assertEquals(out.pitchDeg, 89);
  camera.camera.rigSettings = {
    distance: 6,
    minPitchDeg: -10,
    maxPitchDeg: 10,
    stiffness: 120,
    damping: 20,
  };
  rig.update(frame, out);
  assertEquals(out.pitchDeg, 10, "free uses the rigSettings pitch limits");
});
