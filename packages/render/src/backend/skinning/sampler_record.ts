/**
 * The per-instance record of the pose sampler (M04 §12.6): built once by `bind` (bones, rest pose,
 * bound clips, morph channels, procedural morph channels, scratch buffers, bone parents) and the
 * per-layer bone masks. Setup-time code; allocates.
 *
 * @module
 */

import type { ModelAsset } from "../seams.ts";
import {
  type Bone,
  isSkinnedMesh,
  type SkinnedMesh,
  type TraversableObject,
} from "../three_types_skinning.ts";
import { bindClip, type ClipBinding, type MorphChannels } from "./clip_tracks.ts";
import { PoseBuffers } from "./pose_blend.ts";
import { SampleArgs } from "./sample_args.ts";

/** Most layers a graph has (`animatorPose.layers`, M04 §13.1). */
export const SAMPLER_LAYERS = 4;

/** The clip names of an Asset in `clips` order: index = a pose row's clipIndex. */
export function assetClipNames(asset: ModelAsset): string[] {
  return [...asset.clips.keys()];
}

/** One bound instance. */
export interface SamplerRecord {
  readonly bones: readonly Bone[];
  readonly rest: PoseBuffers;
  readonly pose: PoseBuffers;
  readonly layer: PoseBuffers;
  readonly clips: readonly ClipBinding[];
  /** Cached key index per track, per clip. */
  readonly keys: readonly Int32Array[];
  /** Per channel: the influences array and the index in it. */
  readonly channelArrays: readonly number[][];
  readonly channelIndex: Int32Array;
  /** Per procedural morph name: the channels it adds to. */
  readonly procedural: readonly Int32Array[];
  /** 3 flags per bone (translation, rotation, scale) touched by the current row. */
  readonly touched: Uint8Array;
  /** 1 per morph channel animated by a row of the current override layer. */
  readonly touchedMorphs: Uint8Array;
  readonly sample: Float32Array;
  /** The current row's time and weight and the layer's blend factor (see `sample_args.ts`). */
  readonly args: SampleArgs;
  readonly parents: Int32Array;
  /** 1 where layer L's mask includes bone b, at L · boneCount + b. */
  readonly masks: Uint8Array;
  maskSource: readonly (readonly string[] | null)[] | null;
}

/** Builds the record of one instance (setup time; allocates). */
export function createRecord(
  instance: TraversableObject,
  asset: ModelAsset,
  morphNames: readonly string[],
): SamplerRecord {
  // Outline hulls (`hull:<id>`, children of the primitives) are SkinnedMeshes that share their
  // source's skeleton and morphTargetInfluences array: binding them as primitives would write their
  // (never clip-animated) channels over the source's clip morph weights. One block per array.
  const primitives: SkinnedMesh[] = [];
  const seenInfluences = new Set<number[]>();
  instance.traverse((object) => {
    if (!isSkinnedMesh(object)) return;
    const influences = object.morphTargetInfluences;
    if (influences !== undefined) {
      if (seenInfluences.has(influences)) return;
      seenInfluences.add(influences);
    }
    primitives.push(object);
  });
  const bones = primitives[0]?.skeleton.bones ?? [];
  const boneIndexByName = new Map<string, number>();
  bones.forEach((bone, index) => boneIndexByName.set(bone.name, index));
  const channelArrays: number[][] = [];
  const channelIndices: number[] = [];
  const morphChannelsByName = new Map<string, MorphChannels>();
  for (const primitive of primitives) {
    const influences = primitive.morphTargetInfluences;
    if (influences === undefined || influences.length === 0) continue;
    morphChannelsByName.set(primitive.name, {
      channel: channelArrays.length,
      count: influences.length,
    });
    for (let index = 0; index < influences.length; index++) {
      channelArrays.push(influences);
      channelIndices.push(index);
    }
  }
  const procedural = morphNames.map((name) => {
    const channels: number[] = [];
    for (const primitive of primitives) {
      const index = primitive.morphTargetDictionary?.[name];
      const morph = morphChannelsByName.get(primitive.name);
      if (index !== undefined && morph !== undefined) channels.push(morph.channel + index);
    }
    return Int32Array.from(channels);
  });
  const clips = assetClipNames(asset).map((name) =>
    bindClip(asset.clips.get(name)!, boneIndexByName, morphChannelsByName)
  );
  let sampleSize = 4;
  for (const morph of morphChannelsByName.values()) sampleSize = Math.max(sampleSize, morph.count);
  const rest = new PoseBuffers(bones.length, channelArrays.length);
  bones.forEach((bone, b) => {
    rest.t.set([bone.position.x, bone.position.y, bone.position.z], b * 3);
    const q = bone.quaternion;
    rest.r.set([q.x, q.y, q.z, q.w], b * 4);
    rest.s.set([bone.scale.x, bone.scale.y, bone.scale.z], b * 3);
  });
  const parents = Int32Array.from(
    bones.map((bone) => {
      const parent = (bone as unknown as TraversableObject).parent;
      return parent === null ? -1 : bones.indexOf(parent as unknown as Bone);
    }),
  );
  return {
    bones,
    rest,
    pose: new PoseBuffers(bones.length, channelArrays.length),
    layer: new PoseBuffers(bones.length, channelArrays.length),
    clips,
    keys: clips.map((clip) => new Int32Array(clip.tracks.length)),
    channelArrays,
    channelIndex: Int32Array.from(channelIndices),
    procedural,
    touched: new Uint8Array(bones.length * 3),
    touchedMorphs: new Uint8Array(channelArrays.length),
    sample: new Float32Array(sampleSize),
    args: new SampleArgs(),
    parents,
    masks: new Uint8Array(SAMPLER_LAYERS * bones.length).fill(1),
    maskSource: null,
  };
}

/** Recomputes the per-layer bone masks: a named bone and every descendant (null = all bones). */
export function updateMasks(
  record: SamplerRecord,
  masks: readonly (readonly string[] | null)[],
): void {
  record.maskSource = masks;
  const { bones, parents } = record;
  for (let l = 0; l < SAMPLER_LAYERS; l++) {
    const names = masks[l];
    for (let b = 0; b < bones.length; b++) {
      let included = names === null || names === undefined;
      for (let at = b; !included && at >= 0; at = parents[at]) {
        included = names!.includes(bones[at].name);
      }
      record.masks[l * bones.length + b] = included ? 1 : 0;
    }
  }
}
