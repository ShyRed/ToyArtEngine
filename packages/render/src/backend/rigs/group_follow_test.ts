/**
 * The Group Camera in render (M20 contract §8.1, §8.4): targets by name (`playerInput`) and
 * `groupCameraTarget`, the published Tick framing vs the drawn-position fallback, smoothing that
 * pulls out faster than it pushes in, TAE2016 once per camera, and the rigs' distance.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  captureLogs,
  createSimulation,
  defineComponent,
  definePlugin,
  type EntityId,
  field,
  vec3,
  type World,
} from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { cameraStyleFromVector, createCameraStyleValues } from "../../camera/camera_params.ts";
import { GROUP_CAMERA_DEFAULTS } from "../../camera/group_framing_constants.ts";
import { publishGroupFraming } from "../../camera/group_framing_resource.ts";
import type { CameraRigName } from "../../camera/rig_defaults.ts";
import { createRenderPlugin } from "../../render_plugin.ts";
import { GroupFollow } from "./group_follow.ts";
import { createRigPose, type RigFrame } from "./rig_types.ts";
import { ThreeQuarterRig } from "./three_quarter_rig.ts";
import { SideScrollerRig } from "./side_scroller_rig.ts";
import { CameraRig } from "../camera_rig.ts";
import { standInThree } from "../three_stand_in.ts";

/** A stand-in for the engine's `playerInput` (render reads it by name only). */
const PlayerInputStandIn = defineComponent("playerInput", {
  doc: "Test stand-in for the engine's playerInput.",
  fields: { slot: field.integer({ default: 0, min: 0, max: 3 }) },
});

const NOTHING_DRAWN = { slotOf: () => undefined };

function setup(options: { players?: boolean; rig?: "auto" | "follow" } = {}) {
  const plugins = [
    createStylePlugin({ style: "diorama" }),
    createRenderPlugin({ mode: "headless" }),
  ];
  if (options.players !== false) {
    plugins.push(definePlugin({ name: "test", components: [PlayerInputStandIn] }));
  }
  const sim = createSimulation({ plugins });
  const world = sim.world;
  const camera = world.spawn({
    transform: {},
    camera: { rig: options.rig ?? "auto" },
    groupCamera: {},
  });
  const frame: RigFrame = {
    camera,
    followed: vec3.create(),
    followedId: null as EntityId | null,
    own: vec3.create(),
    cameraStyle: cameraStyleFromVector(world.resource("style").vector, createCameraStyleValues()),
    dt: 1 / 60,
    snap: true,
    aspect: 16 / 9,
    physics: undefined,
    bounds: undefined,
    groupDistance: 0,
  };
  return { sim, world, camera, frame, follow: new GroupFollow(world) };
}

/** Spawns a Player Character stand-in (the engine's playerInput is not typed in render). */
function spawnPlayer(world: World, x: number, slot: number) {
  const data = { transform: { position: { x, y: 0, z: 0 } }, playerInput: { slot } };
  return world.spawn(data as Parameters<World["spawn"]>[0]);
}

function moveTo(entity: { transform?: { position: { x: number } } }, x: number) {
  entity.transform!.position.x = x;
}

Deno.test("group follow: two Players close together frame their midpoint at the one-Player distance", () => {
  const { sim, world, frame, follow } = setup();
  spawnPlayer(world, -1, 0);
  spawnPlayer(world, 3, 1);
  world.flush();
  assert(follow.apply(frame, "threeQuarter", NOTHING_DRAWN));
  assertEquals(frame.followed, { x: 1, y: 0, z: 0 });
  assertEquals(frame.followedId, null);
  assertEquals(frame.groupDistance, frame.cameraStyle.distance);
  sim.dispose();
});

Deno.test("group follow: the smoothed distance pulls out faster than it pushes in", () => {
  const { sim, world, frame, follow } = setup();
  const a = spawnPlayer(world, -1, 0);
  const b = spawnPlayer(world, 1, 1);
  world.flush();
  const near = frame.cameraStyle.distance;
  const far = near * GROUP_CAMERA_DEFAULTS.maxDistanceScale; // ±40 m is past the limit

  const fractionAfter = (from: number, to: number, xs: readonly [number, number]): number => {
    frame.snap = true;
    follow.apply(frame, "threeQuarter", NOTHING_DRAWN);
    assertAlmostEquals(frame.groupDistance, from, 1e-9);
    moveTo(a, xs[0]);
    moveTo(b, xs[1]);
    frame.snap = false;
    let previous = frame.groupDistance;
    for (let step = 0; step < 18; step++) { // 0.3 s
      follow.apply(frame, "threeQuarter", NOTHING_DRAWN);
      assert(Math.abs(frame.groupDistance - to) < Math.abs(previous - to) + 1e-12, "approaches");
      previous = frame.groupDistance;
    }
    return (frame.groupDistance - from) / (to - from);
  };

  const pullOut = fractionAfter(near, far, [-40, 40]);
  const pushIn = fractionAfter(far, near, [-1, 1]);
  assertAlmostEquals(pullOut, 1 - Math.exp(-GROUP_CAMERA_DEFAULTS.pullOutLambda * 0.3), 1e-6);
  assertAlmostEquals(pushIn, 1 - Math.exp(-GROUP_CAMERA_DEFAULTS.pushInLambda * 0.3), 1e-6);
  assert(pullOut > pushIn);
  sim.dispose();
});

Deno.test("group follow: the centre is damped toward the group, a snap jumps", () => {
  const { sim, world, frame, follow } = setup();
  const a = spawnPlayer(world, 0, 0);
  spawnPlayer(world, 0, 1);
  world.flush();
  follow.apply(frame, "threeQuarter", NOTHING_DRAWN);
  moveTo(a, 4);
  frame.snap = false;
  follow.apply(frame, "threeQuarter", NOTHING_DRAWN);
  const expected = 2 * (1 - Math.exp(-GROUP_CAMERA_DEFAULTS.centreLambda / 60));
  assertAlmostEquals(frame.followed.x, expected, 1e-9);
  assertEquals(frame.followedId, null);
  frame.snap = true;
  follow.apply(frame, "threeQuarter", NOTHING_DRAWN);
  assertEquals(frame.followed.x, 2);
  sim.dispose();
});

Deno.test("group follow: one target is followed like camera.follow (no damping, no group distance)", () => {
  const { sim, world, frame, follow } = setup();
  const a = spawnPlayer(world, 0, 0);
  world.flush();
  follow.apply(frame, "threeQuarter", NOTHING_DRAWN);
  moveTo(a, 2);
  frame.snap = false;
  assert(follow.apply(frame, "threeQuarter", NOTHING_DRAWN));
  assertEquals([frame.followed.x, frame.followedId, frame.groupDistance], [2, a.id, 0]);
  const b = spawnPlayer(world, 2, 1);
  world.flush();
  moveTo(b, 6);
  follow.apply(frame, "threeQuarter", NOTHING_DRAWN);
  const expected = 2 + 2 * (1 - Math.exp(-GROUP_CAMERA_DEFAULTS.centreLambda / 60));
  assertAlmostEquals(frame.followed.x, expected, 1e-9, "a second Player damps from the first");
  sim.dispose();
});

Deno.test("group follow: one Player on a sideScroller keeps the follow framing across a jump", () => {
  const style = setup();
  const player = spawnPlayer(style.world, 0, 0);
  style.world.flush();
  let grounded = true;
  const physics = {
    castSphere: () => null,
    grounded: (id: EntityId) => (id === player.id ? grounded : undefined),
    groundY: (id: EntityId) => (id === player.id ? 0 : undefined),
    groundBelow: () => null,
  };
  const groupRig = new SideScrollerRig();
  const plainRig = new SideScrollerRig();
  const groupPose = createRigPose();
  const plainPose = createRigPose();
  const plain: RigFrame = { ...style.frame, followed: vec3.create(), physics };
  const group: RigFrame = { ...style.frame, followed: vec3.create(), physics };
  for (let index = 0; index < 90; index++) {
    const y = index >= 10 && index < 50 ? Math.sin(((index - 10) / 40) * Math.PI) * 3 : 0;
    grounded = y === 0;
    player.transform!.position.y = y;
    player.transform!.position.x = index * 0.1;
    plain.snap = group.snap = index === 0;
    vec3.copy(plain.followed, player.transform!.position);
    plain.followedId = player.id;
    vec3.set(group.followed, 0, 0, 0);
    group.followedId = null;
    style.follow.apply(group, "sideScroller", NOTHING_DRAWN);
    plainRig.update(plain, plainPose);
    groupRig.update(group, groupPose);
    assertAlmostEquals(groupPose.target.y, plainPose.target.y, 1e-9, `Frame ${index}`);
    assertAlmostEquals(groupPose.target.x, plainPose.target.x, 1e-9, `Frame ${index}`);
    assertAlmostEquals(groupPose.distance, plainPose.distance, 1e-9, `Frame ${index}`);
  }
  style.sim.dispose();
});

Deno.test("group follow: a published Tick framing is the goal; withdrawn, render frames by itself", () => {
  const { sim, world, frame, follow } = setup();
  spawnPlayer(world, -1, 0);
  spawnPlayer(world, 1, 1);
  world.flush();
  const published = world.resource("groupFraming");
  assertEquals(published.tick, null, "nothing is published by default");
  publishGroupFraming(published, 7, {
    centre: { x: 10, y: 1, z: -2 },
    distance: 40,
    atLimit: true,
  });
  follow.apply(frame, "threeQuarter", NOTHING_DRAWN);
  assertEquals(frame.followed, { x: 10, y: 1, z: -2 });
  assertEquals(frame.groupDistance, 40);
  published.tick = null;
  follow.apply(frame, "threeQuarter", NOTHING_DRAWN);
  assertEquals(frame.followed, { x: 0, y: 0, z: 0 });
  sim.dispose();
});

Deno.test("group follow: drawn positions win over transforms; companions count with their weight", () => {
  const { sim, world, frame, follow } = setup({ players: false });
  const companion = world.spawn({
    transform: { position: { x: 4, y: 0, z: 0 } },
    groupCameraTarget: { weight: 3 },
  });
  world.spawn({ transform: { position: { x: 0, y: 0, z: 0 } }, groupCameraTarget: {} });
  world.flush();
  const drawn = {
    slotOf: (id: EntityId) =>
      id === companion.id ? { worldPosition: { x: 8, y: 0, z: 0 } } : undefined,
  };
  assert(follow.apply(frame, "threeQuarter", drawn));
  assertAlmostEquals(frame.followed.x, 6, 1e-12); // (8 × 3 + 0 × 1) / 4
  sim.dispose();
});

Deno.test("group follow: no target or no groupCamera leaves camera.follow in charge", () => {
  const { sim, world, camera, frame, follow } = setup();
  world.flush();
  vec3.set(frame.followed, 5, 0, 0);
  assertEquals(follow.apply(frame, "threeQuarter", NOTHING_DRAWN), false);
  assertEquals([frame.followed.x, frame.groupDistance], [5, 0]);
  spawnPlayer(world, 0, 0);
  world.remove(camera, "groupCamera");
  world.flush();
  assertEquals(follow.apply(frame, "threeQuarter", NOTHING_DRAWN), false);
  assertEquals(frame.followed.x, 5);
  sim.dispose();
});

Deno.test("group follow: follow, orbit and free rigs log TAE2016 once per camera and are ignored", () => {
  const logs = captureLogs();
  const { sim, world, frame, follow } = setup({ rig: "follow" });
  try {
    spawnPlayer(world, 0, 0);
    world.flush();
    for (const rig of ["follow", "orbit", "free", "follow"] as CameraRigName[]) {
      assertEquals(follow.apply(frame, rig, NOTHING_DRAWN), false);
      assertEquals(frame.groupDistance, 0);
    }
    assertEquals(logs.records.filter((record) => record.code === "TAE2016").length, 1);
  } finally {
    sim.dispose();
    logs.dispose();
  }
});

Deno.test("group follow: the threeQuarter and sideScroller rigs use the group distance", () => {
  const { sim, world, frame, follow } = setup();
  spawnPlayer(world, -40, 0);
  spawnPlayer(world, 40, 1);
  world.flush();
  const pose = createRigPose();

  follow.apply(frame, "threeQuarter", NOTHING_DRAWN);
  const limit = frame.cameraStyle.distance * GROUP_CAMERA_DEFAULTS.maxDistanceScale;
  assertAlmostEquals(frame.groupDistance, limit, 1e-9);
  new ThreeQuarterRig().update(frame, pose);
  assertAlmostEquals(pose.distance, limit, 1e-9);

  follow.apply(frame, "sideScroller", NOTHING_DRAWN);
  const sideLimit = frame.cameraStyle.sideScroller.distance *
    GROUP_CAMERA_DEFAULTS.maxDistanceScale;
  assertAlmostEquals(frame.groupDistance, sideLimit, 1e-9);
  new SideScrollerRig().update(frame, pose);
  assertAlmostEquals(pose.distance, sideLimit, 1e-9);
  sim.dispose();
});

Deno.test("camera dispatcher: the used groupCamera aims the rig at the group; save/restore keeps it", () => {
  const { sim, world } = setup({ players: false });
  world.spawn({ transform: { position: { x: -2, y: 0, z: 0 } }, groupCameraTarget: {} });
  const mover = world.spawn({
    transform: { position: { x: 2, y: 0, z: 0 } },
    groupCameraTarget: {},
  });
  world.flush();
  const rig = new CameraRig(standInThree().three, world, NOTHING_DRAWN, {
    shake: { shakeScale: 0 },
  });
  const style = cameraStyleFromVector(world.resource("style").vector, createCameraStyleValues());
  let frameIndex = 0;
  const step = () =>
    rig.update({
      cameraStyle: style,
      perspective: world.resource("perspective").current,
      realDelta: 1 / 60,
      delta: 1 / 60,
      elapsed: frameIndex / 60,
      frame: frameIndex++,
      origin: world.resource("floatingOrigin").position,
    });
  step();
  assertAlmostEquals(rig.aim.x, 0, 1e-9);
  assertAlmostEquals(rig.aim.y, style.targetHeight, 1e-9);
  assertAlmostEquals(rig.viewDistance, style.distance, 1e-9);

  rig.saveState();
  mover.transform.position.x = 60; // past the limit: the distance starts pulling out
  step();
  assert(rig.groupFollow.distance > style.distance);
  rig.restoreState();
  assertAlmostEquals(rig.groupFollow.distance, style.distance, 1e-9);
  assertEquals(rig.groupFollow.centre, { x: 0, y: 0, z: 0 });
  sim.dispose();
});
