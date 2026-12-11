/**
 * Build Mode snapping (M16 contract §14), pure: Prefabs snap to `gridM` on x and z; Kit Pieces snap
 * to their Kit Set's cell grid (a local Kit Grid's frame offline, the Chunk's cells online), and
 * Build Place requests carry millimetres and millidegrees.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import { CHUNK_SIZE_M, type ChunkKey } from "@toyart/world";

/** A Kit Piece cell in a grid frame. */
export interface KitCell {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A Kit Piece cell in a Chunk (the `EditKitPiece` addressing). */
export interface ChunkKitCell extends KitCell {
  readonly chunk: ChunkKey;
}

/** The Kit Set grid a Kit Piece entry snaps to. */
export interface KitGridFrame {
  /** World Position of the grid's origin (its Entity's position; 0 online). */
  readonly origin: Readonly<Vec3>;
  readonly cellSize: number;
  readonly layerHeight: number;
}

/** Kit Grid defaults when no Kit Grid of the Kit Set exists yet (the Component's defaults). */
export const DEFAULT_KIT_FRAME: KitGridFrame = /* @__PURE__ */ Object.freeze({
  origin: Object.freeze({ x: 0, y: 0, z: 0 }),
  cellSize: 1,
  layerHeight: 0.5,
});

/** Rounds x and z to multiples of `gridM` (y stays). */
export function snapToGrid(point: Readonly<Vec3>, gridM: number): Vec3 {
  if (!(gridM > 0)) return { x: point.x, y: point.y, z: point.z };
  return {
    x: Math.round(point.x / gridM) * gridM,
    y: point.y,
    z: Math.round(point.z / gridM) * gridM,
  };
}

/** The cell under `point` in `frame` (x, z by floor; the layer by rounding, never below 0). */
export function kitCellOf(point: Readonly<Vec3>, frame: KitGridFrame): KitCell {
  return {
    x: Math.floor((point.x - frame.origin.x) / frame.cellSize),
    y: Math.max(0, Math.round((point.y - frame.origin.y) / frame.layerHeight)),
    z: Math.floor((point.z - frame.origin.z) / frame.cellSize),
  };
}

/** The World Position of a cell's base centre in `frame`. */
export function kitCellCenter(cell: KitCell, frame: KitGridFrame): Vec3 {
  return {
    x: frame.origin.x + (cell.x + 0.5) * frame.cellSize,
    y: frame.origin.y + cell.y * frame.layerHeight,
    z: frame.origin.z + (cell.z + 0.5) * frame.cellSize,
  };
}

/** The Chunk and the cell inside it for a World Position (Open World edits). */
export function chunkKitCellOf(point: Readonly<Vec3>, frame: KitGridFrame): ChunkKitCell {
  const chunk = {
    x: Math.floor(point.x / CHUNK_SIZE_M),
    z: Math.floor(point.z / CHUNK_SIZE_M),
  };
  const local = kitCellOf({
    x: point.x - chunk.x * CHUNK_SIZE_M,
    y: point.y,
    z: point.z - chunk.z * CHUNK_SIZE_M,
  }, { ...frame, origin: DEFAULT_KIT_FRAME.origin });
  return { chunk, ...local };
}

/** Metres to whole millimetres (Build Place requests). */
export function toMillimetres(metres: number): number {
  return Math.round(metres * 1000);
}

/** Quarter turns (any integer) to millidegrees in [0, 360000). */
export function quarterTurnsToMillidegrees(turns: number): number {
  return (((turns % 4) + 4) % 4) * 90000;
}
