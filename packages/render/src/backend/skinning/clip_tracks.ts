/**
 * Clip tracks bound to one model instance, and the allocation-free keyframe sampler (ANI-04,
 * M04 §12.6): LINEAR (lerp for vectors and morph weights, normalized lerp with the shortest path
 * for quaternions) and STEP (holds the key); cubic splines are rejected at import. A cached key
 * index per track makes the usual Frame-to-Frame lookup O(1); a miss falls back to a binary search.
 * No `AnimationMixer`, no `KeyframeTrack.evaluate`, no `createInterpolant()`.
 *
 * Track names follow three's glTF loader: `<node>.<property>`, where the node is a bone
 * (`position`, `quaternion`, `scale`) or a mesh primitive (`morphTargetInfluences`, one value per
 * morph target of that primitive). Tracks that target nothing in the instance are dropped.
 *
 * @module
 */

import {
  type AnimationClip,
  INTERPOLATE_DISCRETE,
  type KeyframeTrack,
} from "../three_types_skinning.ts";
import type { SampleArgs } from "./sample_args.ts";

/** Track targets. */
export const TARGET_POSITION = 0;
export const TARGET_QUATERNION = 1;
export const TARGET_SCALE = 2;
export const TARGET_MORPH = 3;

/** One track bound to a bone or a primitive's morph weights. */
export interface TrackBinding {
  /** {@link TARGET_POSITION}, {@link TARGET_QUATERNION}, {@link TARGET_SCALE} or {@link TARGET_MORPH}. */
  readonly target: number;
  /** The bone index (bone targets); unused for morph tracks. */
  readonly bone: number;
  /** The first morph channel of the primitive (morph tracks). */
  readonly channel: number;
  readonly times: Float32Array;
  readonly values: Float32Array;
  /** Values per key: 3, 4, 3, or the primitive's morph target count. */
  readonly stride: number;
  /** STEP interpolation. */
  readonly step: boolean;
  /** The values of the first key (the additive reference pose). */
  readonly first: Float32Array;
}

/** A clip bound to one instance. */
export interface ClipBinding {
  readonly name: string;
  readonly duration: number;
  readonly tracks: readonly TrackBinding[];
}

/** A primitive's morph channels: the first channel index and the morph target count. */
export interface MorphChannels {
  readonly channel: number;
  readonly count: number;
}

/** Binds `clip` to an instance by bone and primitive names. */
export function bindClip(
  clip: AnimationClip,
  boneIndexByName: ReadonlyMap<string, number>,
  morphChannelsByName: ReadonlyMap<string, MorphChannels>,
): ClipBinding {
  const tracks: TrackBinding[] = [];
  for (const track of clip.tracks) {
    const binding = bindTrack(track, boneIndexByName, morphChannelsByName);
    if (binding !== null) tracks.push(binding);
  }
  return { name: clip.name, duration: clip.duration, tracks };
}

function bindTrack(
  track: KeyframeTrack,
  boneIndexByName: ReadonlyMap<string, number>,
  morphChannelsByName: ReadonlyMap<string, MorphChannels>,
): TrackBinding | null {
  const dot = track.name.lastIndexOf(".");
  if (dot <= 0 || track.times.length === 0) return null;
  const node = track.name.slice(0, dot);
  const property = track.name.slice(dot + 1);
  const step = track.getInterpolation() === INTERPOLATE_DISCRETE;
  if (property === "morphTargetInfluences") {
    const morph = morphChannelsByName.get(node);
    if (morph === undefined || morph.count === 0) return null;
    return binding(TARGET_MORPH, -1, morph.channel, track, morph.count, step);
  }
  const bone = boneIndexByName.get(node);
  if (bone === undefined) return null;
  if (property === "position") return binding(TARGET_POSITION, bone, -1, track, 3, step);
  if (property === "quaternion") return binding(TARGET_QUATERNION, bone, -1, track, 4, step);
  if (property === "scale") return binding(TARGET_SCALE, bone, -1, track, 3, step);
  return null;
}

function binding(
  target: number,
  bone: number,
  channel: number,
  track: KeyframeTrack,
  stride: number,
  step: boolean,
): TrackBinding | null {
  if (track.values.length < track.times.length * stride) return null;
  return {
    target,
    bone,
    channel,
    times: track.times,
    values: track.values,
    stride,
    step,
    first: track.values.slice(0, stride),
  };
}

/**
 * The key index `i` with `times[i] <= time < times[i + 1]` (0 before the first key, the last index
 * after the last), starting from the cached index `cached`. Allocation-free.
 */
export function findKey(times: Float32Array, time: number, cached: number): number {
  const last = times.length - 1;
  if (last <= 0 || time <= times[0]) return 0;
  if (time >= times[last]) return last;
  if (cached >= 0 && cached < last && times[cached] <= time) {
    if (time < times[cached + 1]) return cached;
    if (cached + 1 < last && time < times[cached + 2]) return cached + 1;
  }
  let low = 0;
  let high = last;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (times[middle] <= time) low = middle;
    else high = middle;
  }
  return low;
}

/**
 * Samples `track` at `args.time` from key `key` (from {@link findKey}) into `out` at `offset`
 * (`track.stride` values). Allocation-free (the time comes in a holder, see `sample_args.ts`).
 */
export function sampleTrack(
  track: TrackBinding,
  args: SampleArgs,
  key: number,
  out: Float32Array,
  offset: number,
): void {
  const time = args.time;
  const { times, values, stride } = track;
  const last = times.length - 1;
  const from = key * stride;
  if (track.step || key >= last || time <= times[0]) {
    for (let k = 0; k < stride; k++) out[offset + k] = values[from + k];
    return;
  }
  const t0 = times[key];
  const span = times[key + 1] - t0;
  const f = span > 0 ? Math.min(Math.max((time - t0) / span, 0), 1) : 0;
  const to = from + stride;
  if (track.target !== TARGET_QUATERNION) {
    for (let k = 0; k < stride; k++) {
      const a = values[from + k];
      out[offset + k] = a + (values[to + k] - a) * f;
    }
    return;
  }
  const dot = values[from] * values[to] + values[from + 1] * values[to + 1] +
    values[from + 2] * values[to + 2] + values[from + 3] * values[to + 3];
  const sign = dot < 0 ? -1 : 1;
  let length = 0;
  for (let k = 0; k < 4; k++) {
    const a = values[from + k];
    const value = a + (values[to + k] * sign - a) * f;
    out[offset + k] = value;
    length += value * value;
  }
  const scale = length > 0 ? 1 / Math.sqrt(length) : 1;
  for (let k = 0; k < 4; k++) out[offset + k] *= scale;
}
