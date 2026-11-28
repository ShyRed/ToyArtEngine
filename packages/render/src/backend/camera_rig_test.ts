/**
 * The camera dispatcher (REN-06; M02 contract §8.4) against a stand-in three.js module: used camera
 * by priority, blend vs snap, rig selection from the perspective Resource, FOV × zoom punch ×
 * shakeScale, trauma shake, TAE2003 / TAE2007, and no Component writes (invariant P9).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertNotEquals } from "@std/assert";
import {
  captureLogs,
  createSimulation,
  type EntityId,
  type Perspective,
  type Simulation,
  type Vec3,
  vec3,
} from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { blendPose } from "../camera/blend.ts";
import { followPose } from "../camera/follow_pose.ts";
import { type CameraPhysics, createRenderPlugin } from "../render_plugin.ts";
import { type CameraFrame, CameraRig } from "./camera_rig.ts";
import { cameraStyleFromVector, createCameraStyleValues } from "../camera/camera_params.ts";
import { standInThree } from "./three_stand_in.ts";

/** A PerspectiveCamera stand-in that records what the dispatcher writes. */
class RecordingCamera {
  name = "";
  fov = 22;
  aspect = 16 / 9;
  near = 1;
  far = 120;
  projectionUpdates = 0;
  readonly position = { x: 0, y: 0, z: 0 };
  readonly lookedAt = { x: 0, y: 0, z: 0 };
  rollRad = 0;
  updateProjectionMatrix() {
    this.projectionUpdates++;
  }
  lookAt(x: number, y: number, z: number) {
    this.lookedAt.x = x;
    this.lookedAt.y = y;
    this.lookedAt.z = z;
    this.rollRad = 0;
  }
  rotateZ(angle: number) {
    this.rollRad += angle;
    return this;
  }
}

interface Harness {
  readonly sim: Simulation;
  readonly rig: CameraRig;
  readonly camera: RecordingCamera;
  readonly shake: { shakeScale: number };
  /** Runs one camera Frame of `dt` seconds. */
  frame(dt?: number): void;
  dispose(): void;
}

function harness(
  options: { perspective?: Perspective; physics?: CameraPhysics } = {},
): Harness {
  const sim = createSimulation({
    perspective: options.perspective ?? "full3d",
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
  const { three, members } = standInThree();
  let created: RecordingCamera | undefined;
  members.PerspectiveCamera = function () {
    created = new RecordingCamera();
    return created;
  };
  const shake = { shakeScale: 1 };
  const rig = new CameraRig(three, sim.world, { slotOf: () => undefined }, {
    cameraPhysics: options.physics,
    shake,
  });
  let frameIndex = 0;
  let elapsed = 0;
  return {
    sim,
    rig,
    camera: created!,
    shake,
    frame(dt = 1 / 60) {
      elapsed += dt;
      const input: CameraFrame = {
        cameraStyle: cameraStyleFromVector(
          sim.world.resource("style").vector,
          createCameraStyleValues(),
        ),
        perspective: sim.world.resource("perspective").current,
        realDelta: dt,
        delta: dt,
        elapsed,
        frame: frameIndex++,
        origin: sim.world.resource("floatingOrigin").position,
      };
      rig.update(input);
    },
    dispose: () => sim.dispose(),
  };
}

/** The orbit pose (no spring, no collision) of a camera following a point. */
function orbitPose(followed: Vec3, yawDeg = 0, distance = 6) {
  const pose = { position: vec3.create(), target: vec3.create() };
  followPose(pose, { x: followed.x, y: followed.y + 0.5, z: followed.z }, yawDeg, 20, distance);
  return pose;
}

function assertVec(actual: Vec3, expected: Vec3, epsilon = 1e-9, message?: string) {
  assertAlmostEquals(actual.x, expected.x, epsilon, message);
  assertAlmostEquals(actual.y, expected.y, epsilon, message);
  assertAlmostEquals(actual.z, expected.z, epsilon, message);
}

Deno.test("camera rig: the highest priority active camera is used; ties at the top log TAE2003 once", () => {
  const logs = captureLogs();
  const h = harness();
  try {
    const world = h.sim.world;
    const a = world.spawn({
      transform: {},
      camera: { rig: "orbit", collision: false, blendSeconds: 0 },
    });
    const b = world.spawn({
      transform: { position: { x: 10, y: 0, z: 0 } },
      camera: { rig: "orbit", collision: false, priority: 1, blendSeconds: 0 },
    });
    h.frame();
    assertVec(h.rig.aim, { x: 10, y: 0.5, z: 0 });
    assertEquals(logs.records.filter((r) => r.code === "TAE2003").length, 0, "priorities differ");
    a.camera.priority = 1;
    h.frame();
    h.frame();
    const ties = logs.records.filter((r) => r.code === "TAE2003");
    assertEquals(ties.length, 1, "logged once while the situation stays");
    assert(ties[0].message.includes(`(${a.id}, ${b.id})`), ties[0].message);
    assertVec(h.rig.aim, { x: 0, y: 0.5, z: 0 }, 1e-9, "the lowest id among the tie");
  } finally {
    h.dispose();
    logs.dispose();
  }
});

Deno.test("camera rig: no active camera logs TAE2004 and renders the default three-quarter pose", () => {
  const logs = captureLogs();
  const h = harness();
  try {
    h.frame();
    assertEquals(logs.records.filter((r) => r.code === "TAE2004").length, 1);
    assertEquals(h.rig.rigName, "threeQuarter");
    const style = h.sim.world.resource("style").preset.camera;
    assertVec(h.rig.aim, { x: 0, y: style.targetHeight, z: 0 });
    assertEquals(h.camera.fov, style.fovDeg);
  } finally {
    h.dispose();
    logs.dispose();
  }
});

Deno.test("camera rig: switching to another camera while the previous one lives blends over blendSeconds", () => {
  const h = harness();
  try {
    const world = h.sim.world;
    world.spawn({ transform: {}, camera: { rig: "orbit", collision: false } });
    const b = world.spawn({
      transform: { position: { x: 10, y: 0, z: 0 } },
      camera: { rig: "orbit", collision: false, active: false, priority: 1, blendSeconds: 0.5 },
    });
    h.frame();
    const from = orbitPose({ x: 0, y: 0, z: 0 });
    const to = orbitPose({ x: 10, y: 0, z: 0 });
    assertVec(h.rig.position, from.position);
    b.camera.active = true;
    h.frame();
    assertVec(h.rig.position, from.position, 1e-9, "the switch Frame shows the last pose");
    for (let index = 0; index < 15; index++) h.frame();
    const half = { position: vec3.create(), target: vec3.create() };
    blendPose(half, from, to, 0.5);
    assertVec(h.rig.position, half.position, 1e-6, "half way after 0.25 s");
    assertVec(h.rig.aim, half.target, 1e-6);
    for (let index = 0; index < 15; index++) h.frame();
    assertVec(h.rig.position, to.position, 1e-9, "arrived after 0.5 s");
  } finally {
    h.dispose();
  }
});

Deno.test("camera rig: snaps when the previous camera was despawned (Level load) or blendSeconds is 0", () => {
  const h = harness();
  try {
    const world = h.sim.world;
    const a = world.spawn({ transform: {}, camera: { rig: "orbit", collision: false } });
    h.frame();
    world.despawn(a);
    world.spawn({
      transform: { position: { x: 10, y: 0, z: 0 } },
      camera: { rig: "orbit", collision: false, blendSeconds: 2 },
    });
    h.frame();
    assertVec(h.rig.position, orbitPose({ x: 10, y: 0, z: 0 }).position);
    world.spawn({
      transform: { position: { x: -5, y: 0, z: 0 } },
      camera: { rig: "orbit", collision: false, priority: 3, blendSeconds: 0 },
    });
    h.frame();
    assertVec(h.rig.position, orbitPose({ x: -5, y: 0, z: 0 }).position);
  } finally {
    h.dispose();
  }
});

Deno.test("camera rig: a rig change of the used camera blends (and FOV eases along)", () => {
  const h = harness();
  try {
    const camera = h.sim.world.spawn({
      transform: {},
      camera: { rig: "orbit", collision: false, blendSeconds: 0.5 },
    });
    h.frame();
    assertEquals(h.camera.fov, 50);
    camera.camera.rig = "free";
    h.frame();
    assertEquals(h.rig.rigName, "free");
    assertEquals(h.camera.fov, 50, "the switch Frame shows the last pose");
    for (let index = 0; index < 15; index++) h.frame();
    assertAlmostEquals(h.camera.fov, 55, 1e-6, "half way between 50 and 60");
    for (let index = 0; index < 15; index++) h.frame();
    assertEquals(h.camera.fov, 60);
  } finally {
    h.dispose();
  }
});

Deno.test("camera rig: rig auto follows the perspective Resource", () => {
  const h = harness();
  try {
    h.sim.world.spawn({ transform: {}, camera: { blendSeconds: 0 } });
    h.frame();
    assertEquals(h.rig.rigName, "threeQuarter");
    h.sim.world.resource("perspective").set("sideScroller");
    h.frame();
    assertEquals(h.rig.rigName, "sideScroller");
    assertEquals(h.camera.fov, 20);
    h.sim.world.resource("perspective").set("topDown");
    h.frame();
    assertEquals(h.rig.rigName, "threeQuarter");
  } finally {
    h.dispose();
  }
});

Deno.test("camera rig: FOV × zoomPunchFovScale(zoomPunch × shakeScale)", () => {
  const h = harness();
  try {
    const camera = h.sim.world.spawn({
      transform: {},
      camera: { rig: "orbit", collision: false, zoomPunch: 1 },
    });
    h.frame();
    assertAlmostEquals(h.camera.fov, 50 * 0.85, 1e-12);
    camera.camera.zoomPunch = 0.5;
    h.frame();
    assertAlmostEquals(h.camera.fov, 50 * (1 - 0.15 * 0.25), 1e-12);
    h.shake.shakeScale = 0;
    h.frame();
    assertEquals(h.camera.fov, 50, "reduced motion turns the punch off");
    const updates = h.camera.projectionUpdates;
    h.frame();
    assertEquals(h.camera.projectionUpdates, updates, "an unchanged projection is not re-applied");
  } finally {
    h.dispose();
  }
});

Deno.test("camera rig: trauma × shakeScale offsets position and look-at point equally and rolls", () => {
  const h = harness();
  try {
    const camera = h.sim.world.spawn({
      transform: {},
      camera: { rig: "orbit", collision: false, trauma: 1 },
    });
    h.frame();
    const pose = orbitPose({ x: 0, y: 0, z: 0 });
    const offset = vec3.sub(vec3.create(), h.camera.position, pose.position);
    assert(vec3.length(offset) > 0 && vec3.length(offset) <= 0.15 * Math.sqrt(3) + 1e-9);
    assertVec(vec3.sub(vec3.create(), h.camera.lookedAt, pose.target), offset, 1e-9);
    assertNotEquals(h.camera.rollRad, 0);
    assert(Math.abs(h.camera.rollRad) <= (3 * Math.PI) / 180 + 1e-12);
    assertVec(h.rig.position, pose.position, 1e-9, "rig.position stays unshaken (lights, culling)");
    h.shake.shakeScale = 0;
    h.frame();
    assertVec(h.camera.position, pose.position, 1e-9);
    assertEquals(h.camera.rollRad, 0);
    h.shake.shakeScale = 1;
    camera.camera.trauma = 0;
    h.frame();
    assertVec(h.camera.position, pose.position, 1e-9);
  } finally {
    h.dispose();
  }
});

Deno.test("camera rig: TAE2007 for inverted bounds and inverted pitch limits, once per camera per change", () => {
  const logs = captureLogs();
  const h = harness({ perspective: "sideScroller" });
  try {
    const count = () => logs.records.filter((r) => r.code === "TAE2007").length;
    const camera = h.sim.world.spawn({
      transform: {},
      camera: { bounds: { min: { x: 10, y: 0, z: 0 }, max: { x: 0, y: 10, z: 0 } } },
    });
    h.frame();
    h.frame();
    assertEquals(count(), 1, "inverted bounds, logged once");
    assertVec(h.rig.aim, { x: 0, y: 1.5, z: 0 }, 1e-9, "the invalid bounds are ignored (no clamp)");
    camera.camera.bounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 100, y: 50, z: 0 } };
    h.frame();
    assertEquals(count(), 1, "valid bounds log nothing");
    camera.camera.rig = "follow";
    camera.camera.pitchDeg = 70;
    camera.camera.rigSettings = {
      distance: 6,
      minPitchDeg: 40,
      maxPitchDeg: 10,
      stiffness: 120,
      damping: 20,
    };
    h.frame();
    h.frame();
    assertEquals(count(), 2, "inverted pitch limits, logged once");
    assertEquals(h.rig.viewPitchDeg, 60, "the default pitch range applies");
    camera.camera.rigSettings.minPitchDeg = 45;
    h.frame();
    assertEquals(count(), 3, "a change to another invalid range logs again");
  } finally {
    h.dispose();
    logs.dispose();
  }
});

Deno.test("camera rig: side-scroller reads grounded/groundY from CameraPhysics and sits on the lane", () => {
  const state = { grounded: true, groundY: 0 };
  const physics: CameraPhysics = {
    castSphere: () => null,
    grounded: (id: EntityId) => (id === playerId ? state.grounded : undefined),
    groundY: (id: EntityId) => (id === playerId ? state.groundY : undefined),
    groundBelow: () => null,
  };
  let playerId = -1 as EntityId;
  const h = harness({ perspective: "sideScroller", physics });
  try {
    const world = h.sim.world;
    const player = world.spawn({ transform: { position: { x: 0, y: 0.5, z: 0.3 } } });
    playerId = player.id;
    world.spawn({ transform: {}, camera: { follow: player.id } });
    h.frame();
    assertVec(h.rig.aim, { x: 0, y: 1.5, z: 0.3 }, 1e-9, "ground 0 + 1.5 m, on the lane");
    const back = 30 * Math.cos((4 * Math.PI) / 180);
    assertAlmostEquals(h.rig.position.z, 0.3 + back, 1e-9);
    state.grounded = false;
    player.transform.position.y = 2.2;
    for (let index = 0; index < 10; index++) h.frame();
    assertEquals(h.rig.sideScroller.framing.focusY, 0, "airborne inside the window: no change");
    state.grounded = true;
    state.groundY = 1.7;
    for (let index = 0; index < 10; index++) h.frame();
    assert(h.rig.sideScroller.framing.focusY > 0, "moves after landing");
  } finally {
    h.dispose();
  }
});

Deno.test("camera rig: no rig writes Component data (invariant P9)", () => {
  const h = harness();
  try {
    const world = h.sim.world;
    const player = world.spawn({ transform: { position: { x: 1, y: 0.5, z: 0 } } });
    const camera = world.spawn({
      transform: { position: { x: 0, y: 3, z: 8 } },
      camera: { follow: player.id, trauma: 0.7, zoomPunch: 0.4, yawDeg: 20, pitchDeg: 5 },
    });
    for (
      const rig of ["auto", "threeQuarter", "sideScroller", "follow", "orbit", "free"] as const
    ) {
      camera.camera.rig = rig;
      const before = JSON.stringify([world.get(player.id), world.get(camera.id)]);
      for (let index = 0; index < 40; index++) h.frame();
      assertEquals(JSON.stringify([world.get(player.id), world.get(camera.id)]), before, rig);
    }
  } finally {
    h.dispose();
  }
});
