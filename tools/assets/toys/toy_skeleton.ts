/**
 * Skeletons of the procedural toys (M04 §11.6): kebab bone names, joint nodes with local
 * translations only (the rest pose is the bind pose), inverse bind matrices that invert each
 * joint's world bind matrix (column-major).
 *
 * @module
 */

import type { Accessor, Buffer, Document, Node, Skin } from "@gltf-transform/core";
import type { Vec3Tuple } from "./toy_geometry.ts";

/** One bone: its name, parent and bind position in model-root space (meters). */
export interface BoneSpec {
  readonly name: string;
  /** Parent bone name, or null for the skeleton root (named "root", standing on the floor). */
  readonly parent: string | null;
  readonly position: Vec3Tuple;
}

/** A skeleton definition: bones in skin order, parents before children. */
export interface SkeletonSpec {
  readonly bones: readonly BoneSpec[];
}

/** A built skeleton: joint nodes in skin order, the skin, and lookups by bone name. */
export interface BuiltSkeleton {
  readonly root: Node;
  readonly joints: readonly Node[];
  readonly skin: Skin;
  /** Joint index of a bone name (throws for unknown names). */
  jointIndex(name: string): number;
  /** Bind-pose local translation of a bone (relative to its parent). */
  localTranslation(name: string): Vec3Tuple;
}

/** The index of every bone by name (throws when a name repeats or a parent is unknown). */
function boneIndex(spec: SkeletonSpec): Map<string, number> {
  const index = new Map<string, number>();
  spec.bones.forEach((bone, i) => {
    if (index.has(bone.name)) throw new Error(`Bone "${bone.name}" is defined twice.`);
    if (bone.parent !== null && !index.has(bone.parent)) {
      throw new Error(`Bone "${bone.name}": parent "${bone.parent}" must come first.`);
    }
    index.set(bone.name, i);
  });
  return index;
}

/** Local translation of a bone: its bind position minus its parent's. */
function localOf(spec: SkeletonSpec, index: Map<string, number>, i: number): Vec3Tuple {
  const bone = spec.bones[i];
  if (bone.parent === null) return bone.position;
  const parent = spec.bones[index.get(bone.parent)!].position;
  return [
    bone.position[0] - parent[0],
    bone.position[1] - parent[1],
    bone.position[2] - parent[2],
  ];
}

/**
 * Creates the joint nodes and the skin of `spec` in `document`. Joints have no rotation or
 * scale, so each world bind matrix is a translation and its inverse is the negated translation.
 */
export function buildSkeleton(
  document: Document,
  buffer: Buffer,
  spec: SkeletonSpec,
): BuiltSkeleton {
  const index = boneIndex(spec);
  const joints = spec.bones.map((bone, i) =>
    document.createNode(bone.name).setTranslation([...localOf(spec, index, i)])
  );
  spec.bones.forEach((bone, i) => {
    if (bone.parent !== null) joints[index.get(bone.parent)!].addChild(joints[i]);
  });
  const inverseBind = new Float32Array(16 * joints.length);
  spec.bones.forEach((bone, i) => {
    const [x, y, z] = bone.position;
    inverseBind.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1], i * 16);
  });
  const accessor: Accessor = document.createAccessor("inverseBindMatrices").setType("MAT4")
    .setArray(inverseBind).setBuffer(buffer);
  const rootIndex = spec.bones.findIndex((bone) => bone.parent === null);
  const skin = document.createSkin("skin").setSkeleton(joints[rootIndex])
    .setInverseBindMatrices(accessor);
  for (const joint of joints) skin.addJoint(joint);
  return {
    root: joints[rootIndex],
    joints,
    skin,
    jointIndex(name) {
      const i = index.get(name);
      if (i === undefined) throw new Error(`Unknown bone "${name}".`);
      return i;
    },
    localTranslation(name) {
      const i = index.get(name);
      if (i === undefined) throw new Error(`Unknown bone "${name}".`);
      return localOf(spec, index, i);
    },
  };
}
