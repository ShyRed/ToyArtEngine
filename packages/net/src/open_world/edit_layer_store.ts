/**
 * The `editLayers` store (M13 §7.2, WLD-11, ADR 0089): each Open World Chunk's Edit Layer as the
 * client applied it, in sequence order: summed terrain deltas, painted materials and Kit Grid cells.
 * The engine builds edited terrain and Kit Pieces from it; ops are applied by `edit_ops_apply.ts`.
 *
 * M13 seed: the public types; stream C implements the bodies.
 *
 * @module
 */

import type { TerrainField } from "@toyart/core";
import type { ChunkKey } from "@toyart/world";

/** One Kit Grid cell of a Chunk's Edit Layer. */
export interface KitCellData {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** "auto" or a Kit Piece kind. */
  readonly piece: string;
  /** Quarter turns 0..3. */
  readonly rotation: number;
}

/** One Chunk's applied Edit Layer. */
export interface ChunkEditLayer {
  readonly key: ChunkKey;
  readonly lastSeq: number;
  readonly compactedThrough: number;
  readonly opCount: number;
  /** Sum of terrain deltas per sample, mm (65² Int32Array), or null without terrain ops. */
  readonly heightDeltasMm: Int32Array | null;
  /** Painted material name per sample index. */
  readonly paintedMaterials: ReadonlyMap<number, string>;
  /** Kit Grid cells per (kit, cell size, layer height) key "kit|cellMm|layerMm", sorted (y, z, x). */
  readonly kitCells: ReadonlyMap<string, readonly KitCellData[]>;
  /** Increments on every applied op or reset. */
  readonly version: number;
}

/** Edit Layers by Chunk Key (Resource `editLayers`). */
export class EditLayerStore {
  /** The Chunk's layer, or null when it has none. */
  get(key: ChunkKey): ChunkEditLayer | null {
    void key;
    throw new Error("M13: not implemented");
  }

  /** The Chunk's terrain with its edits applied; cached per (critical revision, layer version). */
  editedTerrain(key: ChunkKey, terrain: TerrainField): TerrainField {
    void key;
    void terrain;
    throw new Error("M13: not implemented");
  }

  /** Every layer, written into out (cleared first) and returned. */
  chunks(out: ChunkEditLayer[] = []): ChunkEditLayer[] {
    void out;
    throw new Error("M13: not implemented");
  }
}
