/**
 * Component `kitGrid` (EDT-09, PROC-06; M11 contract §9.5, ADR 0080): the painted cells of one
 * Kit Set on one plane. Auto-tiling is derived from the cells, never stored.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";
import { KIT_PIECE_KINDS } from "./kit_piece_kinds.ts";

/** Lowest and highest cell coordinate on every axis (TAE7913 outside). */
export const KIT_CELL_MIN = -4096;
/** Highest cell coordinate on every axis. */
export const KIT_CELL_MAX = 4095;
/** Most cells one Kit Grid may hold. */
export const KIT_GRID_MAX_CELLS = 65536;

/**
 * `name.value` of the runtime collider Entities the engine keeps for each Kit Grid (M11 §12.4).
 * Render skips them as avoid shapes: the Kit Grid's cells already are (§11.6).
 */
export const KIT_GRID_COLLIDER_NAME = "kitGrid collider";

/** The painted cells of one Kit Set on one plane in the Entity's local frame. */
export const KitGrid = defineComponent("kitGrid", {
  doc: "Painted Kit Pieces of one Kit Set on one plane; auto-tiling is derived from the cells.",
  version: 1,
  fields: {
    kit: field.string({ default: "", doc: "Kit Set name (a kitPiece Generator Preset)." }),
    plane: field.enum(["xz", "xy"], {
      default: "xz",
      doc: "Paint plane: xz for top-down and 3D Levels, xy at a depth layer for side-scrollers.",
    }),
    cellSize: field.number({ default: 1, min: 0.25, max: 8, unit: "m", doc: "Grid cell size." }),
    layerHeight: field.number({
      default: 0.5,
      min: 0.1,
      max: 8,
      unit: "m",
      doc: "Height step between y layers (xz only).",
    }),
    seed: field.integer({
      default: 0,
      min: 0,
      max: 4294967295,
      doc: "Variant seed of the cells.",
    }),
    cells: field.list(
      field.object({
        x: field.integer({ default: 0, min: KIT_CELL_MIN, max: KIT_CELL_MAX }),
        y: field.integer({ default: 0, min: KIT_CELL_MIN, max: KIT_CELL_MAX }),
        z: field.integer({ default: 0, min: KIT_CELL_MIN, max: KIT_CELL_MAX }),
        piece: field.enum(["auto", ...KIT_PIECE_KINDS], {
          default: "auto",
          doc: "auto uses the Kit Set's piece.",
        }),
        rotation: field.integer({
          default: 0,
          min: 0,
          max: 3,
          doc: "Quarter turns about the plane normal (none tiling and ramp, stair, roof).",
        }),
      }),
      { maxLength: KIT_GRID_MAX_CELLS, doc: "Occupied cells, sorted by (y, z, x), unique." },
    ),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    kitGrid: ComponentData<typeof KitGrid>;
  }
}
