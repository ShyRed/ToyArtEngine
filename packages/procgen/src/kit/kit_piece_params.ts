/**
 * The params of `kitPiece@1` (PROC-06; M11 contract §9.2) as a field schema and as plain data.
 *
 * @module
 */

import { field } from "@toyart/core";
import {
  KIT_PIECE_KINDS,
  KIT_TILINGS,
  type KitPieceKind,
  type KitTiling,
} from "./kit_piece_kinds.ts";

/** Wall openings. */
export const KIT_OPENINGS = ["none", "door", "window"] as const;

/** One wall opening kind. */
export type KitOpening = typeof KIT_OPENINGS[number];

/** The field schema of `kitPiece@1`. */
export const KIT_PIECE_PARAMS = {
  piece: field.enum(KIT_PIECE_KINDS, { default: "floor", doc: "Kit Piece kind." }),
  tiling: field.enum(KIT_TILINGS, {
    default: "area",
    doc: "How the Kit Set auto-tiles; read by the auto-tiler, not by the mesh.",
  }),
  sides: field.integer({
    default: 0,
    min: 0,
    max: 15,
    doc: "Sides mask (N 1, E 2, S 4, W 8): area = neighbour present, line = connection.",
  }),
  opening: field.enum(KIT_OPENINGS, { default: "none", doc: "Walls only: a door or window." }),
  cellSize: field.number({ default: 1, min: 0.5, max: 4, unit: "m", doc: "Grid cell size." }),
  height: field.number({ default: 0.2, min: 0.05, max: 4, unit: "m", doc: "Piece height." }),
  thickness: field.number({
    default: 0.25,
    min: 0.05,
    max: 1,
    unit: "m",
    doc: "Wall thickness, fence post width.",
  }),
  bevel: field.number({ default: 0.05, min: 0, max: 0.2, unit: "m", doc: "Edge radius." }),
  variant: field.integer({ default: 0, min: 0, max: 3, doc: "Small seeded shape variation." }),
  mainSlot: field.string({ default: "pebble-blue-gray", doc: "Palette Slot of the body." }),
  trimSlot: field.string({ default: "wood", doc: "Palette Slot of frames, posts and borders." }),
  family: field.string({ default: "clay", doc: "Material Family of the piece." }),
} as const;

/** Resolved `kitPiece@1` params. */
export interface KitPieceParams {
  readonly piece: KitPieceKind;
  readonly tiling: KitTiling;
  readonly sides: number;
  readonly opening: KitOpening;
  readonly cellSize: number;
  readonly height: number;
  readonly thickness: number;
  readonly bevel: number;
  readonly variant: number;
  readonly mainSlot: string;
  readonly trimSlot: string;
  readonly family: string;
}
