/**
 * The `render.snapshot` copy of `animatorPose` (ANI-04, M04 §12.6): per skinned model slot, the
 * previous and the current Tick's pose rows as 4 floats each (clip index, time, weight, layer) in
 * a fixed `Float64Array` of 8 rows, and the procedural morph weights in a `Float64Array` indexed by
 * the compiled graph's `morphNames`. Clip names map to the bound Asset's clip indices through a map
 * built once per bind, so no string work happens per Tick beyond one `Map` lookup per row. It never
 * copies `animatorPose.params` and never uses core's generic copy helpers (they allocate for
 * records). Allocation-free after construction; part of the allocation gate (§17.6).
 *
 * `interpolate(frame)` gives the Frame's rows: time and weight lerped by `frame.alpha`, adding the
 * clip duration when a looping clip wrapped between the Ticks; stepped Entities pass alpha 1. Each
 * current row interpolates from the previous Tick's row of the same clip and layer, wherever it
 * sat: the animator writes the current state's rows first, so a transition moves every row down,
 * and matching by slot would freeze the pose for a Tick at each crossfade. A row without a previous
 * one (a state that just started) shows its current values: its weight is small in a crossfade,
 * and after a cut it is the only row, so lerping it from 0 would blend the rest pose in. The alpha
 * comes in a {@link FrameAlpha} holder, not as an argument (a boxed double per call, see
 * `sample_args.ts`).
 *
 * @module
 */

import type { Entity } from "@toyart/core";
import type { FrameAlpha } from "./sample_args.ts";

/** Pose rows a snapshot holds (`animatorPose.poses` has at most 8). */
export const POSE_ROWS = 8;
/** Floats per row: clip index, time, weight, layer. */
export const POSE_ROW_FLOATS = 4;
const STATE_FLOATS = POSE_ROWS * POSE_ROW_FLOATS;

/** One `animatorPose.poses` row as render reads it. */
export interface PoseRowView {
  readonly clip: string;
  readonly time: number; // s, already interpolated by alpha (or stepped)
  readonly weight: number;
  readonly layer: number;
}

/** The `animatorPose` fields render reads (by Component name: render never imports animation). */
export interface AnimatorPoseView {
  readonly poses: readonly PoseRowView[];
  readonly morphs: Readonly<Record<string, number>>;
  readonly stepFps: number;
  readonly holdTransform: boolean;
  readonly steppedAtTick: number;
}

/** An Entity's `animatorPose`, read by Component name. */
export function animatorPoseOf(entity: Entity): AnimatorPoseView | undefined {
  return (entity as unknown as { readonly animatorPose?: AnimatorPoseView }).animatorPose;
}

/** An Entity's `animator.graph` (read once per bind, never by the snapshot). */
export function animatorGraphOf(entity: Entity): string | undefined {
  return (entity as unknown as { readonly animator?: { readonly graph: string } }).animator?.graph;
}

/** The pose snapshot of one bound slot (see the module doc). */
export class PoseSnapshot {
  /** Previous Tick's rows at 0, the current Tick's at {@link STATE_FLOATS}. */
  readonly rows = new Float64Array(2 * STATE_FLOATS);
  /** Previous Tick's morph weights, then the current Tick's. */
  readonly morphs: Float64Array;
  /** The Frame's rows (written by {@link interpolate}). */
  readonly frameRows = new Float64Array(STATE_FLOATS);
  /** The Frame's procedural morph weights. */
  readonly frameMorphs: Float64Array;
  previousCount = 0;
  currentCount = 0;
  readonly #clipIndexByName: ReadonlyMap<string, number>;
  readonly #clipDurations: Float64Array;
  readonly #morphNames: readonly string[];
  /** 1 for a previous row already matched by this Frame's interpolation. */
  readonly #claimed = new Uint8Array(POSE_ROWS);

  /**
   * `clipIndexByName`: animator clip name → bound Asset clip index; `clipDurations`: seconds per
   * Asset clip index; `morphNames`: the compiled graph's procedural morph names.
   */
  constructor(
    clipIndexByName: ReadonlyMap<string, number>,
    clipDurations: Float64Array,
    morphNames: readonly string[],
  ) {
    this.#clipIndexByName = clipIndexByName;
    this.#clipDurations = clipDurations;
    this.#morphNames = morphNames;
    this.morphs = new Float64Array(2 * morphNames.length);
    this.frameMorphs = new Float64Array(morphNames.length);
  }

  /** Previous and current both from `pose` (a new bind never interpolates from nothing). */
  reset(pose: AnimatorPoseView): void {
    this.capture(pose);
    this.capture(pose);
  }

  /** `render.snapshot`: previous ← current; current ← `pose`. Allocation-free. */
  capture(pose: AnimatorPoseView): void {
    const rows = this.rows;
    rows.copyWithin(0, STATE_FLOATS, 2 * STATE_FLOATS);
    this.previousCount = this.currentCount;
    const poses = pose.poses;
    const count = poses.length < POSE_ROWS ? poses.length : POSE_ROWS;
    for (let index = 0; index < count; index++) {
      const row = poses[index];
      const at = STATE_FLOATS + index * POSE_ROW_FLOATS;
      rows[at] = this.#clipIndexByName.get(row.clip) ?? -1;
      rows[at + 1] = row.time;
      rows[at + 2] = row.weight;
      rows[at + 3] = row.layer;
    }
    this.currentCount = count;
    const names = this.#morphNames;
    const morphs = this.morphs;
    const n = names.length;
    morphs.copyWithin(0, n, 2 * n);
    const record = pose.morphs;
    for (let index = 0; index < n; index++) {
      const value = record[names[index]];
      morphs[n + index] = typeof value === "number" ? value : 0;
    }
  }

  /** The Frame's rows and morphs at `frame.alpha` (see the module doc); returns the row count. */
  interpolate(frame: FrameAlpha): number {
    const alpha = frame.alpha;
    const rows = this.rows;
    const out = this.frameRows;
    const count = this.currentCount;
    this.#claimed.fill(0);
    for (let index = 0; index < count; index++) {
      const at = index * POSE_ROW_FLOATS;
      const current = STATE_FLOATS + at;
      const clip = rows[current];
      out[at] = clip;
      out[at + 3] = rows[current + 3];
      if (alpha >= 1 || clip < 0) {
        out[at + 1] = rows[current + 1];
        out[at + 2] = rows[current + 2];
        continue;
      }
      const match = this.#previousRowOf(index);
      if (match < 0) {
        // A state that just started: nothing to interpolate from.
        out[at + 1] = rows[current + 1];
        out[at + 2] = rows[current + 2];
        continue;
      }
      const previous = match * POSE_ROW_FLOATS;
      const duration = this.#clipDurations[clip];
      const from = rows[previous + 1];
      let to = rows[current + 1];
      if (to < from && duration > 0) to += duration;
      let time = from + (to - from) * alpha;
      if (duration > 0 && time >= duration) time -= duration;
      out[at + 1] = time;
      const weight = rows[previous + 2];
      out[at + 2] = weight + (rows[current + 2] - weight) * alpha;
    }
    const morphs = this.morphs;
    const frameMorphs = this.frameMorphs;
    const n = frameMorphs.length;
    for (let index = 0; index < n; index++) {
      const from = morphs[index];
      frameMorphs[index] = alpha >= 1
        ? morphs[n + index]
        : from + (morphs[n + index] - from) * alpha;
    }
    return count;
  }

  /**
   * The previous Tick's row with the clip and layer of current row `index` (the same slot first,
   * then the first unmatched one; at most 8 rows), claimed for this Frame; -1 when none.
   */
  #previousRowOf(index: number): number {
    const n = this.previousCount;
    if (index < n && this.#claim(index, index)) return index;
    for (let previous = 0; previous < n; previous++) {
      if (this.#claim(index, previous)) return previous;
    }
    return -1;
  }

  /** Claims previous row `previous` when unclaimed and of the clip and layer of current row `index`. */
  #claim(index: number, previous: number): boolean {
    const rows = this.rows;
    const from = previous * POSE_ROW_FLOATS;
    const to = STATE_FLOATS + index * POSE_ROW_FLOATS;
    if (
      this.#claimed[previous] !== 0 || rows[from] !== rows[to] || rows[from + 3] !== rows[to + 3]
    ) {
      return false;
    }
    this.#claimed[previous] = 1;
    return true;
  }
}
