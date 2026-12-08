/**
 * The Terrain brush's state per editor session (EDT-10, M13 contract §16.1): the mode, the radius,
 * the strength of each mode group, the paint material, the terrain point under the pointer, the
 * TAE9613 notice and the problems of failed brushes. The tool, the panel and the Problems list
 * share it.
 *
 * @module
 */

import { type Signal, signal } from "@preact/signals";
import type { Vec3 } from "@toyart/core";
import type { TerrainBrushInput } from "../open_world_seam.ts";
import type { EditorProblem } from "../problems/problems.ts";

/** A brush mode (protocol `TerrainBrushMode`). */
export type TerrainBrushMode = TerrainBrushInput["mode"];

/** The modes in panel order. */
export const TERRAIN_BRUSH_MODES: readonly TerrainBrushMode[] = [
  "raise",
  "lower",
  "smooth",
  "flatten",
  "paint",
];

/** Radius range, m (§16.1). */
export const TERRAIN_BRUSH_RADIUS = { min: 1, max: 32, default: 4 } as const;

/** raise/lower strength range: height change at the centre per application, m (§16.1). */
export const TERRAIN_BRUSH_HEIGHT_STRENGTH = { min: 0.05, max: 2, default: 0.25 } as const;

/** smooth/flatten strength range: percent of the way to the target per application (§16.1). */
export const TERRAIN_BRUSH_PERCENT_STRENGTH = { min: 5, max: 100, default: 50 } as const;

/** The brush settings and feedback of one session. */
export interface TerrainBrushState {
  readonly mode: Signal<TerrainBrushMode>;
  /**
   * True while the brush is in `grass` mode (M21 §12.4): it paints a Level's Grass Field density
   * (`grass_brush/`) instead of sending terrain brushes; `mode` keeps the terrain mode to return to.
   */
  readonly grass: Signal<boolean>;
  /** Radius, m (1..32). */
  readonly radius: Signal<number>;
  /** raise/lower strength, m (0.05..2). */
  readonly heightStrength: Signal<number>;
  /** smooth/flatten strength, percent (5..100). */
  readonly percentStrength: Signal<number>;
  /** paint material name ("" before one is chosen). */
  readonly material: Signal<string>;
  /** The terrain point under the pointer (World Position), or null. */
  readonly hover: Signal<Readonly<Vec3> | null>;
  /** TAE9613's text once the brush found no Room or no terrain, else null. */
  readonly notice: Signal<string | null>;
  /** Problems of brushes the server refused (one per code), cleared by the next success. */
  readonly problems: Signal<readonly EditorProblem[]>;
  /** Brushes sent since the session started. */
  readonly applied: Signal<number>;
}

const states = new WeakMap<object, TerrainBrushState>();

/** The brush state of `session` (created on first use). */
export function terrainBrushState(session: object): TerrainBrushState {
  let state = states.get(session);
  if (state === undefined) {
    state = {
      mode: signal<TerrainBrushMode>("raise"),
      grass: signal(false),
      radius: signal<number>(TERRAIN_BRUSH_RADIUS.default),
      heightStrength: signal<number>(TERRAIN_BRUSH_HEIGHT_STRENGTH.default),
      percentStrength: signal<number>(TERRAIN_BRUSH_PERCENT_STRENGTH.default),
      material: signal(""),
      hover: signal<Readonly<Vec3> | null>(null),
      notice: signal<string | null>(null),
      problems: signal<readonly EditorProblem[]>([]),
      applied: signal(0),
    };
    states.set(session, state);
  }
  return state;
}

/** `value` clamped to `range` (NaN becomes the default). */
export function clampTo(
  value: number,
  range: { readonly min: number; readonly max: number; readonly default: number },
): number {
  if (!Number.isFinite(value)) return range.default;
  return Math.min(range.max, Math.max(range.min, value));
}

/** True for the modes whose strength is a height (raise, lower). */
export function usesHeightStrength(mode: TerrainBrushMode): boolean {
  return mode === "raise" || mode === "lower";
}

/**
 * The brush the state describes at `center`. `target` is the flatten height (the height under
 * the cursor when the drag started); paint sends the chosen material.
 */
export function brushInput(
  state: TerrainBrushState,
  center: Readonly<Vec3>,
  target: number,
): TerrainBrushInput {
  const mode = state.mode.peek();
  const radius = clampTo(state.radius.peek(), TERRAIN_BRUSH_RADIUS);
  const strength = usesHeightStrength(mode)
    ? clampTo(state.heightStrength.peek(), TERRAIN_BRUSH_HEIGHT_STRENGTH)
    : mode === "paint"
    ? 0
    : clampTo(state.percentStrength.peek(), TERRAIN_BRUSH_PERCENT_STRENGTH) / 100;
  const brush: TerrainBrushInput = {
    mode,
    center: { x: center.x, y: center.y, z: center.z },
    radius,
    strength,
  };
  if (mode === "flatten") return { ...brush, target };
  if (mode === "paint") return { ...brush, material: state.material.peek() };
  return brush;
}

/** Records a refused brush as a Problem (replacing an earlier one with the same code). */
export function reportBrushProblem(state: TerrainBrushState, code: string, message: string): void {
  const problem: EditorProblem = { code, severity: "warning", message };
  state.problems.value = [
    ...state.problems.peek().filter((known) => known.code !== code),
    problem,
  ];
}

/** Clears the brush problems after a brush the server applied. */
export function clearBrushProblems(state: TerrainBrushState): void {
  if (state.problems.peek().length > 0) state.problems.value = [];
}
