/**
 * The visual pose of a drawn Entity (M03 contract §10.2, §11.2): transform, `mesh.offset` and
 * `feelPose` compose into one pose, interpolated like transforms; a squash about the base pivot
 * keeps the feet on the ground, a center pivot keeps the middle.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { quat, vec3 } from "@toyart/core";
import { CURRENT, PREVIOUS, STATE, writeState } from "./mesh_snapshot.ts";
import type { MeshEntity } from "./render_sync_types.ts";
import { composeSlotPose, createSlotPose } from "./slot_pose.ts";

interface PoseInput {
  readonly position?: { x: number; y: number; z: number };
  readonly yawDeg?: number;
  readonly feel?: {
    position?: { x: number; y: number; z: number };
    rotationDeg?: { x: number; y: number; z: number };
    scale?: { x: number; y: number; z: number };
    pivot?: "base" | "center";
  };
}

function entity(input: PoseInput): MeshEntity {
  const zero = { x: 0, y: 0, z: 0 };
  const one = { x: 1, y: 1, z: 1 };
  const feel = input.feel === undefined ? undefined : {
    position: input.feel.position ?? zero,
    rotationDeg: input.feel.rotationDeg ?? zero,
    scale: input.feel.scale ?? one,
    pivot: input.feel.pivot ?? "base",
  };
  return {
    id: 1,
    transform: {
      position: input.position ?? zero,
      rotation: quat.fromEulerDeg(quat.identity(), 0, input.yawDeg ?? 0, 0),
      scale: one,
    },
    mesh: { offset: { position: zero, rotationDeg: zero, scale: one } },
    ...(feel === undefined ? {} : { feelPose: feel }),
  } as unknown as MeshEntity;
}

function snapshotOf(previous: PoseInput, current: PoseInput = previous): Float64Array {
  const snapshot = new Float64Array(2 * STATE);
  writeState(snapshot, PREVIOUS, entity(previous));
  writeState(snapshot, CURRENT, entity(current));
  return snapshot;
}

function pose(snapshot: Float64Array, t = 1, size = { x: 1, y: 2, z: 1 }) {
  return composeSlotPose(snapshot, t, size.x, size.y, size.z, vec3.create(), createSlotPose());
}

Deno.test("no feelPose: the pose is the transform scaled by size", () => {
  const result = pose(snapshotOf({ position: { x: 1, y: 2, z: 3 } }));
  assertEquals([result.position.x, result.position.y, result.position.z], [1, 2, 3]);
  assertEquals([result.scale.x, result.scale.y, result.scale.z], [1, 2, 1]);
  assertAlmostEquals(result.baseY, 1, 1e-12);
});

Deno.test("a land squash about the base keeps the feet on the ground (volume-preserving XZ)", () => {
  const y = 0.82;
  const xz = 1 / Math.sqrt(y);
  const result = pose(
    snapshotOf({ position: { x: 0, y: 1, z: 0 }, feel: { scale: { x: xz, y, z: xz } } }),
  );
  assertAlmostEquals(result.scale.y, 2 * y, 1e-12);
  assertAlmostEquals(result.scale.x, xz, 1e-12);
  assertAlmostEquals(result.baseY, 0, 1e-12, "the bottom stays where the unsquashed bottom was");
});

Deno.test("a center pivot scales about the middle", () => {
  const result = pose(
    snapshotOf({
      position: { x: 0, y: 1, z: 0 },
      feel: { scale: { x: 1, y: 0.5, z: 1 }, pivot: "center" },
    }),
  );
  assertAlmostEquals(result.position.y, 1, 1e-12);
  assertAlmostEquals(result.baseY, 0.5, 1e-12);
});

Deno.test("feel position is in the Entity's frame; feel rotation composes after the transform", () => {
  const result = pose(
    snapshotOf({ yawDeg: 90, feel: { position: { x: 0, y: 0, z: 1 }, pivot: "center" } }),
  );
  // Yaw 90° turns local +Z toward +X.
  assertAlmostEquals(result.position.x, 1, 1e-9);
  assertAlmostEquals(result.position.z, 0, 1e-9);
  const lean = pose(snapshotOf({ feel: { rotationDeg: { x: 10, y: 0, z: 0 }, pivot: "center" } }));
  const expected = quat.fromEulerDeg(quat.identity(), 10, 0, 0);
  assertAlmostEquals(lean.rotation.x, expected.x, 1e-12);
  assertAlmostEquals(lean.rotation.w, expected.w, 1e-12);
});

Deno.test("a lean about the base pivot keeps the base point fixed", () => {
  const result = pose(
    snapshotOf({ position: { x: 0, y: 1, z: 0 }, feel: { rotationDeg: { x: 20, y: 0, z: 0 } } }),
  );
  // The base point (0, -1, 0) in object space must map to the world point (0, 0, 0).
  const base = vec3.applyQuat(vec3.create(), { x: 0, y: -1, z: 0 }, result.rotation);
  assertAlmostEquals(result.position.x + base.x, 0, 1e-9);
  assertAlmostEquals(result.position.y + base.y, 0, 1e-9);
  assertAlmostEquals(result.position.z + base.z, 0, 1e-9);
});

Deno.test("feelPose interpolates by the Frame alpha like the transform", () => {
  const snapshot = snapshotOf(
    { feel: { scale: { x: 1, y: 1, z: 1 } } },
    { feel: { scale: { x: 1, y: 0.8, z: 1 } } },
  );
  assertAlmostEquals(pose(snapshot, 0.5).scale.y, 2 * 0.9, 1e-12);
});
