/**
 * Animation Graph documents (`animationGraph` v1, ANI-05/06/13, M04 §13.2): params, layers, states,
 * blend spaces, transitions, clip events and procedural blink.
 *
 * @module
 */

import type { DocumentEnvelope } from "@toyart/assets";

/** An Animation Graph document. */
export interface AnimationGraphDocument extends DocumentEnvelope {
  readonly type: "animationGraph";
  readonly formatVersion: 1;
  /** "anim.<name>". */
  readonly id: string;
  readonly doc?: string;
  /** The mesh Asset whose clips, bones and morphs the graph uses (a dependency). */
  readonly model: string;
  readonly params: Readonly<Record<string, GraphParam>>;
  /** 1..4 layers. */
  readonly layers: readonly GraphLayer[];
  readonly events?: readonly GraphEvent[];
  readonly blink?: GraphBlink;
}

/** A graph parameter: a number, a boolean or a trigger, optionally sourced from a Component value. */
export type GraphParam =
  | {
    /** A number param (the default kind). */
    readonly kind?: "number";
    /** Value when no source sets it. */
    readonly default?: number;
    /** Component value path the animator reads every Tick, e.g. "characterState.velocity". */
    readonly source?: string;
    /** How a vector source becomes a number: its value, length, length in XZ, or one axis. */
    readonly measure?: "value" | "length" | "lengthXZ" | "x" | "y" | "z";
  }
  | {
    /** A boolean param. */
    readonly kind: "boolean";
    /** Value when no source sets it. */
    readonly default?: boolean;
    /** Component value path the animator reads every Tick, e.g. "characterState.grounded". */
    readonly source?: string;
    /** For an enum source: true while the source equals this member (e.g. "air"). */
    readonly equals?: string;
  }
  | { readonly kind: "trigger" };

/** One layer of states. */
export interface GraphLayer {
  readonly name: string;
  /** Default override. */
  readonly blend?: "override" | "additive";
  /** Constant 0..1 or a number param name; default 1. */
  readonly weight?: number | string;
  /** Bone names (with descendants); absent = whole skeleton. */
  readonly mask?: readonly string[];
  readonly entry: string;
  readonly states: Readonly<Record<string, GraphState>>;
  readonly transitions?: readonly GraphTransition[];
}

/** A state: one clip, a 1D blend or a 2D blend. */
export type GraphState =
  | { readonly clip: string; readonly loop?: boolean; readonly speed?: number }
  | {
    readonly blend1d: { readonly param: string; readonly points: readonly Blend1dPoint[] };
    readonly loop?: boolean;
    readonly speed?: number;
  }
  | {
    readonly blend2d: {
      readonly x: string;
      readonly y: string;
      readonly points: readonly Blend2dPoint[];
    };
    readonly loop?: boolean;
    readonly speed?: number;
  };

/** One point of a 1D blend space. */
export interface Blend1dPoint {
  readonly clip: string;
  readonly at: number;
  /**
   * Movement speed (param units, usually m/s) at which this clip's feet do not slide. When set, the
   * clip plays at rate clamp(blendSpeed / nativeSpeed, 0.5, 1.6); absent = rate 1. blendSpeed is the
   * param value (blend1d) or the length of (x, y) (blend2d). > 0.
   */
  readonly nativeSpeed?: number;
}

/** One point of a 2D blend space. */
export interface Blend2dPoint {
  readonly clip: string;
  readonly at: readonly [number, number];
  readonly nativeSpeed?: number;
}

/** An ordered transition between states. */
export interface GraphTransition {
  /** State name or "*". */
  readonly from: string;
  readonly to: string;
  /** All must hold: [param, op, value]; op "==" "!=" "<" "<=" ">" ">="; a trigger param is written [name, "==", true]. */
  readonly when?: readonly (readonly [
    string,
    "==" | "!=" | "<" | "<=" | ">" | ">=",
    number | boolean,
  ])[];
  /** Also requires phase >= 1 of a non-looping state (or one full cycle of a looping state). */
  readonly atEnd?: boolean;
  /** Default 0.15. */
  readonly fadeS?: number;
}

/** A clip-time event. */
export interface GraphEvent {
  readonly clip: string;
  readonly timeS: number;
  /** camelCase: "footstep". */
  readonly name: string;
}

/** Procedural blink on a morph target. */
export interface GraphBlink {
  /** "eyes-closed". */
  readonly morph: string;
  /** Default [2, 6] (principles §9.4). */
  readonly intervalS: readonly [number, number];
  /** Default 0.12. */
  readonly closedS: number;
}
