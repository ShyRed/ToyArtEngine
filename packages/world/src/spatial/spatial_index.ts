/**
 * `SpatialIndex` (WLD-13, M10 contract §7.2): Entities by position on a uniform horizontal grid of
 * cells (default {@link DEFAULT_SPATIAL_CELL_SIZE_M} m, TUNED) and by Chunk. `near` answers radius
 * queries (exact 3D distance, nearest first), `inChunk` lists the Entities of one Chunk.
 *
 * Moving an Entity inside its cell and Chunk writes three numbers; moving it to a cell seen
 * before reuses that cell's list, so a steady World allocates nothing (empty lists are kept and
 * pruned only when there are many). Cells cover x and z; y only counts for the distance.
 *
 * @module
 */

import type { EntityId, Vec3 } from "@toyart/core";
import {
  type ChunkKey,
  chunkKeyId,
  chunkKeyOf,
  type MutableChunkKey,
} from "../chunks/chunk_key.ts";

/** TUNED: the default cell edge length of a {@link SpatialIndex}, m. */
export const DEFAULT_SPATIAL_CELL_SIZE_M = 8;

/** One indexed Entity: its id and the packed Chunk Key (`chunkKeyId`) of its position. */
export interface SpatialEntry {
  readonly entity: EntityId;
  readonly chunkId: number;
}

/** |cell coordinate| stays below this (2^26): the packed cell id is a safe integer. */
const CELL_LIMIT = 67_108_864;
/** 2^27: the multiplier of the packed cell id. */
const CELL_PACK = 134_217_728;
/** Empty cell and Chunk lists kept for reuse beyond this many (plus 4 per Entity) are pruned. */
const MIN_KEPT_EMPTY_LISTS = 64;

interface Slot {
  entity: EntityId;
  chunkId: number;
  cellId: number;
  x: number;
  y: number;
  z: number;
  /** Position in the dense slot list. */
  index: number;
  /** Squared distance of the running `near` query. */
  distanceSq: number;
}

/** Entities by cell and by Chunk. */
export class SpatialIndex {
  /** The cell edge length, m. */
  readonly cellSize: number;
  readonly #slots = new Map<EntityId, Slot>();
  readonly #slotList: Slot[] = [];
  readonly #cells = new Map<number, EntityId[]>();
  readonly #chunks = new Map<number, EntityId[]>();
  readonly #chunkKey: MutableChunkKey = { x: 0, z: 0 };
  #emptyLists = 0;

  /** `cellSize` must be a positive finite number (RangeError otherwise). */
  constructor(options: { readonly cellSize?: number } = {}) {
    const cellSize = options.cellSize ?? DEFAULT_SPATIAL_CELL_SIZE_M;
    if (!Number.isFinite(cellSize) || cellSize <= 0) {
      throw new RangeError(
        `SpatialIndex cellSize must be a positive number of metres, not ${cellSize}`,
      );
    }
    this.cellSize = cellSize;
  }

  /** Number of indexed Entities. */
  get size(): number {
    return this.#slotList.length;
  }

  /** True when the Entity is indexed. */
  has(entity: EntityId): boolean {
    return this.#slots.has(entity);
  }

  /** The Entity's entry, or undefined when it is not indexed. */
  get(entity: EntityId): SpatialEntry | undefined {
    return this.#slots.get(entity);
  }

  /**
   * Inserts the Entity or moves it to `position` (a World Position). TAE7501 for a non-finite or
   * out-of-range position (the Chunk Key range).
   */
  set(entity: EntityId, position: Readonly<Vec3>): void {
    const chunkId = chunkKeyId(chunkKeyOf(position, this.#chunkKey));
    const cellId = this.#cellIdOf(position.x, position.z);
    let slot = this.#slots.get(entity);
    if (slot === undefined) {
      slot = {
        entity,
        chunkId,
        cellId,
        x: position.x,
        y: position.y,
        z: position.z,
        index: this.#slotList.length,
        distanceSq: 0,
      };
      this.#slots.set(entity, slot);
      this.#slotList.push(slot);
      this.#addTo(this.#cells, cellId, entity);
      this.#addTo(this.#chunks, chunkId, entity);
      return;
    }
    slot.x = position.x;
    slot.y = position.y;
    slot.z = position.z;
    if (slot.cellId !== cellId) {
      this.#removeFrom(this.#cells, slot.cellId, entity);
      this.#addTo(this.#cells, cellId, entity);
      slot.cellId = cellId;
    }
    if (slot.chunkId !== chunkId) {
      this.#removeFrom(this.#chunks, slot.chunkId, entity);
      this.#addTo(this.#chunks, chunkId, entity);
      slot.chunkId = chunkId;
    }
  }

  /** Removes the Entity (nothing when it is not indexed). */
  delete(entity: EntityId): void {
    const slot = this.#slots.get(entity);
    if (slot === undefined) return;
    this.#slots.delete(entity);
    const last = this.#slotList.pop()!;
    if (last !== slot) {
      last.index = slot.index;
      this.#slotList[slot.index] = last;
    }
    this.#removeFrom(this.#cells, slot.cellId, entity);
    this.#removeFrom(this.#chunks, slot.chunkId, entity);
  }

  /** Removes every Entity for which `keep` returns false (allocation-free; the order is not fixed). */
  retainWhere(keep: (entity: EntityId) => boolean): void {
    for (let i = this.#slotList.length - 1; i >= 0; i--) {
      const slot = this.#slotList[i];
      if (slot !== undefined && !keep(slot.entity)) this.delete(slot.entity);
    }
  }

  /** Removes every Entity. */
  clear(): void {
    this.#slots.clear();
    this.#slotList.length = 0;
    this.#cells.clear();
    this.#chunks.clear();
    this.#emptyLists = 0;
  }

  /** The Entities whose position is in the Chunk `key`, into `out` (cleared first; unordered). */
  inChunk(key: ChunkKey, out: EntityId[] = []): EntityId[] {
    out.length = 0;
    const list = this.#chunks.get(chunkKeyId(key));
    if (list !== undefined) { for (let i = 0; i < list.length; i++) out.push(list[i]); }
    return out;
  }

  /**
   * The Entities within `radius` m of `position` (exact distance, the boundary included), nearest
   * first, into `out` (cleared first). Equal distances keep no particular order.
   */
  near(position: Readonly<Vec3>, radius: number, out: EntityId[] = []): EntityId[] {
    out.length = 0;
    if (!(radius >= 0) || this.#slotList.length === 0) return out;
    const radiusSq = radius * radius;
    const minX = this.#cellCoordinate(position.x - radius);
    const maxX = this.#cellCoordinate(position.x + radius);
    const minZ = this.#cellCoordinate(position.z - radius);
    const maxZ = this.#cellCoordinate(position.z + radius);
    const cellCount = (maxX - minX + 1) * (maxZ - minZ + 1);
    if (cellCount > this.#cells.size) {
      for (const slot of this.#slotList) this.#consider(slot, position, radiusSq, out);
    } else {
      for (let cx = minX; cx <= maxX; cx++) {
        for (let cz = minZ; cz <= maxZ; cz++) {
          const list = this.#cells.get(packCell(cx, cz));
          if (list === undefined) continue;
          for (let i = 0; i < list.length; i++) {
            this.#consider(this.#slots.get(list[i])!, position, radiusSq, out);
          }
        }
      }
    }
    this.#sortByDistance(out);
    return out;
  }

  #consider(slot: Slot, position: Readonly<Vec3>, radiusSq: number, out: EntityId[]): void {
    const dx = slot.x - position.x;
    const dy = slot.y - position.y;
    const dz = slot.z - position.z;
    const distanceSq = dx * dx + dy * dy + dz * dz;
    if (distanceSq > radiusSq) return;
    slot.distanceSq = distanceSq;
    out.push(slot.entity);
  }

  /** Insertion sort by the slots' `distanceSq` (results are short; no allocation). */
  #sortByDistance(out: EntityId[]): void {
    for (let i = 1; i < out.length; i++) {
      const entity = out[i];
      const distanceSq = this.#slots.get(entity)!.distanceSq;
      let j = i - 1;
      while (j >= 0 && this.#slots.get(out[j])!.distanceSq > distanceSq) {
        out[j + 1] = out[j];
        j--;
      }
      out[j + 1] = entity;
    }
  }

  #cellCoordinate(value: number): number {
    const cell = Math.floor(value / this.cellSize);
    if (cell >= CELL_LIMIT) return CELL_LIMIT - 1;
    if (cell <= -CELL_LIMIT) return -CELL_LIMIT + 1;
    return cell + 0;
  }

  #cellIdOf(x: number, z: number): number {
    return packCell(this.#cellCoordinate(x), this.#cellCoordinate(z));
  }

  #addTo(map: Map<number, EntityId[]>, key: number, entity: EntityId): void {
    const list = map.get(key);
    if (list === undefined) {
      map.set(key, [entity]);
      return;
    }
    if (list.length === 0) this.#emptyLists -= 1;
    list.push(entity);
  }

  /**
   * Swap-removes `entity` from the list of `key`. An emptied list stays for reuse (moving between
   * known cells and Chunks allocates nothing) until there are many.
   */
  #removeFrom(map: Map<number, EntityId[]>, key: number, entity: EntityId): void {
    const list = map.get(key);
    if (list === undefined) return;
    const index = list.indexOf(entity);
    if (index < 0) return;
    list[index] = list[list.length - 1];
    list.length -= 1;
    if (list.length > 0) return;
    this.#emptyLists += 1;
    if (this.#emptyLists > MIN_KEPT_EMPTY_LISTS + 4 * this.#slotList.length) this.#prune();
  }

  #prune(): void {
    for (const map of [this.#cells, this.#chunks]) {
      for (const [key, list] of [...map]) {
        if (list.length === 0) map.delete(key);
      }
    }
    this.#emptyLists = 0;
  }
}

/** One safe integer per cell: (x + 2^26) * 2^27 + (z + 2^26). */
function packCell(x: number, z: number): number {
  return (x + CELL_LIMIT) * CELL_PACK + (z + CELL_LIMIT);
}
