/**
 * The `editLayers` store (M13 §7.2, WLD-11, ADR 0089): each Open World Chunk's Edit Layer as the
 * client applied it, in sequence order: summed terrain deltas, painted materials and Kit Grid cells.
 * The engine builds edited terrain and Kit Pieces from it; ops are applied in `net.receive` by
 * `edit_ops_apply.ts` and `chunk_edits_apply.ts` (sequence checks) through `edit_layer_ops.ts`.
 *
 * The realtime client's `chunks.editLayers` is the store; the Resource value of every World is an
 * {@link EditLayerView}, which the `net` Plugin points at its client's store while it is set up.
 *
 * @module
 */

import { defineResource, type TerrainField } from "@toyart/core";
import { type ChunkKey, chunkKeyId } from "@toyart/world";
import type { EditOp } from "../generated/protocol.g.ts";
import { applyLayerOp, clearLayer, emptyLayer, type MutableEditLayer } from "./edit_layer_ops.ts";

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

/** The cached edited terrain of a Chunk. */
interface EditedTerrain {
  readonly source: TerrainField;
  readonly layerVersion: number;
  readonly result: TerrainField;
}

/** Edit Layers by Chunk Key (Resource `editLayers`). */
export class EditLayerStore {
  readonly #layers = new Map<number, MutableEditLayer>();
  readonly #edited = new Map<number, EditedTerrain>();
  #version = 0;

  /** The Chunk's layer, or null when it has none. */
  get(key: ChunkKey): ChunkEditLayer | null {
    return this.#layers.get(chunkKeyId(key)) ?? null;
  }

  /**
   * The Chunk's terrain with its edits applied (heights + deltas / 1000 m, painted materials, new
   * material names appended); the input itself when the layer has no terrain edits or another
   * sample count. Cached per (terrain object, layer version), so a new Critical Data revision or
   * a new op recomputes it.
   */
  editedTerrain(key: ChunkKey, terrain: TerrainField): TerrainField {
    const id = chunkKeyId(key);
    const layer = this.#layers.get(id);
    if (
      layer === undefined || layer.samples !== terrain.samples ||
      (layer.heightDeltasMm === null && layer.paintedMaterials.size === 0)
    ) return terrain;
    const cached = this.#edited.get(id);
    if (
      cached !== undefined && cached.source === terrain && cached.layerVersion === layer.version
    ) {
      return cached.result;
    }
    const result = applyEdits(terrain, layer);
    this.#edited.set(id, { source: terrain, layerVersion: layer.version, result });
    return result;
  }

  /** Every layer, written into out (cleared first) and returned. */
  chunks(out: ChunkEditLayer[] = []): ChunkEditLayer[] {
    out.length = 0;
    for (const layer of this.#layers.values()) out.push(layer);
    return out;
  }

  /** Increments whenever any layer changes, is added or removed. */
  get version(): number {
    return this.#version;
  }

  /** Internal: the Chunk's writable layer, created empty when missing. */
  ensure(key: ChunkKey): MutableEditLayer {
    const id = chunkKeyId(key);
    let layer = this.#layers.get(id);
    if (layer === undefined) {
      layer = emptyLayer(key);
      this.#layers.set(id, layer);
      this.#version++;
    }
    return layer;
  }

  /** Internal: applies one op (its sequence already checked) to its Chunk's layer. */
  apply(op: EditOp): void {
    applyLayerOp(this.ensure({ x: op.chunkX, z: op.chunkZ }), op);
    this.#version++;
  }

  /** Internal: clears the Chunk's layer for a `ChunkEdits` reset. */
  reset(key: ChunkKey, compactedThrough: number): void {
    clearLayer(this.ensure(key), compactedThrough);
    this.#version++;
  }

  /** Internal: records the last seq and compaction point a `ChunkEdits` reply reported. */
  markSynced(key: ChunkKey, lastSeq: number, compactedThrough: number): void {
    const layer = this.ensure(key);
    if (lastSeq > layer.lastSeq) layer.lastSeq = lastSeq;
    layer.compactedThrough = compactedThrough;
    this.#version++;
  }

  /** Internal: forgets one Chunk's layer. */
  delete(key: ChunkKey): void {
    const id = chunkKeyId(key);
    this.#edited.delete(id);
    if (this.#layers.delete(id)) this.#version++;
  }

  /** Internal: forgets every layer (Room left or changed, a full M10 EditOps). */
  clear(): void {
    this.#edited.clear();
    if (this.#layers.size === 0) return;
    this.#layers.clear();
    this.#version++;
  }
}

/** A new terrain: heights plus the summed deltas, the painted materials. */
function applyEdits(terrain: TerrainField, layer: MutableEditLayer): TerrainField {
  const heights = terrain.heights.slice();
  const deltas = layer.heightDeltasMm;
  if (deltas !== null) {
    for (let i = 0; i < heights.length; i++) heights[i] += deltas[i] / 1000;
  }
  const materials = terrain.materials.slice();
  const names = [...terrain.materialNames];
  for (const [index, name] of layer.paintedMaterials) {
    let material = names.indexOf(name);
    if (material < 0 && names.length < 256) material = names.push(name) - 1;
    if (material >= 0 && index < materials.length) materials[index] = material;
  }
  return Object.freeze({
    samples: terrain.samples,
    heights,
    materials,
    materialNames: Object.freeze(names),
  });
}

/** The Resource value: reads an attached store, or is empty. */
export class EditLayerView extends EditLayerStore {
  #source: EditLayerStore | null = null;
  #offset = 0;

  /** Reads `source` from now on (null: empty); the version still increases. */
  attach(source: EditLayerStore | null): void {
    if (source === this.#source) return;
    const next = this.version + 1;
    this.#source = source;
    this.#offset = next - (source?.version ?? 0);
  }

  /** The store this view reads (null offline). */
  get source(): EditLayerStore | null {
    return this.#source;
  }

  override get(key: ChunkKey): ChunkEditLayer | null {
    return this.#source?.get(key) ?? null;
  }

  override editedTerrain(key: ChunkKey, terrain: TerrainField): TerrainField {
    return this.#source?.editedTerrain(key, terrain) ?? terrain;
  }

  override chunks(out: ChunkEditLayer[] = []): ChunkEditLayer[] {
    if (this.#source === null) {
      out.length = 0;
      return out;
    }
    return this.#source.chunks(out);
  }

  override get version(): number {
    return this.#offset + (this.#source?.version ?? 0);
  }
}

/** Resource "editLayers": the Open World Chunks' applied Edit Layers (empty offline). */
export const EditLayersResource = defineResource("editLayers", {
  doc:
    "Each Open World Chunk's applied Edit Layer (terrain deltas, painted materials, Kit Grid cells, last seq) by Chunk Key; empty offline.",
  create: (): EditLayerStore => new EditLayerView(),
});
