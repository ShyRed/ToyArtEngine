/**
 * The 1.0 m wind-up toy (M04 §11.6, Diorama Player scale): lathe-profile capsule body with real
 * bevels, head sphere, two feet, a key on its back (shaft + bow), two eyes; ≈ 6 100 triangles;
 * bones `root` (floor), `hips`, `head`, `key`, `foot-l`, `foot-r`; rigid weights except a 0.08 m
 * hips–head blend; morph targets `squash` and `eyes-closed`. The toy faces +Z, so its left is +X.
 *
 * @module
 */

import type { ClipSpec } from "./toy_clips.ts";
import { windupPlayerExtraClips, windupToyClips } from "./windup_toy_clips.ts";
import {
  addLathe,
  capsuleProfile,
  createPart,
  type ProfilePoint,
  rigid,
  type SkinRule,
  sphereProfile,
} from "./toy_geometry.ts";
import type { SkeletonSpec } from "./toy_skeleton.ts";
import type { ToyModel, ToyMorph } from "./toy_document.ts";

/** The toy's bones in skin order (bind positions in model-root space, meters). */
export const WINDUP_TOY_SKELETON: SkeletonSpec = {
  bones: [
    { name: "root", parent: null, position: [0, 0, 0] },
    { name: "hips", parent: "root", position: [0, 0.4, 0] },
    { name: "head", parent: "hips", position: [0, 0.7, 0] },
    { name: "key", parent: "hips", position: [0, 0.42, -0.27] },
    { name: "foot-l", parent: "root", position: [0.13, 0.06, 0.04] },
    { name: "foot-r", parent: "root", position: [-0.13, 0.06, 0.04] },
  ],
};

/** Joint indices (skin order of {@link WINDUP_TOY_SKELETON}). */
const J = { root: 0, hips: 1, head: 2, key: 3, footL: 4, footR: 5 } as const;

/** Height of the eye centers (the eyes-closed morph scales the eyes toward it). */
const EYE_Y = 0.83;

/** Body skinning: hips below 0.66 m, head above 0.74 m, a linear 0.08 m blend between. */
const bodySkin: SkinRule = (_x, y) => {
  const t = Math.min(1, Math.max(0, (y - 0.66) / 0.08));
  if (t <= 0) return { joints: [J.hips, 0, 0, 0], weights: [1, 0, 0, 0] };
  if (t >= 1) return { joints: [J.head, 0, 0, 0], weights: [1, 0, 0, 0] };
  return { joints: [J.hips, J.head, 0, 0], weights: [1 - t, t, 0, 0] };
};

/** The key's shaft: an open cylinder whose inner end hides inside the body. */
const KEY_SHAFT: ProfilePoint[] = [[0.025, -0.05], [0.025, 0.05]];

/** Builds the three primitives (body, key, eyes). */
function windupToyPrimitives() {
  const body = createPart();
  addLathe(body, capsuleProfile(0.28, 0.12, 12), {
    segments: 40,
    center: [0, 0.4, 0],
    skin: bodySkin,
  });
  addLathe(body, sphereProfile(0.21, 22), {
    segments: 40,
    center: [0, 0.79, 0],
    skin: rigid(J.head),
  });
  for (const [side, joint] of [[1, J.footL], [-1, J.footR]] as const) {
    addLathe(body, sphereProfile(0.1, 12), {
      segments: 24,
      center: [0.13 * side, 0.06, 0.04],
      heightScale: 0.6,
      skin: rigid(joint),
    });
  }
  const key = createPart();
  addLathe(key, KEY_SHAFT, {
    segments: 12,
    center: [0, 0.42, -0.3],
    axis: "z",
    skin: rigid(J.key),
  });
  for (const side of [1, -1]) {
    addLathe(key, sphereProfile(0.06, 10), {
      segments: 16,
      center: [0, 0.42 + 0.055 * side, -0.375],
      axis: "x",
      heightScale: 0.35,
      skin: rigid(J.key),
    });
  }
  const eyes = createPart();
  for (const side of [1, -1]) {
    addLathe(eyes, sphereProfile(0.035, 8), {
      segments: 16,
      center: [0.075 * side, EYE_Y, 0.185],
      axis: "z",
      heightScale: 0.5,
      skin: rigid(J.head),
    });
  }
  return [
    { material: { name: "vinyl_body", family: "vinyl", color: "hero-primary" }, part: body },
    {
      material: { name: "paintedMetal_key", family: "paintedMetal", color: "collectible" },
      part: key,
    },
    { material: { name: "vinyl_eyes", family: "vinyl", color: "ink" }, part: eyes },
  ];
}

/** Morph targets: `squash` flattens the whole toy toward the floor; `eyes-closed` scales the eyes' Y to 0.1. */
export const WINDUP_TOY_MORPHS: readonly ToyMorph[] = [
  { name: "squash", delta: (_p, x, y, z) => [0.12 * x, -0.2 * y, 0.12 * z] },
  {
    name: "eyes-closed",
    delta: (primitive, _x, y) => primitive === 2 ? [0, (EYE_Y - y) * 0.9, 0] : [0, 0, 0],
  },
];

/**
 * The wind-up toy model. `name` is the file stem; `player` adds the demo Player's extra clips
 * (`jump-start`, `hurt`, `victory`, `fidget-1`).
 */
export function windupToyModel(name: string, player: boolean): ToyModel {
  const clips: ClipSpec[] = [...windupToyClips(), ...(player ? windupPlayerExtraClips() : [])];
  return {
    name,
    primitives: windupToyPrimitives(),
    skeleton: WINDUP_TOY_SKELETON,
    morphs: WINDUP_TOY_MORPHS,
    clips,
  };
}
