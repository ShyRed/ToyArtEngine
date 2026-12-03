/**
 * Applying one Edit Layer op to a Chunk's client-side layer (M13 §7.2, ADR 0089): `terrain` adds
 * its sparse millimetre deltas and paints its samples, `kitPiece` sets or clears one Kit Grid cell;
 * every op advances the layer's `lastSeq`, `opCount` and `version`. `place`, `remove` and `modify`
 * change Entities (M10, `edit_ops_apply.ts`) and only advance the counters here.
 *
 * Internal module.
 *
 * @module
 */

import type { ChunkKey } from "@toyart/world";
import type { EditOp, KitPieceEdit, TerrainEditDelta } from "../generated/protocol.g.ts";
import type { ChunkEditLayer, KitCellData } from "./edit_layer_store.ts";

/** The writable form of a {@link ChunkEditLayer}. */
export interface MutableEditLayer extends ChunkEditLayer {
  lastSeq: number;
  compactedThrough: number;
  opCount: number;
  heightDeltasMm: Int32Array | null;
  /** Samples per side of `heightDeltasMm` and the painted indices (0 before a terrain op). */
  samples: number;
  readonly paintedMaterials: Map<number, string>;
  readonly kitCells: Map<string, readonly KitCellData[]>;
  version: number;
}

/** A new, empty layer of a Chunk. */
export function emptyLayer(key: ChunkKey): MutableEditLayer {
  return {
    key: Object.freeze({ x: key.x, z: key.z }),
    lastSeq: 0,
    compactedThrough: 0,
    opCount: 0,
    heightDeltasMm: null,
    samples: 0,
    paintedMaterials: new Map(),
    kitCells: new Map(),
    version: 0,
  };
}

/** Clears a layer's ops (a `ChunkEdits` reset); its version increases. */
export function clearLayer(layer: MutableEditLayer, compactedThrough: number): void {
  layer.lastSeq = 0;
  layer.compactedThrough = compactedThrough;
  layer.opCount = 0;
  layer.heightDeltasMm = null;
  layer.samples = 0;
  layer.paintedMaterials.clear();
  layer.kitCells.clear();
  layer.version++;
}

/** The Kit Grid key of a Kit Piece edit: "kit|cellMm|layerMm". */
export function kitGridKey(
  edit: Pick<KitPieceEdit, "kit" | "cellSizeMm" | "layerHeightMm">,
): string {
  return `${edit.kit}|${edit.cellSizeMm}|${edit.layerHeightMm}`;
}

/** Applies one op (already checked for its sequence) to the layer. */
export function applyLayerOp(layer: MutableEditLayer, op: EditOp): void {
  if (op.kind === "terrain" && op.terrain !== null) applyTerrain(layer, op.terrain);
  if (op.kind === "kitPiece" && op.kitPiece !== null) applyKitPiece(layer, op.kitPiece);
  if (op.seq > layer.lastSeq) layer.lastSeq = op.seq;
  layer.opCount++;
  layer.version++;
}

function applyTerrain(layer: MutableEditLayer, delta: TerrainEditDelta): void {
  const count = delta.samples * delta.samples;
  if (layer.samples !== delta.samples) {
    // A layer has one resolution; a different one starts over (never sent by the server).
    layer.samples = delta.samples;
    layer.heightDeltasMm = null;
    layer.paintedMaterials.clear();
  }
  if (delta.heightIndices.length > 0) {
    const sums = layer.heightDeltasMm ?? new Int32Array(count);
    layer.heightDeltasMm = sums;
    const n = Math.min(delta.heightIndices.length, delta.heightDeltasMm.length);
    for (let i = 0; i < n; i++) {
      const index = delta.heightIndices[i];
      if (index >= 0 && index < count) sums[index] += delta.heightDeltasMm[i];
    }
  }
  if (delta.material !== "") {
    for (const index of delta.materialIndices) {
      if (index >= 0 && index < count) layer.paintedMaterials.set(index, delta.material);
    }
  }
}

/** Orders cells by (y, z, x). */
function compareCells(a: KitCellData, b: KitCellData): number {
  return a.y - b.y || a.z - b.z || a.x - b.x;
}

function applyKitPiece(layer: MutableEditLayer, edit: KitPieceEdit): void {
  const key = kitGridKey(edit);
  const cells = [...(layer.kitCells.get(key) ?? [])];
  const index = cells.findIndex((cell) =>
    cell.x === edit.x && cell.y === edit.y && cell.z === edit.z
  );
  if (index >= 0) cells.splice(index, 1);
  if (!edit.remove) {
    const cell: KitCellData = Object.freeze({
      x: edit.x,
      y: edit.y,
      z: edit.z,
      piece: edit.piece,
      rotation: edit.rotation,
    });
    let at = cells.length;
    while (at > 0 && compareCells(cells[at - 1], cell) > 0) at--;
    cells.splice(at, 0, cell);
  }
  if (cells.length === 0) layer.kitCells.delete(key);
  else layer.kitCells.set(key, Object.freeze(cells));
}
