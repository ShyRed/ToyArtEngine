/**
 * The grass brush mode's state per editor session (REN-38; M21 contract §12.4), shared by the
 * Kit brush and the Terrain brush: paint or erase, the radius and the strength, and the field
 * and point under the pointer.
 *
 * @module
 */

import { type Signal, signal } from "@preact/signals";

/** Paint grows grass, erase removes it (Alt while painting erases too). */
export type GrassBrushMode = "paint" | "erase";

/** Radius range, m. */
export const GRASS_BRUSH_RADIUS = { min: 0.25, max: 16, default: 1.5 } as const;

/** Strength range: the density change at the brush centre per dab, 0–1. */
export const GRASS_BRUSH_STRENGTH = { min: 0.05, max: 1, default: 0.5 } as const;

/**
 * The id of the question the first stroke asks without a Grass Field under the brush (the
 * confirm dialog's title carries it, so tests and docs can name it).
 */
export const GRASS_CREATE_FIELD = "editor.grass.createField";

/** The settings and feedback of one session's grass brush. */
export interface GrassBrushState {
  readonly mode: Signal<GrassBrushMode>;
  readonly radius: Signal<number>;
  readonly strength: Signal<number>;
  /** Stable ID of the field under the pointer, or null. */
  readonly hoverField: Signal<string | null>;
  /** The World point under the pointer on the brush's ground, or null. */
  readonly hover: Signal<{ readonly x: number; readonly y: number; readonly z: number } | null>;
}

const states = new WeakMap<object, GrassBrushState>();

/** The grass brush state of `session` (created on first use). */
export function grassBrushState(session: object): GrassBrushState {
  let state = states.get(session);
  if (state === undefined) {
    state = {
      mode: signal<GrassBrushMode>("paint"),
      radius: signal<number>(GRASS_BRUSH_RADIUS.default),
      strength: signal<number>(GRASS_BRUSH_STRENGTH.default),
      hoverField: signal<string | null>(null),
      hover: signal(null),
    };
    states.set(session, state);
  }
  return state;
}
