/**
 * The Toy Rig (M21 contract §15.1, ADR 0128): the 14 bones every Toy Figure shares, their parents,
 * and the rig layout of one spec: where each joint sits and how big the body pieces are. Pure.
 *
 * Both archetypes use the same bones. A humanoid is a chibi toy (head about a third of its height,
 * principles.md §2.2); a critter is a round body with a big head and stubby limbs. Characters face
 * +Z (asset-authoring.md), so the left limbs (`-l`) sit at +X.
 *
 * @module
 */

import type { ToyFigureSpec } from "./toy_figure_spec.ts";

/** Bone names of the Toy Rig, parent before child. */
export const TOY_RIG_BONES: readonly string[] = Object.freeze([
  "root",
  "hips",
  "spine",
  "chest",
  "neck",
  "head",
  "upperArm-l",
  "hand-l",
  "upperArm-r",
  "hand-r",
  "upperLeg-l",
  "foot-l",
  "upperLeg-r",
  "foot-r",
]);

/** Parent index of each Toy Rig bone (−1 for the root), in {@link TOY_RIG_BONES} order. */
export const TOY_RIG_PARENTS: readonly number[] = Object.freeze([
  -1, // root
  0, // hips
  1, // spine
  2, // chest
  3, // neck
  4, // head
  3, // upperArm-l (chest)
  6, // hand-l
  3, // upperArm-r (chest)
  8, // hand-r
  1, // upperLeg-l (hips)
  10, // foot-l
  1, // upperLeg-r (hips)
  12, // foot-r
]);

/** Index of a Toy Rig bone by name. */
export const RIG = Object.freeze({
  root: 0,
  hips: 1,
  spine: 2,
  chest: 3,
  neck: 4,
  head: 5,
  upperArmL: 6,
  handL: 7,
  upperArmR: 8,
  handR: 9,
  upperLegL: 10,
  footL: 11,
  upperLegR: 12,
  footR: 13,
});

/** Joint positions (model space, m) and piece sizes of one figure. */
export interface ToyRigLayout {
  readonly height: number;
  readonly hipsY: number;
  readonly spineY: number;
  readonly chestY: number;
  readonly neckY: number;
  /** The head bone: the base of the head. */
  readonly headY: number;
  readonly headRadius: number;
  readonly headCenterY: number;
  /** Torso (humanoid) or body blob (critter) from bottom to top, and its widest radius. */
  readonly torsoBottomY: number;
  readonly torsoTopY: number;
  readonly bodyRadius: number;
  readonly shoulderX: number;
  readonly shoulderY: number;
  /** Hand centre (left side; the right side mirrors x). */
  readonly handX: number;
  readonly handY: number;
  readonly armRadius: number;
  readonly handRadius: number;
  readonly hipX: number;
  /** The leg runs from (hipX, hipsY) down to the ankle at (hipX, ankleY). */
  readonly ankleY: number;
  readonly legRadius: number;
  /** Foot half sizes: x across, y up, z along. */
  readonly foot: { readonly x: number; readonly y: number; readonly z: number };
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The rig layout of `spec` (proportions are 0–1 around 0.5; see the module doc). */
export function toyRigLayout(spec: ToyFigureSpec): ToyRigLayout {
  return spec.archetype === "critter" ? critterLayout(spec) : humanoidLayout(spec);
}

function humanoidLayout(spec: ToyFigureSpec): ToyRigLayout {
  const h = spec.height;
  const headRadius = h * lerp(0.15, 0.21, spec.headScale);
  const footY = h * 0.03;
  const ankleY = h * 0.045;
  const legLength = h * lerp(0.13, 0.27, spec.legLength);
  const hipsY = ankleY + legLength;
  const headBottom = h - headRadius * 2 * 0.96;
  const torsoTopY = headBottom + h * 0.03;
  const torsoSpan = torsoTopY - hipsY;
  const chestY = hipsY + torsoSpan * 0.6;
  const bodyRadius = h * lerp(0.12, 0.18, spec.bodyRoundness);
  const armRadius = h * lerp(0.032, 0.062, spec.limbThickness);
  const shoulderY = chestY + (torsoTopY - chestY) * 0.35;
  const shoulderX = bodyRadius * 0.82 + armRadius * 0.6;
  return {
    height: h,
    hipsY,
    spineY: hipsY + torsoSpan * 0.25,
    chestY,
    neckY: torsoTopY - h * 0.01,
    headY: headBottom + h * 0.02,
    headRadius,
    headCenterY: h - headRadius * 0.96,
    torsoBottomY: hipsY - h * 0.06,
    torsoTopY,
    bodyRadius,
    shoulderX,
    shoulderY,
    handX: shoulderX + h * 0.035,
    handY: Math.max(hipsY - h * 0.02, shoulderY - (shoulderY - hipsY) * 1.05),
    armRadius,
    handRadius: armRadius * 1.45,
    hipX: bodyRadius * 0.45,
    ankleY,
    legRadius: armRadius * 1.15,
    foot: { x: armRadius * 1.35, y: footY, z: armRadius * 2.1 },
  };
}

function critterLayout(spec: ToyFigureSpec): ToyRigLayout {
  const h = spec.height;
  const headRadius = h * lerp(0.19, 0.25, spec.headScale);
  const footY = h * 0.045;
  const ankleY = h * 0.06;
  const legLength = h * lerp(0.03, 0.11, spec.legLength);
  const hipsY = ankleY + legLength;
  const headBottom = h - headRadius * 2 * 0.95;
  const torsoBottomY = hipsY - h * 0.08;
  const torsoTopY = headBottom + h * 0.12;
  const torsoSpan = torsoTopY - hipsY;
  const bodyRadius = h * lerp(0.21, 0.3, spec.bodyRoundness);
  const chestY = hipsY + torsoSpan * 0.55;
  const armRadius = h * lerp(0.035, 0.065, spec.limbThickness);
  const shoulderX = bodyRadius * 0.86;
  return {
    height: h,
    hipsY,
    spineY: hipsY + torsoSpan * 0.25,
    chestY,
    neckY: headBottom + h * 0.02,
    headY: headBottom + h * 0.04,
    headRadius,
    headCenterY: h - headRadius * 0.95,
    torsoBottomY,
    torsoTopY,
    bodyRadius,
    shoulderX,
    shoulderY: chestY,
    handX: shoulderX + h * 0.09,
    handY: chestY - h * 0.08,
    armRadius,
    handRadius: armRadius * 1.3,
    hipX: bodyRadius * 0.5,
    ankleY,
    legRadius: armRadius * 1.3,
    foot: { x: armRadius * 1.6, y: footY, z: armRadius * 2 },
  };
}

/** Model-space rest position of every Toy Rig bone (index = {@link TOY_RIG_BONES}). */
export function rigBoneModelPositions(layout: ToyRigLayout): [number, number, number][] {
  const l = layout;
  return [
    [0, 0, 0],
    [0, l.hipsY, 0],
    [0, l.spineY, 0],
    [0, l.chestY, 0],
    [0, l.neckY, 0],
    [0, l.headY, 0],
    [l.shoulderX, l.shoulderY, 0],
    [l.handX, l.handY, 0],
    [-l.shoulderX, l.shoulderY, 0],
    [-l.handX, l.handY, 0],
    [l.hipX, l.hipsY, 0],
    [l.hipX, l.ankleY, 0],
    [-l.hipX, l.hipsY, 0],
    [-l.hipX, l.ankleY, 0],
  ];
}

/** The bones of a figure: positions relative to the parent bone, identity rest rotations. */
export function rigBones(
  layout: ToyRigLayout,
): { name: string; parent: number; position: [number, number, number] }[] {
  const model = rigBoneModelPositions(layout);
  return TOY_RIG_BONES.map((name, index) => {
    const parent = TOY_RIG_PARENTS[index];
    const at = model[index];
    const base = parent < 0 ? [0, 0, 0] : model[parent];
    return {
      name,
      parent,
      position: [round(at[0] - base[0]), round(at[1] - base[1]), round(at[2] - base[2])],
    };
  });
}

/** Rounds to 1e-6 m so float noise never reaches a hash. */
function round(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
