/**
 * The Toy Figure clip set (M21 contract §15.3, ANI-16): one set of clips authored on the Toy Rig
 * and shared by every Toy Figure, and `retargetClip`, which fits a clip to one figure's hips
 * height. Pure.
 *
 * - Implementation note (Seed): the clips carry their final names, durations and loop flags with
 *   a rest pose only (no rotation keys, hips at ratio 1); the authored keys land with stream F.
 *
 * @module
 */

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

function restClip(durationS: number, loop: boolean): ToyClipData {
  return Object.freeze({
    durationS,
    loop,
    rotations: Object.freeze({}),
    hipsHeight: Object.freeze({ times: Object.freeze([0]), values: Object.freeze([1]) }),
  });
}

/** Every shared clip (see the module note for the Seed state). */
export const TOY_FIGURE_CLIPS: Readonly<Record<ToyFigureClipName, ToyClipData>> = Object.freeze({
  idle: restClip(2, true),
  walk: restClip(1, true),
  run: restClip(0.6, true),
  jump: restClip(0.3, false),
  fall: restClip(0.5, true),
  land: restClip(0.25, false),
  hurt: restClip(0.4, false),
  victory: restClip(1.5, false),
  interact: restClip(0.6, false),
  carry: restClip(1, true),
  talk: restClip(1, true),
});

/**
 * Pure: turns a clip into keyframe tracks for a figure. Rotations are copied; the hips height
 * ratio becomes a hips position track (x 0, y ratio × `hipsHeight`, z 0).
 */
export function retargetClip(clip: ToyClipData, hipsHeight: number): RetargetedClip {
  const tracks: RetargetedTrack[] = [];
  for (const [bone, track] of Object.entries(clip.rotations)) {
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
