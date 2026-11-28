/**
 * The values inside an `animatorPose` (M04 §13.1), built so that `animation.animator` writes them
 * every Tick without allocating (D14, PERF-05).
 *
 * - **Layer states and pose rows** are objects of two private constructors (the idea of core's
 *   `vector_values.ts`): every row shares one hidden class that no object literal shares, so the
 *   System's named stores (`row.time = t`) stay monomorphic and never box a double. The objects keep
 *   `Object.prototype`, so JSON, `structuredClone`, hashing and deep equality see plain data.
 * - **`params` and `morphs` are live record views** onto a `Float64Array` the System owns: each key
 *   is an enumerable accessor property reading and writing one array slot. Writing a fraction
 *   through a computed key (`params[name] = v`) allocates a heap number in V8 once the store site
 *   sees more than one key, and so does reading one; the System therefore works on the array, while
 *   everyone else (code, the inspector, dumps, hashing) reads and writes the record as plain
 *   numbers. A view is replaced (and its values copied) when the graph changes.
 *
 * @module
 */

import type { ComponentTypes } from "@toyart/core";
import { MAX_LAYERS, MAX_POSE_ROWS } from "./compiled_graph.ts";

/** One element of `animatorPose.layers`. */
export interface LayerStateData {
  state: string;
  phase: number;
  stateTicks: number;
  previous: string;
  previousPhase: number;
  fadeTicks: number;
  fadeElapsed: number;
}

/** One element of `animatorPose.poses`. */
export interface PoseRowData {
  clip: string;
  time: number;
  weight: number;
  layer: number;
}

/** Builds layer states with a hidden class of their own (see the module doc). */
const LayerStateValue = function (this: LayerStateData, from: Partial<LayerStateData>) {
  this.state = typeof from.state === "string" ? from.state : "";
  this.phase = typeof from.phase === "number" ? from.phase : 0;
  this.stateTicks = typeof from.stateTicks === "number" ? from.stateTicks : 0;
  this.previous = typeof from.previous === "string" ? from.previous : "";
  this.previousPhase = typeof from.previousPhase === "number" ? from.previousPhase : 0;
  this.fadeTicks = typeof from.fadeTicks === "number" ? from.fadeTicks : 0;
  this.fadeElapsed = typeof from.fadeElapsed === "number" ? from.fadeElapsed : 0;
} as unknown as new (from: Partial<LayerStateData>) => LayerStateData;
LayerStateValue.prototype = Object.prototype;

/** Builds pose rows with a hidden class of their own (see the module doc). */
const PoseRowValue = function (this: PoseRowData, from: Partial<PoseRowData>) {
  this.clip = typeof from.clip === "string" ? from.clip : "";
  this.time = typeof from.time === "number" ? from.time : 0;
  this.weight = typeof from.weight === "number" ? from.weight : 0;
  this.layer = typeof from.layer === "number" ? from.layer : 0;
} as unknown as new (from: Partial<PoseRowData>) => PoseRowData;
PoseRowValue.prototype = Object.prototype;

/** True when `value` was built by {@link LayerStateValue} / {@link PoseRowValue}. */
const ownLayers = new WeakSet<object>();
const ownRows = new WeakSet<object>();

/**
 * Make `pose.layers` hold MAX_LAYERS layer states and `pose.poses` MAX_POSE_ROWS rows of the
 * private classes, keeping any values already there (a dump round trip). Setup-time (allocates
 * only for elements that are not private-class values yet).
 */
export function presizePose(pose: ComponentTypes["animatorPose"]): void {
  const layers = pose.layers as LayerStateData[];
  for (let i = 0; i < MAX_LAYERS; i++) {
    const current = layers[i];
    if (current !== undefined && ownLayers.has(current)) continue;
    const value = new LayerStateValue(current ?? {});
    ownLayers.add(value);
    layers[i] = value;
  }
  const rows = pose.poses as PoseRowData[];
  for (let i = 0; i < MAX_POSE_ROWS; i++) {
    const current = rows[i];
    if (current !== undefined && ownRows.has(current)) continue;
    const value = new PoseRowValue(current ?? {});
    ownRows.add(value);
    rows[i] = value;
  }
}

/**
 * A record whose keys read and write `values` (see the module doc). Keys are enumerable, so the
 * record serializes, hashes and compares like `{ [key]: number }`. Setup-time (allocates).
 */
export function createRecordView(
  keys: readonly string[],
  values: Float64Array,
): Record<string, number> {
  const view: Record<string, number> = {};
  for (let i = 0; i < keys.length; i++) {
    const slot = i;
    Object.defineProperty(view, keys[i], {
      enumerable: true,
      configurable: true,
      get: () => values[slot],
      set: (value: unknown) => {
        values[slot] = typeof value === "boolean" ? (value ? 1 : 0) : Number(value);
      },
    });
  }
  return view;
}
