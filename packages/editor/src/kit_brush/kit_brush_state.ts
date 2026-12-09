/**
 * The Kit brush's state per editor session (EDT-09, M11 contract §13.1): the chosen Kit Set, the
 * mode, the piece override, the rotation, the height layer, the hovered cell and the cells of the
 * last stroke. The tool, the panel and the test hook share it.
 *
 * @module
 */

import { type Signal, signal } from "@preact/signals";
import type { World } from "@toyart/core";
import type { KitCellKey, KitPieceKind } from "@toyart/procgen";
import { resolveRecipe } from "@toyart/procgen/generators";
import type { EditorSession } from "../session/editor_session.ts";
import type { KitPlane } from "./kit_cells.ts";

/**
 * Paint adds cells, erase removes them (Alt while painting erases too); `grass` paints the density
 * of a Grass Field instead (M21 §12.4, `grass_brush/`).
 */
export type KitBrushMode = "paint" | "erase" | "grass";

/** The brush settings and feedback of one session. */
export interface KitBrushState {
  /** The Kit Set painted with (a `kitPiece` Generator Preset name), or null before one is chosen. */
  readonly kit: Signal<string | null>;
  readonly mode: Signal<KitBrushMode>;
  /** `auto` uses the Kit Set's piece; a kind overrides it per cell. */
  readonly piece: Signal<"auto" | KitPieceKind>;
  /** Quarter turns 0..3 (`R` cycles). */
  readonly rotation: Signal<number>;
  /** Height layer of `xz` grids (`[` and `]`). */
  readonly layer: Signal<number>;
  /** The cell under the pointer, or null. */
  readonly hover: Signal<KitCellKey | null>;
  /** The cells the last stroke painted or erased, sorted by (y, z, x). */
  readonly lastCells: Signal<readonly KitCellKey[]>;
}

const states = new WeakMap<EditorSession, KitBrushState>();

/** The brush state of `session` (created on first use). */
export function kitBrushState(session: EditorSession): KitBrushState {
  let state = states.get(session);
  if (state === undefined) {
    state = {
      kit: signal<string | null>(null),
      mode: signal<KitBrushMode>("paint"),
      piece: signal<"auto" | KitPieceKind>("auto"),
      rotation: signal(0),
      layer: signal(0),
      hover: signal<KitCellKey | null>(null),
      lastCells: signal<readonly KitCellKey[]>([]),
    };
    states.set(session, state);
  }
  return state;
}

/** What `__toyart.editor.kitBrush()` returns (JSON). */
export interface KitBrushTestState {
  readonly kit: string | null;
  readonly mode: KitBrushMode;
  readonly layer: number;
  readonly plane: KitPlane;
  readonly lastCells: readonly KitCellKey[];
  /** The hovered cell, or null (lets tests map screen points to cells). */
  readonly hover: KitCellKey | null;
}

/** A snapshot of the brush for the test hook. */
export function kitBrushTestState(state: KitBrushState, plane: KitPlane): KitBrushTestState {
  return {
    kit: state.kit.peek(),
    mode: state.mode.peek(),
    layer: state.layer.peek(),
    plane,
    lastCells: state.lastCells.peek().map((cell) => ({ ...cell })),
    hover: state.hover.peek() === null ? null : { ...state.hover.peek()! },
  };
}

/** The Kit Sets the World knows: `kitPiece` Generator Presets by name (none without procgen). */
export function kitSetNames(world: World): readonly string[] {
  const has = world.registry.resources().some((resource) => resource.name === "recipes");
  if (!has) return [];
  return world.resource("recipes").list({ generator: "kitPiece" }).map((summary) => summary.name);
}

/** The Kit Set's resolved `cellSize` param, or 1 when it cannot be resolved. */
export function kitCellSize(world: World, kit: string): number {
  try {
    const resolved = resolveRecipe(world.resource("recipes"), world.resource("generators"), kit);
    const value = resolved.params.cellSize;
    if (typeof value === "number" && value > 0) return value;
  } catch {
    // An unknown Kit Set paints with the default cell size; render reports TAE7913.
  }
  return 1;
}
