import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { quat, vec3 } from "@toyart/core";
import {
  composePlacement,
  type CutoutPlacement,
  POSE_STATE,
  type PoseSource,
  poseUnchanged,
  writePose,
} from "./cutout_pose.ts";

const identity = quat.identity();

function placement(): CutoutPlacement {
  return { position: vec3.create(), rotation: quat.identity(), scale: vec3.create(1, 1, 1) };
}

function source(x: number, feel?: PoseSource["feelPose"]): PoseSource {
  return {
    transform: {
      position: { x, y: 0, z: 0 },
      rotation: quat.identity(),
      scale: { x: 1, y: 2, z: 1 },
    },
    feelPose: feel,
  };
}

Deno.test("composePlacement: interpolates the transform; without feelPose it is the transform", () => {
  const snapshot = new Float64Array(2 * POSE_STATE);
  writePose(snapshot, 0, source(0));
  writePose(snapshot, POSE_STATE, source(4));
  const out = composePlacement(snapshot, 0.25, identity, false, 1, placement());
  assertEquals([out.position.x, out.scale.x, out.scale.y], [1, 1, 2]);
  assert(poseUnchanged(snapshot, source(4)));
  assert(!poseUnchanged(snapshot, source(5)));
});

Deno.test("composePlacement: feelPose adds position and rotation and multiplies scale", () => {
  const feel = {
    position: { x: 0, y: 0.3, z: 0 },
    rotationDeg: { x: -90, y: 0, z: 0 },
    scale: { x: 1, y: 0.5, z: 1 },
    pivot: "base",
  };
  const snapshot = new Float64Array(2 * POSE_STATE);
  writePose(snapshot, 0, source(1, feel));
  writePose(snapshot, POSE_STATE, source(1, feel));
  const out = composePlacement(snapshot, 1, identity, false, 1, placement());
  assertAlmostEquals(out.position.y, 0.3, 1e-12);
  assertAlmostEquals(out.scale.y, 1, 1e-12, "2 x 0.5");
  // -90° about X (the popIn start): the card tips over, its up axis now points along -Z.
  const up = vec3.applyQuat(vec3.create(), { x: 0, y: 1, z: 0 }, out.rotation);
  assertAlmostEquals(up.z, -1, 1e-9);
});

Deno.test("composePlacement: pivot center keeps the card's middle in place while it squashes", () => {
  const feel = {
    position: { x: 0, y: 0, z: 0 },
    rotationDeg: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 0.5, z: 1 },
    pivot: "center",
  };
  const snapshot = new Float64Array(2 * POSE_STATE);
  writePose(snapshot, 0, source(0, feel));
  writePose(snapshot, POSE_STATE, source(0, feel));
  // Card 2 m tall (center height 1) with transform scale y 2: middle at 2 m stays at 2 m.
  const out = composePlacement(snapshot, 1, identity, true, 1, placement());
  assertAlmostEquals(out.position.y + 1 * out.scale.y, 2, 1e-12);
});

Deno.test("composePlacement: the spawn facing is applied after the transform rotation", () => {
  const snapshot = new Float64Array(2 * POSE_STATE);
  writePose(snapshot, 0, source(0));
  writePose(snapshot, POSE_STATE, source(0));
  const facing = quat.fromYaw(quat.identity(), Math.PI / 2);
  const out = composePlacement(snapshot, 1, facing, false, 1, placement());
  assertAlmostEquals(out.rotation.y, facing.y, 1e-12);
  assertAlmostEquals(out.rotation.w, facing.w, 1e-12);
});
