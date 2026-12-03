/**
 * The `criticalData` Resource (M12 contract §11.1, §11.2): {@link CriticalChunkStore} holds the
 * applied Critical Data of a realtime client's Room, {@link CriticalDataView} is the Resource value
 * every World has. Offline the view is empty; the `net` Plugin attaches it to its client's store
 * while it is set up.
 *
 * Lookups by Chunk use nested number maps, so `get`, `failure` and `heightAt` allocate nothing.
 *
 * @module
 */

import {
  type CriticalChunk,
  type CriticalDataStore,
  defineResource,
  findOutput,
  terrainHeightAt,
} from "@toyart/core";

/** A Chunk coordinate pair. */
type ChunkRef = { readonly x: number; readonly z: number };

/** A {@link CriticalDataStore} that can also list its Chunks (`RealtimeClient.critical`). */
export interface CriticalDataSource extends CriticalDataStore {
  /** Every applied Chunk (in no particular order). */
  chunks(): Iterable<CriticalChunk>;
}

/** A Chunk's latest failure. */
export interface CriticalFailure {
  readonly code: string;
  readonly message: string;
  /** The revision the server reported with it. */
  readonly revision: number;
}

/** Values by Chunk x, then z. */
class ChunkMap<T> {
  readonly #rows = new Map<number, Map<number, T>>();

  get(x: number, z: number): T | undefined {
    return this.#rows.get(x)?.get(z);
  }

  set(x: number, z: number, value: T): void {
    let row = this.#rows.get(x);
    if (row === undefined) {
      row = new Map();
      this.#rows.set(x, row);
    }
    row.set(z, value);
  }

  delete(x: number, z: number): void {
    this.#rows.get(x)?.delete(z);
  }

  clear(): void {
    this.#rows.clear();
  }

  *values(): IterableIterator<T> {
    for (const row of this.#rows.values()) yield* row.values();
  }
}

/** The applied Critical Data of one realtime client (written by its `RealtimeCritical`). */
export class CriticalChunkStore implements CriticalDataSource {
  readonly #chunks = new ChunkMap<CriticalChunk>();
  readonly #failures = new ChunkMap<CriticalFailure>();
  #revision = 0;

  /** Bumps on every applied CriticalData, CriticalUnavailable or clear. */
  get revision(): number {
    return this.#revision;
  }

  /** The applied Critical Data of a Chunk. */
  get(chunk: ChunkRef): CriticalChunk | undefined {
    return this.#chunks.get(chunk.x, chunk.z);
  }

  /** The latest failure for a Chunk, cleared by the next CriticalData. */
  failure(chunk: ChunkRef): CriticalFailure | undefined {
    return this.#failures.get(chunk.x, chunk.z);
  }

  /** Chunk-local bilinear height (metres) of the first terrain output; undefined without one. */
  heightAt(chunk: ChunkRef, localX: number, localZ: number): number | undefined {
    const data = this.#chunks.get(chunk.x, chunk.z);
    if (data === undefined) return undefined;
    const terrain = findOutput(data, "terrain");
    return terrain === undefined ? undefined : terrainHeightAt(terrain.data, localX, localZ);
  }

  /** Every applied Chunk (in no particular order). */
  chunks(): IterableIterator<CriticalChunk> {
    return this.#chunks.values();
  }

  /** The revision applied for a Chunk (0 when none). */
  appliedRevision(x: number, z: number): number {
    return this.#chunks.get(x, z)?.revision ?? 0;
  }

  /** Applies a decoded Chunk and clears its failure. */
  apply(chunk: CriticalChunk): void {
    this.#chunks.set(chunk.chunk.x, chunk.chunk.z, chunk);
    this.#failures.delete(chunk.chunk.x, chunk.chunk.z);
    this.#revision++;
  }

  /** Forgets one Chunk's data and failure (M13 §7.2: a released Chunk left the LRU). */
  delete(x: number, z: number): void {
    if (this.#chunks.get(x, z) === undefined && this.#failures.get(x, z) === undefined) return;
    this.#chunks.delete(x, z);
    this.#failures.delete(x, z);
    this.#revision++;
  }

  /** Records a failure for a Chunk (its applied data, if any, stays). */
  fail(x: number, z: number, failure: CriticalFailure): void {
    this.#failures.set(x, z, Object.freeze({ ...failure }));
    this.#revision++;
  }

  /** Forgets every Chunk and failure (Room left, Level change). */
  clear(): void {
    this.#chunks.clear();
    this.#failures.clear();
    this.#revision++;
  }
}

/** The Resource value: delegates to an attached store, or is empty. */
export class CriticalDataView implements CriticalDataSource {
  #source: CriticalDataSource | null = null;
  #offset = 0;

  /** Bumps on every change of the attached store, and on attach and detach. */
  get revision(): number {
    return this.#offset + (this.#source?.revision ?? 0);
  }

  /** The store this view reads (null offline). */
  get source(): CriticalDataSource | null {
    return this.#source;
  }

  /** Reads `source` from now on (null: empty); the revision still increases. */
  attach(source: CriticalDataSource | null): void {
    if (source === this.#source) return;
    const next = this.revision + 1;
    this.#source = source;
    this.#offset = next - (source?.revision ?? 0);
  }

  /** The applied Critical Data of a Chunk. */
  get(chunk: ChunkRef): CriticalChunk | undefined {
    return this.#source?.get(chunk);
  }

  /** The latest failure for a Chunk. */
  failure(chunk: ChunkRef): { readonly code: string; readonly message: string } | undefined {
    return this.#source?.failure(chunk);
  }

  /** Chunk-local height of the first terrain output, or undefined. */
  heightAt(chunk: ChunkRef, localX: number, localZ: number): number | undefined {
    return this.#source?.heightAt(chunk, localX, localZ);
  }

  /** Every applied Chunk. */
  chunks(): Iterable<CriticalChunk> {
    return this.#source?.chunks() ?? [];
  }
}

/** Resource "criticalData": the decoded Critical Data of the Room's Level (empty offline). */
export const CriticalDataResource = defineResource("criticalData", {
  doc:
    "The decoded Critical Data of the Room's Level by Chunk (terrain, layout, placements, Game outputs); empty offline, cleared on Room leave and Level change.",
  create: (): CriticalDataStore => new CriticalDataView(),
});
