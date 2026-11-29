/**
 * The engine-owned pose sampler of `render.skinning` (ANI-04, ANI-05, ANI-13, M04 §12.6, the
 * `PoseSamplerApi` seam of §18.2). `bind` collects every `SkinnedMesh` primitive of a model instance
 * (they share one `Skeleton`), binds the Asset's clips to its bones and primitives, records the
 * rest (bind) pose, and maps each procedural morph name to every `(influences array, index)` pair
 * that has it. `apply` then samples and blends pose rows into the bones and morph weights:
 *
 * 1. Per layer, in order: sample each row's clip tracks at its time (`clip_tracks.ts`).
 * 2. Override layers accumulate their rows by weight and replace the pose below by the layer's
 *    total weight on the bones of their mask (the named bones and their descendants); additive
 *    layers add each row's delta to its clip's first key (`pose_blend.ts`).
 * 3. Write each bone's `position`, `quaternion` and `scale`, and every primitive's morph weights:
 *    clip weights plus the procedural weights, clamped to 0..1. Bones and morph targets without a
 *    track keep their rest pose (0 for morphs).
 *
 * A row's `clipIndex` indexes the bound Asset's clips in `ModelAsset.clips` order
 * ({@link assetClipNames}); render's snapshot maps the animator's clip names to it once per bind.
 * Bone transforms are model-local values, never World Positions (M01 invariant 7 is untouched).
 * Allocation-free after `bind` (and after a new `masks` array, which is rare). No `AnimationMixer`.
 *
 * @module
 */

import type { ModelAsset, PoseSamplerApi } from "../seams.ts";
import type { Object3D } from "../three_types.ts";
import type { TraversableObject } from "../three_types_skinning.ts";
import {
  findKey,
  sampleTrack,
  TARGET_MORPH,
  TARGET_POSITION,
  TARGET_QUATERNION,
} from "./clip_tracks.ts";
import {
  accumulate,
  accumulateQuat,
  addRotation,
  addScale,
  addTranslation,
  lerpInto,
  nlerpInto,
  normalizeQuat,
} from "./pose_blend.ts";
import {
  assetClipNames,
  createRecord,
  SAMPLER_LAYERS,
  type SamplerRecord,
  updateMasks,
} from "./sampler_record.ts";

export type { PoseRowView } from "./pose_snapshot.ts";
export { assetClipNames, SAMPLER_LAYERS };

/** Floats per pose row: clipIndex, time, weight, layer. */
export const ROW_FLOATS = 4;

/** The pose sampler of one backend (see the module doc). */
export class PoseSampler implements PoseSamplerApi {
  readonly #records: (SamplerRecord | null)[] = [];
  readonly #free: number[] = [];

  /** Number of bound instances (tests). */
  get size(): number {
    return this.#records.length - this.#free.length;
  }

  bind(instance: Object3D, asset: ModelAsset, morphNames: readonly string[]): number {
    const record = createRecord(instance as TraversableObject, asset, morphNames);
    const slot = this.#free.pop() ?? this.#records.length;
    this.#records[slot] = record;
    return slot;
  }

  apply(
    slot: number,
    rows: ArrayLike<number>,
    rowCount: number,
    morphs: ArrayLike<number>,
    masks: readonly (readonly string[] | null)[],
    additive: readonly boolean[],
  ): void {
    const record = this.#records[slot];
    if (record === undefined || record === null) return;
    if (masks !== record.maskSource) updateMasks(record, masks);
    const { pose, layer, rest, args } = record;
    pose.copyFrom(rest);
    const boneCount = record.bones.length;
    for (let l = 0; l < SAMPLER_LAYERS; l++) {
      if (additive[l] === true) {
        for (let row = 0; row < rowCount; row++) addRow(record, rows, row, l);
        continue;
      }
      layer.clear();
      record.touchedMorphs.fill(0);
      let total = 0;
      for (let row = 0; row < rowCount; row++) {
        if (accumulateRow(record, rows, row, l)) total += rows[row * ROW_FLOATS + 2];
      }
      if (total <= 0) continue;
      const k = Math.min(total, 1);
      args.blend = k;
      const maskOffset = l * boneCount;
      for (let b = 0; b < boneCount; b++) {
        if (record.masks[maskOffset + b] === 0) continue;
        for (let i = 0; i < 3; i++) layer.t[b * 3 + i] /= total;
        for (let i = 0; i < 3; i++) layer.s[b * 3 + i] /= total;
        normalizeQuat(layer.r, b * 4, rest.r, b * 4);
        lerpInto(pose.t, b * 3, layer.t, b * 3, args, 3);
        lerpInto(pose.s, b * 3, layer.s, b * 3, args, 3);
        nlerpInto(pose.r, b * 4, layer.r, b * 4, args);
      }
      // Only the morph channels this layer's clips animate: the others keep the pose below.
      const touchedMorphs = record.touchedMorphs;
      for (let c = 0; c < layer.m.length; c++) {
        if (touchedMorphs[c] === 1) pose.m[c] += (layer.m[c] / total - pose.m[c]) * k;
      }
    }
    writePose(record, morphs);
  }

  unbind(slot: number): void {
    if (this.#records[slot] === undefined || this.#records[slot] === null) return;
    this.#records[slot] = null;
    this.#free.push(slot);
  }
}

/**
 * Accumulates row `row` into the layer buffers when it belongs to layer `l`; returns true when it
 * did (its weight then counts toward the layer total). A boolean, not the weight: a double return
 * value of a call V8 does not inline is boxed (`sample_args.ts`).
 */
function accumulateRow(
  record: SamplerRecord,
  rows: ArrayLike<number>,
  row: number,
  l: number,
): boolean {
  const base = row * ROW_FLOATS;
  const weight = rows[base + 2];
  if (rows[base + 3] !== l || !(weight > 0)) return false;
  const clipIndex = rows[base];
  const clip = record.clips[clipIndex];
  const { layer, rest, touched, sample, args } = record;
  if (clip === undefined) return false;
  args.time = rows[base + 1];
  args.weight = weight;
  const keys = record.keys[clipIndex];
  touched.fill(0);
  const tracks = clip.tracks;
  for (let index = 0; index < tracks.length; index++) {
    const track = tracks[index];
    const key = findKey(track.times, args.time, keys[index]);
    keys[index] = key;
    sampleTrack(track, args, key, sample, 0);
    const b = track.bone;
    if (track.target === TARGET_MORPH) {
      accumulate(layer.m, track.channel, sample, 0, args, track.stride);
      record.touchedMorphs.fill(1, track.channel, track.channel + track.stride);
    } else if (track.target === TARGET_POSITION) {
      accumulate(layer.t, b * 3, sample, 0, args, 3);
      touched[b * 3] = 1;
    } else if (track.target === TARGET_QUATERNION) {
      accumulateQuat(layer.r, b * 4, sample, 0, args, rest.r, b * 4);
      touched[b * 3 + 1] = 1;
    } else {
      accumulate(layer.s, b * 3, sample, 0, args, 3);
      touched[b * 3 + 2] = 1;
    }
  }
  for (let b = 0; b < record.bones.length; b++) {
    if (touched[b * 3] === 0) accumulate(layer.t, b * 3, rest.t, b * 3, args, 3);
    if (touched[b * 3 + 1] === 0) {
      accumulateQuat(layer.r, b * 4, rest.r, b * 4, args, rest.r, b * 4);
    }
    if (touched[b * 3 + 2] === 0) accumulate(layer.s, b * 3, rest.s, b * 3, args, 3);
  }
  return true;
}

/** Adds row `row`'s delta to the pose when it belongs to additive layer `l`. */
function addRow(record: SamplerRecord, rows: ArrayLike<number>, row: number, l: number): void {
  const base = row * ROW_FLOATS;
  const weight = rows[base + 2];
  if (rows[base + 3] !== l || !(weight > 0)) return;
  const clipIndex = rows[base];
  const clip = record.clips[clipIndex];
  if (clip === undefined) return;
  const { pose, sample, args } = record;
  args.time = rows[base + 1];
  args.weight = weight;
  const keys = record.keys[clipIndex];
  const maskOffset = l * record.bones.length;
  const tracks = clip.tracks;
  for (let index = 0; index < tracks.length; index++) {
    const track = tracks[index];
    const key = findKey(track.times, args.time, keys[index]);
    keys[index] = key;
    sampleTrack(track, args, key, sample, 0);
    if (track.target === TARGET_MORPH) {
      for (let k = 0; k < track.stride; k++) {
        pose.m[track.channel + k] += (sample[k] - track.first[k]) * weight;
      }
      continue;
    }
    const b = track.bone;
    if (record.masks[maskOffset + b] === 0) continue;
    if (track.target === TARGET_POSITION) {
      addTranslation(pose.t, b * 3, sample, track.first, args);
    } else if (track.target === TARGET_QUATERNION) {
      addRotation(pose.r, b * 4, sample, track.first, args);
    } else addScale(pose.s, b * 3, sample, track.first, args);
  }
}

/** Writes bones and morph influences (procedural weights added, clamped to 0..1). */
function writePose(record: SamplerRecord, morphs: ArrayLike<number>): void {
  const { bones, pose } = record;
  for (let b = 0; b < bones.length; b++) {
    const bone = bones[b];
    bone.position.set(pose.t[b * 3], pose.t[b * 3 + 1], pose.t[b * 3 + 2]);
    bone.quaternion.set(pose.r[b * 4], pose.r[b * 4 + 1], pose.r[b * 4 + 2], pose.r[b * 4 + 3]);
    bone.scale.set(pose.s[b * 3], pose.s[b * 3 + 1], pose.s[b * 3 + 2]);
  }
  const procedural = record.procedural;
  for (let name = 0; name < procedural.length && name < morphs.length; name++) {
    const weight = morphs[name];
    if (!(weight !== 0)) continue;
    const channels = procedural[name];
    for (let i = 0; i < channels.length; i++) pose.m[channels[i]] += weight;
  }
  const arrays = record.channelArrays;
  for (let c = 0; c < arrays.length; c++) {
    const value = pose.m[c];
    arrays[c][record.channelIndex[c]] = value < 0 ? 0 : value > 1 ? 1 : value;
  }
}
