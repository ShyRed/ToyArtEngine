/**
 * Skinning by rule (M21 contract §15.1, ADR 0128): every piece of a Toy Figure is either rigid on
 * one bone (head, hands, feet, parts) or a chain of bones along an axis (torso, arms, legs) whose
 * weights blend smoothly over {@link SKIN_BLEND_M} around each joint. Pure.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { MeshData } from "../mesh/mesh_data.ts";

/** Width of the smooth weight blend at a joint, m (contract: 0.06 m). */
export const SKIN_BLEND_M = 0.06;
/** Bone influences per vertex. */
export const SKIN_INFLUENCES = 4;

/** How a piece follows the rig. */
export type SkinRule =
  | { readonly kind: "rigid"; readonly bone: number }
  | {
    readonly kind: "chain";
    /** Bones from the start of the chain to its end (at least two). */
    readonly bones: readonly number[];
    /** Where distances along the chain are measured from, and the unit direction of the chain. */
    readonly origin: Vec3;
    readonly axis: Vec3;
    /** Distance of each joint along `axis` (one fewer than `bones`, ascending). */
    readonly joints: readonly number[];
  };

/** One piece of a figure: a mesh in model space and how it is skinned. */
export interface FigurePiece {
  readonly mesh: MeshData;
  readonly skin: SkinRule;
}

/** Skin indices and weights of one piece (4 per vertex, weights summing to 1). */
export interface PieceSkin {
  readonly indices: Uint8Array;
  readonly weights: Float32Array;
}

/** The skin of `mesh` under `rule`. */
export function skinPiece(mesh: MeshData, rule: SkinRule): PieceSkin {
  const vertices = mesh.positions.length / 3;
  const indices = new Uint8Array(vertices * SKIN_INFLUENCES);
  const weights = new Float32Array(vertices * SKIN_INFLUENCES);
  if (rule.kind === "rigid") {
    for (let v = 0; v < vertices; v++) {
      indices[v * SKIN_INFLUENCES] = rule.bone;
      weights[v * SKIN_INFLUENCES] = 1;
    }
    return { indices, weights };
  }
  const chain = new Float64Array(rule.bones.length);
  const p = mesh.positions;
  for (let v = 0; v < vertices; v++) {
    const t = (p[v * 3] - rule.origin.x) * rule.axis.x +
      (p[v * 3 + 1] - rule.origin.y) * rule.axis.y +
      (p[v * 3 + 2] - rule.origin.z) * rule.axis.z;
    chainWeights(t, rule.joints, chain);
    writeInfluences(rule.bones, chain, indices, weights, v * SKIN_INFLUENCES);
  }
  return { indices, weights };
}

/**
 * Weights of each bone of a chain at distance `t`: bone k holds between joint k−1 and joint k, and
 * hands over to the next bone over {@link SKIN_BLEND_M} around each joint. They telescope to 1.
 */
export function chainWeights(t: number, joints: readonly number[], out: Float64Array): void {
  let before = 1; // the share not yet handed over to later bones
  for (let k = 0; k < joints.length; k++) {
    const handed = before * blend(t - joints[k]);
    out[k] = before - handed;
    before = handed;
  }
  out[joints.length] = before;
}

/** smoothstep(−w/2, w/2, x). */
function blend(x: number): number {
  const t = Math.min(1, Math.max(0, x / SKIN_BLEND_M + 0.5));
  return t * t * (3 - 2 * t);
}

/** The four largest weights (by bone order on ties), renormalized, written at `at`. */
function writeInfluences(
  bones: readonly number[],
  chain: Float64Array,
  indices: Uint8Array,
  weights: Float32Array,
  at: number,
): void {
  let written = 0;
  let total = 0;
  for (let k = 0; k < bones.length && written < SKIN_INFLUENCES; k++) {
    if (chain[k] <= 1e-4) continue;
    indices[at + written] = bones[k];
    weights[at + written] = chain[k];
    total += chain[k];
    written++;
  }
  if (written === 0) {
    indices[at] = bones[bones.length - 1];
    weights[at] = 1;
    return;
  }
  for (let i = 0; i < written; i++) weights[at + i] /= total;
}
