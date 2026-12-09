/**
 * The Toy Figure clip set (M21 contract §15.3, ANI-16, ADR 0128): eleven clips authored once on
 * the Toy Rig as bone rotations plus a hips height ratio, shared by every Toy Figure, and
 * `retargetClip`, which fits a clip to one figure's hips height. Pure.
 *
 * Every clip writes every animated bone (rest where it does not move), so blends never mix in a
 * stale pose. Critters play the same clips: their short limbs swing less because the rig is
 * smaller. The authoring conventions are in `toy_figure_clip_keys.ts`; durations are TUNED.
 *
 * @module
 */

import { animationErrors } from "../animation_errors.ts";
import { authorClip, hump, ramp, wave } from "./toy_figure_clip_keys.ts";
import { TOY_FIGURE_RIG_BONES } from "./toy_figure_rig.ts";

/** Names of the shared Toy Figure clips. */
export type ToyFigureClipName =
  | "idle"
  | "walk"
  | "run"
  | "jump"
  | "fall"
  | "land"
  | "hurt"
  | "victory"
  | "interact"
  | "carry"
  | "talk";

/** One keyframe track: key times (s) and the flat values per key. */
export interface ToyClipTrack {
  readonly times: readonly number[];
  readonly values: readonly number[];
}

/**
 * A clip authored once on the Toy Rig: bone rotations (quaternions xyzw, 4 values per key) by bone
 * name, plus a hips height track as a ratio of the figure's hips height (1 value per key).
 */
export interface ToyClipData {
  readonly durationS: number;
  readonly loop: boolean;
  readonly rotations: Readonly<Record<string, ToyClipTrack>>;
  readonly hipsHeight: ToyClipTrack;
}

/** One track of a retargeted clip, ready for a keyframe track of the figure's skeleton. */
export interface RetargetedTrack {
  readonly bone: string;
  readonly property: "quaternion" | "position";
  readonly times: Float32Array;
  readonly values: Float32Array;
}

/** A clip fitted to one figure. */
export interface RetargetedClip {
  readonly durationS: number;
  readonly loop: boolean;
  readonly tracks: readonly RetargetedTrack[];
}

/** Every shared clip. */
export const TOY_FIGURE_CLIPS: Readonly<Record<ToyFigureClipName, ToyClipData>> = Object.freeze({
  /** Breathing, a slow head sway and arms that settle in and out. */
  idle: authorClip({
    durationS: 2,
    loop: true,
    keys: 9,
    hips: (p) => 1 - 0.008 * (1 - Math.cos(p * Math.PI * 2)),
    bones: {
      chest: (p) => [2 * wave(p), 0, 0],
      head: (p) => [-1.5 * wave(p), 4 * wave(p, 0.25), 2 * wave(p, 0.5)],
      "upperArm-l": (p) => [0, 0, 6 + 3 * wave(p)],
      "upperArm-r": (p) => [0, 0, -6 - 3 * wave(p)],
    },
  }),
  /** A bouncy toy walk: legs ±28°, arms against them, hips bobbing twice per cycle. */
  walk: authorClip({
    durationS: 1,
    loop: true,
    keys: 13,
    hips: (p) => 0.985 + 0.03 * Math.abs(Math.cos(p * Math.PI * 2)),
    bones: {
      hips: (p) => [0, 7 * wave(p), 3 * wave(p, 0.25)],
      spine: (p) => [4, -5 * wave(p), 0],
      chest: (p) => [0, -4 * wave(p), -2 * wave(p, 0.25)],
      head: (p) => [-3, 4 * wave(p), 0],
      "upperArm-l": (p) => [24 * wave(p), 0, 8],
      "upperArm-r": (p) => [-24 * wave(p), 0, -8],
      "upperLeg-l": (p) => [-28 * wave(p), 0, 0],
      "upperLeg-r": (p) => [28 * wave(p), 0, 0],
      "foot-l": (p) => [Math.max(0, 22 * wave(p, 0.2)), 0, 0],
      "foot-r": (p) => [Math.max(0, -22 * wave(p, 0.2)), 0, 0],
    },
  }),
  /** A leaning run: legs ±45°, arms ±42°, bigger bob. */
  run: authorClip({
    durationS: 0.6,
    loop: true,
    keys: 13,
    hips: (p) => 0.95 + 0.08 * Math.abs(Math.cos(p * Math.PI * 2)),
    bones: {
      hips: (p) => [0, 10 * wave(p), 0],
      spine: (p) => [12, -8 * wave(p), 0],
      chest: (p) => [4, -6 * wave(p), 0],
      head: (p) => [-10, 5 * wave(p), 0],
      "upperArm-l": (p) => [42 * wave(p), 0, 14],
      "upperArm-r": (p) => [-42 * wave(p), 0, -14],
      "upperLeg-l": (p) => [-45 * wave(p), 0, 0],
      "upperLeg-r": (p) => [45 * wave(p), 0, 0],
      "foot-l": (p) => [Math.max(0, 35 * wave(p, 0.2)), 0, 0],
      "foot-r": (p) => [Math.max(0, -35 * wave(p, 0.2)), 0, 0],
    },
  }),
  /** Crouch, then stretch upwards with the arms thrown up. */
  jump: authorClip({
    durationS: 0.3,
    loop: false,
    keys: 7,
    hips: (p) => 1 - 0.14 * hump(Math.min(1, p * 2.2)) + 0.06 * ramp(p, 0.45, 1),
    bones: {
      spine: (p) => [10 * hump(Math.min(1, p * 2.2)) - 6 * ramp(p, 0.45, 1), 0, 0],
      head: (p) => [-8 * ramp(p, 0.4, 1), 0, 0],
      "upperArm-l": (p) => [-30 * ramp(p, 0.4, 1), 0, 10 + 110 * ramp(p, 0.4, 1)],
      "upperArm-r": (p) => [-30 * ramp(p, 0.4, 1), 0, -10 - 110 * ramp(p, 0.4, 1)],
      "upperLeg-l": (p) => [-20 * hump(Math.min(1, p * 2.2)) + 12 * ramp(p, 0.5, 1), 0, 4],
      "upperLeg-r": (p) => [-20 * hump(Math.min(1, p * 2.2)) - 6 * ramp(p, 0.5, 1), 0, -4],
      "foot-l": (p) => [25 * ramp(p, 0.5, 1), 0, 0],
      "foot-r": (p) => [25 * ramp(p, 0.5, 1), 0, 0],
    },
  }),
  /** Arms up and flailing, legs paddling. */
  fall: authorClip({
    durationS: 0.5,
    loop: true,
    keys: 9,
    bones: {
      spine: () => [-6, 0, 0],
      head: (p) => [-12, 0, 3 * wave(p)],
      "upperArm-l": (p) => [-10, 0, 120 + 18 * wave(p)],
      "upperArm-r": (p) => [-10, 0, -120 + 18 * wave(p)],
      "hand-l": (p) => [0, 0, 20 * wave(p, 0.2)],
      "hand-r": (p) => [0, 0, 20 * wave(p, 0.2)],
      "upperLeg-l": (p) => [-14 + 12 * wave(p), 0, 8],
      "upperLeg-r": (p) => [-14 - 12 * wave(p), 0, -8],
    },
  }),
  /** A squash on landing that settles back (land squash 50 ms, settle ~200 ms). */
  land: authorClip({
    durationS: 0.25,
    loop: false,
    keys: 7,
    hips: (p) => 1 - 0.18 * hump(ramp(p, 0, 0.2) * (1 - ramp(p, 0.2, 1))),
    bones: {
      spine: (p) => [14 * (1 - ramp(p, 0.15, 1)), 0, 0],
      head: (p) => [10 * (1 - ramp(p, 0.1, 1)), 0, 0],
      "upperArm-l": (p) => [0, 0, 8 + 30 * (1 - ramp(p, 0.1, 1))],
      "upperArm-r": (p) => [0, 0, -8 - 30 * (1 - ramp(p, 0.1, 1))],
      "upperLeg-l": (p) => [-18 * (1 - ramp(p, 0.15, 1)), 0, 5],
      "upperLeg-r": (p) => [-18 * (1 - ramp(p, 0.15, 1)), 0, -5],
      "foot-l": (p) => [18 * (1 - ramp(p, 0.15, 1)), 0, 0],
      "foot-r": (p) => [18 * (1 - ramp(p, 0.15, 1)), 0, 0],
    },
  }),
  /** Knocked back: the body leans back and the arms fly out, then recover. */
  hurt: authorClip({
    durationS: 0.4,
    loop: false,
    keys: 9,
    hips: (p) => 1 - 0.05 * hump(p),
    bones: {
      spine: (p) => [-16 * hump(p, 0.7), 0, 0],
      chest: (p) => [-8 * hump(p, 0.7), 0, 4 * hump(p)],
      head: (p) => [-14 * hump(p, 0.6), 0, 0],
      "upperArm-l": (p) => [-20 * hump(p), 0, 45 * hump(p, 0.6)],
      "upperArm-r": (p) => [-20 * hump(p), 0, -45 * hump(p, 0.6)],
    },
  }),
  /** Two happy hops with both arms waving above the head. */
  victory: authorClip({
    durationS: 1.5,
    loop: false,
    keys: 25,
    hips: (p) => 1 + 0.1 * Math.abs(Math.sin(p * Math.PI * 2)) * (1 - ramp(p, 0.85, 1)),
    bones: {
      spine: (p) => [-6 * hump(p), 0, 0],
      head: (p) => [-10 * hump(p), 0, 8 * wave(p * 2) * hump(p)],
      "upperArm-l": (p) => [-10 * hump(p), 0, 150 * hump(p, 0.4) + 12 * wave(p * 3) * hump(p)],
      "upperArm-r": (p) => [-10 * hump(p), 0, -150 * hump(p, 0.4) + 12 * wave(p * 3) * hump(p)],
      "hand-l": (p) => [0, 0, 25 * wave(p * 3) * hump(p)],
      "hand-r": (p) => [0, 0, 25 * wave(p * 3) * hump(p)],
    },
  }),
  /** Reach forward with the right hand and come back. */
  interact: authorClip({
    durationS: 0.6,
    loop: false,
    keys: 9,
    bones: {
      spine: (p) => [10 * hump(p), 0, 0],
      chest: (p) => [4 * hump(p), -8 * hump(p), 0],
      head: (p) => [8 * hump(p), 0, 0],
      "upperArm-r": (p) => [-75 * hump(p, 0.7), 0, -6],
      "hand-r": (p) => [-20 * hump(p), 0, 0],
    },
  }),
  /** Both arms held forward around a load, with a small bounce. */
  carry: authorClip({
    durationS: 1,
    loop: true,
    keys: 9,
    bones: {
      spine: () => [-3, 0, 0],
      "upperArm-l": (p) => [-78 + 3 * wave(p * 2), 0, -6],
      "upperArm-r": (p) => [-78 + 3 * wave(p * 2), 0, 6],
      "hand-l": () => [0, 0, -15],
      "hand-r": () => [0, 0, 15],
    },
  }),
  /** Nods twice per second and a small gesture of the left hand. */
  talk: authorClip({
    durationS: 1,
    loop: true,
    keys: 9,
    bones: {
      head: (p) => [5 * Math.sin(p * Math.PI * 4), 3 * wave(p), 0],
      chest: (p) => [1.5 * wave(p), 0, 0],
      "upperArm-l": (p) => [-18 * hump(p), 0, 10 * hump(p)],
      "hand-l": (p) => [0, 0, 15 * hump(p)],
    },
  }),
});

/**
 * Pure: turns a clip into keyframe tracks for a figure. Rotations are copied; the hips height
 * ratio becomes a hips position track (x 0, y ratio × `hipsHeight`, z 0). A rotation track on a
 * bone the Toy Rig does not have: TAE5013.
 */
export function retargetClip(clip: ToyClipData, hipsHeight: number): RetargetedClip {
  const tracks: RetargetedTrack[] = [];
  for (const [bone, track] of Object.entries(clip.rotations)) {
    if (!TOY_FIGURE_RIG_BONES.includes(bone)) {
      throw animationErrors.unknownToyRigBone({
        site: "retargetClip",
        bone,
        candidates: TOY_FIGURE_RIG_BONES.filter((name) => name[0] === bone[0]),
      });
    }
    tracks.push({
      bone,
      property: "quaternion",
      times: Float32Array.from(track.times),
      values: Float32Array.from(track.values),
    });
  }
  const hips = clip.hipsHeight;
  const positions = new Float32Array(hips.values.length * 3);
  hips.values.forEach((ratio, key) => {
    positions[key * 3 + 1] = ratio * hipsHeight;
  });
  tracks.push({
    bone: "hips",
    property: "position",
    times: Float32Array.from(hips.times),
    values: positions,
  });
  return { durationS: clip.durationS, loop: clip.loop, tracks };
}
