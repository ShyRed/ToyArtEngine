/**
 * `SpatialIndex` (WLD-13, M10 contract §7.2): Entities by position on a uniform horizontal grid of
 * cells (default {@link DEFAULT_SPATIAL_CELL_SIZE_M} m, TUNED) and by Chunk. `near` answers radius
 * queries (exact 3D distance, nearest first), `inChunk` lists the Entities of one Chunk.
 *
 * Moving an Entity inside its cell and Chunk writes three numbers; moving it to a cell or Chunk
 * seen before reuses that bucket, so a steady World allocates nothing (empty buckets are kept and
 * pruned only when there are many). Grids are keyed by small integer coordinates (x, then z), never
 * by packed ids, which would be boxed numbers. Cells cover x and z; y only counts for the distance.
 *
 * @module
 */

import type { EntityId, Vec3 } from "@toyart/core";
import {
  CHUNK_KEY_LIMIT,
  CHUNK_SIZE_M,
  type ChunkKey,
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

/** |cell coordinate| stays below this (2^29; farther cells clamp), so coordinates stay small ints. */
const CELL_LIMIT = 536_870_912;
/** |x| and |z| below this (m) have a Chunk Key (`chunkKeyOf` throws TAE7501 beyond). */
const MAX_COORDINATE_M = CHUNK_KEY_LIMIT * CHUNK_SIZE_M - CHUNK_SIZE_M;
/** 2^26: the multiplier of a packed Chunk Key id (as `chunkKeyId`). */
const CHUNK_PACK = 67_108_864;
/** Empty buckets kept for reuse beyond this many (plus 4 per Entity) are pruned. */
const MIN_KEPT_EMPTY_BUCKETS = 64;

/**
 * One indexed Entity (exposed read-only as {@link SpatialEntry}). Its position lives in the
 * index's typed array at `index`: storing fractional numbers into object fields can box them.
 */
class Slot implements SpatialEntry {
  cellX = 0;
  cellZ = 0;
  chunkX = 0;
  chunkZ = 0;

  constructor(readonly entity: EntityId, public index: number) {}

  /** The packed Chunk Key, computed on read (`chunkKeyId`). */
  get chunkId(): number {
    return (this.chunkX + CHUNK_KEY_LIMIT) * CHUNK_PACK + (this.chunkZ + CHUNK_KEY_LIMIT);
  }
}

/**
 * The Entities of one cell or Chunk. The array never shrinks: `count` says how many entries are
 * live, so filling it again after it emptied allocates nothing.
 */
class Bucket {
  readonly items: EntityId[] = [];
  count = 0;

  add(entity: EntityId): void {
    if (this.count < this.items.length) this.items[this.count] = entity;
    else this.items.push(entity);
    this.count += 1;
  }

  /** Swap-removes `entity`; false when it is not here. */
  remove(entity: EntityId): boolean {
    for (let i = 0; i < this.count; i++) {
      if (this.items[i] !== entity) continue;
      this.count -= 1;
      this.items[i] = this.items[this.count];
      return true;
    }
    return false;
  }
}

/** Buckets by integer (x, z): rows by x, then by z. */
class Grid {
  readonly rows = new Map<number, Map<number, Bucket>>();
  /** Buckets with no Entity (kept for reuse). */
  empty = 0;

  get(x: number, z: number): Bucket | undefined {
    return this.rows.get(x)?.get(z);
  }

  add(x: number, z: number, entity: EntityId): void {
    let row = this.rows.get(x);
    if (row === undefined) {
      row = new Map();
      this.rows.set(x, row);
    }
    let bucket = row.get(z);
    if (bucket === undefined) {
      bucket = new Bucket();
      row.set(z, bucket);
    } else if (bucket.count === 0) {
      this.empty -= 1;
    }
    bucket.add(entity);
  }

  remove(x: number, z: number, entity: EntityId): void {
    const bucket = this.get(x, z);
    if (bucket !== undefined && bucket.remove(entity) && bucket.count === 0) this.empty += 1;
  }

  /** Drops the empty buckets (and empty rows). */
  prune(): void {
    for (const [x, row] of [...this.rows]) {
      for (const [z, bucket] of [...row]) if (bucket.count === 0) row.delete(z);
      if (row.size === 0) this.rows.delete(x);
    }
    this.empty = 0;
  }

  clear(): void {
    this.rows.clear();
    this.empty = 0;
  }
}

/** Entities by cell and by Chunk. */
export class SpatialIndex {
  /** The cell edge length, m. */
  readonly cellSize: number;
  readonly #slots = new Map<EntityId, Slot>();
  readonly #slotList: Slot[] = [];
  readonly #cells = new Grid();
  readonly #chunks = new Grid();
  readonly #chunkKey: MutableChunkKey = { x: 0, z: 0 };
  /** x, y, z per slot index. */
  #positions = new Float64Array(0);
  /** Squared distance per slot index during a `near` query. */
  #distances = new Float64Array(0);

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

  /** The Entity's entry (a live read-only view: it follows later moves), or undefined. */
  get(entity: EntityId): SpatialEntry | undefined {
    return this.#slots.get(entity);
  }

  /**
   * Inserts the Entity or moves it to `position` (a World Position). TAE7501 for a non-finite or
   * out-of-range position (the Chunk Key range).
   */
  set(entity: EntityId, position: Readonly<Vec3>): void {
    // The coordinates are computed inline: passing a fractional number to a call that is not
    // inlined boxes it, and this runs for every indexed Entity every Tick (the alloc gate).
    const x = position.x;
    const z = position.z;
    if (!(Math.abs(x) < MAX_COORDINATE_M && Math.abs(z) < MAX_COORDINATE_M)) {
      chunkKeyOf(position, this.#chunkKey); // throws TAE7501 with the value
    }
    const chunk = this.#chunkKey;
    chunk.x = Math.floor(x / CHUNK_SIZE_M) + 0;
    chunk.z = Math.floor(z / CHUNK_SIZE_M) + 0;
    let cellX = Math.floor(x / this.cellSize) + 0;
    let cellZ = Math.floor(z / this.cellSize) + 0;
    if (cellX >= CELL_LIMIT) cellX = CELL_LIMIT - 1;
    else if (cellX <= -CELL_LIMIT) cellX = -CELL_LIMIT + 1;
    if (cellZ >= CELL_LIMIT) cellZ = CELL_LIMIT - 1;
    else if (cellZ <= -CELL_LIMIT) cellZ = -CELL_LIMIT + 1;
    let slot = this.#slots.get(entity);
    if (slot === undefined) {
      slot = new Slot(entity, this.#slotList.length);
      this.#slots.set(entity, slot);
      this.#slotList.push(slot);
      this.#reserve(this.#slotList.length);
      this.#cells.add(cellX, cellZ, entity);
      this.#chunks.add(chunk.x, chunk.z, entity);
    } else {
      if (slot.cellX !== cellX || slot.cellZ !== cellZ) {
        this.#cells.remove(slot.cellX, slot.cellZ, entity);
        this.#cells.add(cellX, cellZ, entity);
      }
      if (slot.chunkX !== chunk.x || slot.chunkZ !== chunk.z) {
        this.#chunks.remove(slot.chunkX, slot.chunkZ, entity);
        this.#chunks.add(chunk.x, chunk.z, entity);
      }
      this.#pruneWhenMany();
    }
    slot.cellX = cellX;
    slot.cellZ = cellZ;
    slot.chunkX = chunk.x;
    slot.chunkZ = chunk.z;
    const at = slot.index * 3;
    this.#positions[at] = x;
    this.#positions[at + 1] = position.y;
    this.#positions[at + 2] = z;
  }

  /** Removes the Entity (nothing when it is not indexed). */
  delete(entity: EntityId): void {
    const slot = this.#slots.get(entity);
    if (slot === undefined) return;
    this.#slots.delete(entity);
    const last = this.#slotList.pop()!;
    if (last !== slot) {
      this.#positions.copyWithin(slot.index * 3, last.index * 3, last.index * 3 + 3);
      last.index = slot.index;
      this.#slotList[slot.index] = last;
    }
    this.#cells.remove(slot.cellX, slot.cellZ, entity);
    this.#chunks.remove(slot.chunkX, slot.chunkZ, entity);
    this.#pruneWhenMany();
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
  }

  /** The Entities whose position is in the Chunk `key`, into `out` (cleared first; unordered). */
  inChunk(key: ChunkKey, out: EntityId[] = []): EntityId[] {
    out.length = 0;
    const bucket = this.#chunks.get(key.x, key.z);
    if (bucket !== undefined) {
      for (let i = 0; i < bucket.count; i++) out.push(bucket.items[i]);
    }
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
    if ((maxX - minX + 1) * (maxZ - minZ + 1) > this.#slotList.length) {
      // Fewer Entities than cells to look at: check every Entity.
      for (const slot of this.#slotList) this.#consider(slot, position, radiusSq, out);
    } else {
      for (let cx = minX; cx <= maxX; cx++) {
        const row = this.#cells.rows.get(cx);
        if (row === undefined) continue;
        for (let cz = minZ; cz <= maxZ; cz++) {
          const bucket = row.get(cz);
          if (bucket === undefined) continue;
          for (let i = 0; i < bucket.count; i++) {
            this.#consider(this.#slots.get(bucket.items[i])!, position, radiusSq, out);
          }
        }
      }
    }
    this.#sortByDistance(out);
    return out;
  }

  #consider(slot: Slot, position: Readonly<Vec3>, radiusSq: number, out: EntityId[]): void {
    const at = slot.index * 3;
    const dx = this.#positions[at] - position.x;
    const dy = this.#positions[at + 1] - position.y;
    const dz = this.#positions[at + 2] - position.z;
    const distanceSq = dx * dx + dy * dy + dz * dz;
    if (distanceSq > radiusSq) return;
    this.#distances[slot.index] = distanceSq;
    out.push(slot.entity);
  }

  /** Insertion sort by the slots' `distanceSq` (results are short; no allocation). */
  #sortByDistance(out: EntityId[]): void {
    for (let i = 1; i < out.length; i++) {
      const entity = out[i];
      const distanceSq = this.#distanceOf(entity);
      let j = i - 1;
      while (j >= 0 && this.#distanceOf(out[j]) > distanceSq) {
        out[j + 1] = out[j];
        j--;
      }
      out[j + 1] = entity;
    }
  }

  #distanceOf(entity: EntityId): number {
    return this.#distances[this.#slots.get(entity)!.index];
  }

  /** Grows the typed arrays to hold `count` slots (doubling). */
  #reserve(count: number): void {
    if (this.#distances.length >= count) return;
    const capacity = Math.max(count, this.#distances.length * 2, 16);
    const positions = new Float64Array(capacity * 3);
    positions.set(this.#positions);
    this.#positions = positions;
    this.#distances = new Float64Array(capacity);
  }

  #cellCoordinate(value: number): number {
    const cell = Math.floor(value / this.cellSize);
    if (cell >= CELL_LIMIT) return CELL_LIMIT - 1;
    if (cell <= -CELL_LIMIT) return -CELL_LIMIT + 1;
    return cell + 0;
  }

  #pruneWhenMany(): void {
    const limit = MIN_KEPT_EMPTY_BUCKETS + 4 * this.#slotList.length;
    if (this.#cells.empty > limit) this.#cells.prune();
    if (this.#chunks.empty > limit) this.#chunks.prune();
  }
}
