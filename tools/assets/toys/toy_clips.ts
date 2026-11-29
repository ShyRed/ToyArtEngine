/**
 * Animation clips of the procedural toys (M04 §11.6): sampled at 30 fps with LINEAR interpolation
 * (asset-authoring.md: authored at 30 fps, no root motion, no baked squash and stretch). A clip is
 * a pure function of time returning bone offsets from the bind pose and morph weights.
 *
 * @module
 */

import type { Buffer, Document, Node } from "@gltf-transform/core";
import type { Vec3Tuple } from "./toy_geometry.ts";
import type { BuiltSkeleton } from "./toy_skeleton.ts";

/** Clip sample rate (asset-authoring.md). */
export const CLIP_FPS = 30;

/** A unit quaternion (x, y, z, w). */
export type Quat = readonly [number, number, number, number];

/** The identity rotation. */
export const IDENTITY_QUAT: Quat = [0, 0, 0, 1];

/** Rotation of `angle` radians about a principal axis. */
export function quatAxisAngle(axis: "x" | "y" | "z", angle: number): Quat {
  const s = Math.sin(angle / 2);
  const c = Math.cos(angle / 2);
  if (axis === "x") return [s, 0, 0, c];
  if (axis === "y") return [0, s, 0, c];
  return [0, 0, s, c];
}

/** Hamilton product a · b (apply b, then a). */
export function quatMultiply(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

/** One bone's pose at a sample: a translation offset from its bind local translation and a rotation. */
export interface BonePose {
  readonly offset?: Vec3Tuple;
  readonly rotation?: Quat;
}

/** A clip's pose at time t: bone poses by name and, when the clip animates morphs, every target weight. */
export interface ClipPose {
  readonly bones: Readonly<Record<string, BonePose>>;
  /** One weight per morph target of the mesh, in target order (a glTF `weights` channel). */
  readonly weights?: readonly number[];
}

/** A clip: name (asset-authoring names), duration and the pose function. */
export interface ClipSpec {
  readonly name: string;
  readonly durationS: number;
  /** Pose at `t` seconds; every sample must return the same bones and channels as t = 0. */
  pose(t: number): ClipPose;
}

/** Sample times of a clip: n = round(duration · fps) + 1 samples from 0 to duration. */
export function clipSampleTimes(durationS: number): number[] {
  const count = Math.round(durationS * CLIP_FPS) + 1;
  return Array.from({ length: count }, (_, i) => (i / (count - 1)) * durationS);
}

/** Track key of a channel: "<bone>.translation", "<bone>.rotation" or "weights". */
type TrackKey = string;

/** Collects the flat output values of every channel over all samples. */
function sampleTracks(spec: ClipSpec, skeleton: BuiltSkeleton, times: readonly number[]) {
  const tracks = new Map<TrackKey, number[]>();
  const firstKeys: TrackKey[] = [];
  times.forEach((t, sampleIndex) => {
    const pose = spec.pose(t);
    const keys: TrackKey[] = [];
    for (const [bone, bonePose] of Object.entries(pose.bones)) {
      if (bonePose.offset !== undefined) {
        const local = skeleton.localTranslation(bone);
        const key = `${bone}.translation`;
        keys.push(key);
        pushValues(tracks, key, [
          local[0] + bonePose.offset[0],
          local[1] + bonePose.offset[1],
          local[2] + bonePose.offset[2],
        ]);
      }
      if (bonePose.rotation !== undefined) {
        const key = `${bone}.rotation`;
        keys.push(key);
        pushRotation(tracks, key, bonePose.rotation);
      }
    }
    if (pose.weights !== undefined) {
      keys.push("weights");
      pushValues(tracks, "weights", pose.weights);
    }
    if (sampleIndex === 0) firstKeys.push(...keys);
    else if (keys.join() !== firstKeys.join()) {
      throw new Error(`Clip "${spec.name}": sample at ${t}s changes its channels.`);
    }
  });
  return tracks;
}

function pushValues(tracks: Map<TrackKey, number[]>, key: TrackKey, values: readonly number[]) {
  const list = tracks.get(key) ?? [];
  list.push(...values);
  tracks.set(key, list);
}

/** Appends a rotation on the same hemisphere as the previous one, so LINEAR slerps the short way. */
function pushRotation(tracks: Map<TrackKey, number[]>, key: TrackKey, q: Quat) {
  const list = tracks.get(key) ?? [];
  const n = list.length;
  const dot = n === 0
    ? 1
    : list[n - 4] * q[0] + list[n - 3] * q[1] + list[n - 2] * q[2] + list[n - 1] * q[3];
  const sign = dot < 0 ? -1 : 1;
  list.push(q[0] * sign, q[1] * sign, q[2] * sign, q[3] * sign);
  tracks.set(key, list);
}

/**
 * Adds `spec` as a glTF animation: one shared time accessor, one LINEAR sampler per channel;
 * bone channels target joint nodes, the `weights` channel targets the skinned mesh node.
 */
export function addClip(
  document: Document,
  buffer: Buffer,
  skeleton: BuiltSkeleton,
  meshNode: Node,
  spec: ClipSpec,
): void {
  const times = clipSampleTimes(spec.durationS);
  const tracks = sampleTracks(spec, skeleton, times);
  const animation = document.createAnimation(spec.name);
  const input = document.createAccessor(`${spec.name}-time`).setType("SCALAR")
    .setArray(new Float32Array(times)).setBuffer(buffer);
  for (const [key, values] of tracks) {
    const dot = key.lastIndexOf(".");
    const path = key === "weights" ? "weights" : key.slice(dot + 1) as "translation" | "rotation";
    const type = path === "rotation" ? "VEC4" : path === "weights" ? "SCALAR" : "VEC3";
    const output = document.createAccessor(`${spec.name}-${key}`).setType(type)
      .setArray(new Float32Array(values)).setBuffer(buffer);
    const sampler = document.createAnimationSampler().setInput(input).setOutput(output)
      .setInterpolation("LINEAR");
    const target = key === "weights"
      ? meshNode
      : skeleton.joints[skeleton.jointIndex(key.slice(0, dot))];
    animation.addSampler(sampler).addChannel(
      document.createAnimationChannel().setTargetNode(target).setTargetPath(path)
        .setSampler(sampler),
    );
  }
}

/** A seamless loop phase in [0, 1): t / duration. */
export function loopPhase(t: number, durationS: number): number {
  return (t / durationS) % 1;
}

/** sin(2π · cycles · phase): a loop-safe wave. */
export function wave(phase: number, cycles = 1, shift = 0): number {
  return Math.sin(2 * Math.PI * (cycles * phase + shift));
}

/** Smooth 0 → 1 → 0 bump over a one-shot clip's normalized time u in [0, 1]. */
export function bump(u: number): number {
  return Math.sin(Math.PI * Math.min(1, Math.max(0, u)));
}
