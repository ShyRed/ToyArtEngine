/**
 * The 0.45 m wind-up mouse of the demo (M04 §11.6): felt body and head, ears `ear-l/r`, a
 * two-bone tail `tail-1/2`, a key on its back, two wheels (bones `foot-l/r`, they spin while it
 * drives), a nose and two eyes; clips `idle` 1.6 s, `walk` 0.8 s, `run` 0.5 s, `hurt` 0.4 s; morph
 * `eyes-closed`. Faces +Z (left is +X).
 *
 * @module
 */

import {
  type BonePose,
  bump,
  type ClipSpec,
  IDENTITY_QUAT,
  loopPhase,
  quatAxisAngle,
  wave,
} from "./toy_clips.ts";
import type { ToyModel, ToyMorph } from "./toy_document.ts";
import { addLathe, createPart, type ProfilePoint, rigid, sphereProfile } from "./toy_geometry.ts";
import type { SkeletonSpec } from "./toy_skeleton.ts";

/** The mouse's bones in skin order (bind positions in model-root space, meters). */
export const WINDUP_MOUSE_SKELETON: SkeletonSpec = {
  bones: [
    { name: "root", parent: null, position: [0, 0, 0] },
    { name: "hips", parent: "root", position: [0, 0.1, -0.02] },
    { name: "head", parent: "hips", position: [0, 0.11, 0.08] },
    { name: "key", parent: "hips", position: [0, 0.17, -0.05] },
    { name: "foot-l", parent: "root", position: [0.065, 0.03, 0.02] },
    { name: "foot-r", parent: "root", position: [-0.065, 0.03, 0.02] },
    { name: "ear-l", parent: "head", position: [0.04, 0.15, 0.1] },
    { name: "ear-r", parent: "head", position: [-0.04, 0.15, 0.1] },
    { name: "tail-1", parent: "hips", position: [0, 0.06, -0.13] },
    { name: "tail-2", parent: "tail-1", position: [0, 0.05, -0.195] },
  ],
};

/** Joint indices (skin order of {@link WINDUP_MOUSE_SKELETON}). */
const J = {
  hips: 1,
  head: 2,
  key: 3,
  footL: 4,
  footR: 5,
  earL: 6,
  earR: 7,
  tail1: 8,
  tail2: 9,
} as const;

/** Height of the eye centers (the eyes-closed morph scales the eyes toward it). */
const EYE_Y = 0.13;

/** A wheel: a short cylinder with rounded rims, turned around the X axis. */
const WHEEL: ProfilePoint[] = [
  [1e-4, -0.008],
  [0.024, -0.008],
  [0.03, -0.004],
  [0.03, 0.004],
  [0.024, 0.008],
  [1e-4, 0.008],
];

/** Builds the four primitives (felt body, nose, key and wheels, eyes). */
function windupMousePrimitives() {
  const felt = createPart();
  addLathe(felt, sphereProfile(0.08, 14), {
    segments: 28,
    center: [0, 0.1, -0.02],
    axis: "z",
    heightScale: 1.5,
    skin: rigid(J.hips),
  });
  addLathe(felt, sphereProfile(0.055, 12), {
    segments: 24,
    center: [0, 0.11, 0.11],
    axis: "z",
    heightScale: 1.3,
    skin: rigid(J.head),
  });
  for (const [side, joint] of [[1, J.earL], [-1, J.earR]] as const) {
    addLathe(felt, sphereProfile(0.035, 8), {
      segments: 16,
      center: [0.04 * side, 0.15, 0.1],
      axis: "z",
      heightScale: 0.3,
      skin: rigid(joint),
    });
  }
  addLathe(felt, [[0.012, -0.035], [0.011, 0.035]], {
    segments: 10,
    center: [0, 0.055, -0.162],
    axis: "z",
    skin: rigid(J.tail1),
  });
  addLathe(felt, [[1e-4, -0.035], [0.009, -0.03], [0.009, 0.033], [1e-4, 0.035]], {
    segments: 10,
    center: [0, 0.05, -0.227],
    axis: "z",
    skin: rigid(J.tail2),
  });
  const nose = createPart();
  addLathe(nose, sphereProfile(0.014, 8), {
    segments: 12,
    center: [0, 0.11, 0.185],
    skin: rigid(J.head),
  });
  const metal = createPart();
  addLathe(metal, [[0.008, -0.02], [0.008, 0.02]], {
    segments: 10,
    center: [0, 0.185, -0.05],
    skin: rigid(J.key),
  });
  for (const side of [1, -1]) {
    addLathe(metal, sphereProfile(0.02, 8), {
      segments: 12,
      center: [0.022 * side, 0.215, -0.05],
      axis: "z",
      heightScale: 0.35,
      skin: rigid(J.key),
    });
  }
  for (const [side, joint] of [[1, J.footL], [-1, J.footR]] as const) {
    addLathe(metal, WHEEL, {
      segments: 20,
      center: [0.065 * side, 0.03, 0.02],
      axis: "x",
      skin: rigid(joint),
    });
  }
  const eyes = createPart();
  for (const side of [1, -1]) {
    addLathe(eyes, sphereProfile(0.012, 6), {
      segments: 12,
      center: [0.028 * side, EYE_Y, 0.165],
      skin: rigid(J.head),
    });
  }
  return [
    { material: { name: "felt_body", family: "felt", color: "warm-gray" }, part: felt },
    { material: { name: "vinyl_nose", family: "vinyl", color: "bubblegum" }, part: nose },
    {
      material: { name: "paintedMetal_key", family: "paintedMetal", color: "collectible" },
      part: metal,
    },
    { material: { name: "vinyl_eyes", family: "vinyl", color: "ink" }, part: eyes },
  ];
}

/** `eyes-closed` scales the eyes' Y to 0.1 (primitive 3). */
const MOUSE_MORPHS: readonly ToyMorph[] = [
  {
    name: "eyes-closed",
    delta: (primitive, _x, y) => primitive === 3 ? [0, (EYE_Y - y) * 0.9, 0] : [0, 0, 0],
  },
];

/** Wheel spin about X: `turns` forward turns over u. */
function wheel(u: number, turns: number): BonePose {
  return { rotation: quatAxisAngle("x", 2 * Math.PI * turns * u) };
}

/** A driving loop: wheel turns, body bob (m), tail swing (rad). */
function drive(u: number, turns: number, bob: number, swing: number) {
  return {
    bones: {
      hips: { offset: [0, bob * Math.abs(wave(u, 2)), 0], rotation: IDENTITY_QUAT },
      head: { rotation: quatAxisAngle("x", 0.04 * wave(u, 2)) },
      key: { rotation: quatAxisAngle("y", -2 * Math.PI * u) },
      "foot-l": wheel(u, turns),
      "foot-r": wheel(u, turns),
      "tail-1": { rotation: quatAxisAngle("y", swing * wave(u)) },
      "tail-2": { rotation: quatAxisAngle("y", swing * wave(u, 1, -0.15)) },
    },
  } as const;
}

/** The mouse clips. */
function windupMouseClips(): ClipSpec[] {
  return [
    {
      name: "idle",
      durationS: 1.6,
      pose: (t) => {
        const u = loopPhase(t, 1.6);
        return {
          bones: {
            hips: { offset: [0, 0.004 * wave(u), 0], rotation: IDENTITY_QUAT },
            head: { rotation: quatAxisAngle("y", 0.08 * wave(u)) },
            key: { rotation: quatAxisAngle("y", -2 * Math.PI * u) },
            "foot-l": { rotation: IDENTITY_QUAT },
            "foot-r": { rotation: IDENTITY_QUAT },
            "tail-1": { rotation: quatAxisAngle("y", 0.2 * wave(u)) },
            "tail-2": { rotation: quatAxisAngle("y", 0.3 * wave(u, 1, -0.15)) },
          },
        };
      },
    },
    { name: "walk", durationS: 0.8, pose: (t) => drive(loopPhase(t, 0.8), 4, 0.006, 0.25) },
    { name: "run", durationS: 0.5, pose: (t) => drive(loopPhase(t, 0.5), 4, 0.01, 0.4) },
    {
      name: "hurt",
      durationS: 0.4,
      pose: (t) => {
        const u = t / 0.4;
        return {
          bones: {
            hips: { offset: [0, 0.03 * bump(u), 0], rotation: quatAxisAngle("x", -0.3 * bump(u)) },
            head: { rotation: quatAxisAngle("y", 0.4 * Math.sin(4 * Math.PI * u) * (1 - u)) },
            key: { rotation: quatAxisAngle("y", -Math.PI * u) },
            "foot-l": { rotation: IDENTITY_QUAT },
            "foot-r": { rotation: IDENTITY_QUAT },
            "tail-1": { rotation: quatAxisAngle("x", -0.4 * bump(u)) },
            "tail-2": { rotation: quatAxisAngle("x", -0.4 * bump(u)) },
          },
          weights: [Math.min(1, 2 * bump(u))],
        };
      },
    },
  ];
}

/** The wind-up mouse model (file stem "char-windup-mouse"). */
export function windupMouseModel(): ToyModel {
  return {
    name: "char-windup-mouse",
    primitives: windupMousePrimitives(),
    skeleton: WINDUP_MOUSE_SKELETON,
    morphs: MOUSE_MORPHS,
    clips: windupMouseClips(),
  };
}
