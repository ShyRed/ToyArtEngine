/**
 * The compiled form of an Animation Graph (M04 §13.2): everything `animation.animator` needs per
 * Tick, resolved once from the graph document and the mesh's manifest meta. Names become indices,
 * numbers live in typed arrays and param sources are direct accessors, so the System does no string
 * work and allocates nothing per Tick (D14).
 *
 * Internal module: render reads only the `CompiledGraph` seam (`seams.ts`).
 *
 * @module
 */

import type { AnimationGraphDocument } from "./animation_graph_document.ts";
import type { ParamSource } from "./param_sources.ts";
import type { CompiledGraph } from "./seams.ts";

/** Param kinds. */
export const PARAM_NUMBER = 0;
export const PARAM_BOOLEAN = 1;
export const PARAM_TRIGGER = 2;

/** State kinds. */
export const STATE_CLIP = 0;
export const STATE_BLEND1D = 1;
export const STATE_BLEND2D = 2;

/** Condition operators, in the order of {@link CONDITION_OPS}. */
export const OP_EQ = 0;
export const OP_NE = 1;
export const OP_LT = 2;
export const OP_LE = 3;
export const OP_GT = 4;
export const OP_GE = 5;

/** The condition operators of a transition's `when`, indexed by their OP_* code. */
export const CONDITION_OPS = ["==", "!=", "<", "<=", ">", ">="] as const;

/** Most pose rows an `animatorPose` holds (its `poses` list maxLength). */
export const MAX_POSE_ROWS = 8;
/** Most layers a graph has (the `animatorPose.layers` maxLength). */
export const MAX_LAYERS = 4;
/** Default crossfade of a transition (s). */
export const DEFAULT_FADE_S = 0.15;
/** Shortest clip duration the clock divides by (s); a single-key clip is a static pose. */
export const MIN_CLIP_DURATION_S = 0.001;

/** One graph param. */
export interface CompiledParam {
  readonly name: string;
  /** PARAM_*. */
  readonly kind: number;
  /** Default value (booleans 0/1, triggers 0). */
  readonly defaultValue: number;
  /** The Component value it is read from every Tick, or null (set by code). */
  readonly source: ParamSource | null;
}

/** One state of a layer. */
export interface CompiledState {
  readonly name: string;
  /** STATE_*. */
  readonly kind: number;
  readonly loop: boolean;
  readonly speed: number;
  /** Clip index per point (one entry for a clip state). */
  readonly clips: Int32Array;
  /** Clip duration (s) per point, at least MIN_CLIP_DURATION_S. */
  readonly durations: Float64Array;
  /** `nativeSpeed` per point; 0 = none (rate 1). */
  readonly nativeSpeeds: Float64Array;
  /** 1D `at` values, or the 2D x coordinates. */
  readonly xs: Float64Array;
  /** 2D y coordinates (empty otherwise). */
  readonly ys: Float64Array;
  /** Param index of the 1D param or the 2D x param; -1 for a clip state. */
  readonly paramX: number;
  /** Param index of the 2D y param; -1 otherwise. */
  readonly paramY: number;
}

/** One ordered transition. */
export interface CompiledTransition {
  /** Source state index, or -1 for "*" (every state but the target). */
  readonly from: number;
  readonly to: number;
  /** Per condition: param index, OP_* code and the value (booleans 0/1). */
  readonly conditionParams: Int32Array;
  readonly conditionOps: Int32Array;
  readonly conditionValues: Float64Array;
  /** Param indices of the trigger params its conditions use (reset to 0 when it fires). */
  readonly triggers: Int32Array;
  readonly atEnd: boolean;
  readonly fadeS: number;
}

/** One layer. */
export interface CompiledLayer {
  readonly name: string;
  readonly additive: boolean;
  /** Constant weight 0..1 (used when weightParam is -1). */
  readonly weight: number;
  /** Param index whose value (clamped to 0..1) is the weight, or -1. */
  readonly weightParam: number;
  readonly mask: readonly string[] | null;
  /** Entry state index. */
  readonly entry: number;
  readonly states: readonly CompiledState[];
  /** State name -> index (Map lookups do not allocate). */
  readonly stateIndex: ReadonlyMap<string, number>;
  readonly transitions: readonly CompiledTransition[];
}

/** The events of one clip, sorted by time. */
export interface CompiledClipEvents {
  readonly times: Float64Array;
  readonly names: readonly string[];
}

/** Procedural blink. */
export interface CompiledBlink {
  readonly morph: string;
  /** Index into CompiledGraph.morphNames. */
  readonly morphSlot: number;
  readonly intervalMinS: number;
  readonly intervalMaxS: number;
  readonly closedS: number;
}

/** A compiled Animation Graph. */
export interface CompiledAnimationGraph extends CompiledGraph {
  /** The document it was compiled from. */
  readonly document: Readonly<AnimationGraphDocument>;
  readonly params: readonly CompiledParam[];
  /** Param name -> index. */
  readonly paramIndex: ReadonlyMap<string, number>;
  readonly paramNames: readonly string[];
  readonly layers: readonly CompiledLayer[];
  /** Duration (s) per clip index of `clipNames`. */
  readonly clipDurations: Float64Array;
  /** Events per clip index (null when the clip has none). */
  readonly events: readonly (CompiledClipEvents | null)[];
  readonly blink: CompiledBlink | null;
}
