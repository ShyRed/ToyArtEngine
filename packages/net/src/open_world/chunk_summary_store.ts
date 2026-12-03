/**
 * The `chunkSummaries` store (M13 §7.2): the low-detail terrain of each Chunk in the low-detail ring
 * (a 17 × 17 `TerrainField` from `ChunkSummary`, edits already applied by the server), with its
 * revision and edit seq.
 *
 * The realtime client's `chunks.summaries` is the store `RealtimeChunks` writes; the Resource value
 * of every World is a {@link ChunkSummaryView}, which the `net` Plugin points at its client's store
 * while it is set up (empty offline). Lookups allocate nothing.
 *
 * @module
 */

import { defineResource, type TerrainField } from "@toyart/core";
import { type ChunkKey, chunkKeyId } from "@toyart/world";

/** One Chunk Summary. */
export interface ChunkSummaryData {
  readonly key: ChunkKey;
  /** The Chunk's Critical Data revision. */
  readonly revision: number;
  /** The Chunk's last edit seq included in the terrain. */
  readonly editSeq: number;
  /** 17 samples per side (every 4th sample of the full terrain). */
  readonly terrain: TerrainField;
}

/** Low-detail Chunk terrains by Chunk Key (Resource `chunkSummaries`). */
export class ChunkSummaryStore {
  readonly #summaries = new Map<number, ChunkSummaryData>();
  #version = 0;

  /** The Chunk's summary, or null. */
  get(key: ChunkKey): ChunkSummaryData | null {
    return this.#summaries.get(chunkKeyId(key)) ?? null;
  }

  /** Every summary, written into out (cleared first) and returned. */
  chunks(out: ChunkSummaryData[] = []): ChunkSummaryData[] {
    out.length = 0;
    for (const summary of this.#summaries.values()) out.push(summary);
    return out;
  }

  /** Increments whenever a summary is added, replaced or removed. */
  get version(): number {
    return this.#version;
  }

  /**
   * Internal (`RealtimeChunks`): stores a summary unless the stored one is newer (a higher
   * revision, or the same revision with a higher edit seq). Returns true when stored.
   */
  set(summary: ChunkSummaryData): boolean {
    const id = chunkKeyId(summary.key);
    const old = this.#summaries.get(id);
    if (
      old !== undefined &&
      (old.revision > summary.revision ||
        (old.revision === summary.revision && old.editSeq > summary.editSeq))
    ) return false;
    this.#summaries.set(id, summary);
    this.#version++;
    return true;
  }

  /** Internal: forgets one Chunk's summary. */
  delete(key: ChunkKey): void {
    if (this.#summaries.delete(chunkKeyId(key))) this.#version++;
  }

  /** Internal: forgets every summary (Room left or changed). */
  clear(): void {
    if (this.#summaries.size === 0) return;
    this.#summaries.clear();
    this.#version++;
  }
}

/** The Resource value: reads an attached store, or is empty. */
export class ChunkSummaryView extends ChunkSummaryStore {
  #source: ChunkSummaryStore | null = null;
  #offset = 0;

  /** Reads `source` from now on (null: empty); the version still increases. */
  attach(source: ChunkSummaryStore | null): void {
    if (source === this.#source) return;
    const next = this.version + 1;
    this.#source = source;
    this.#offset = next - (source?.version ?? 0);
  }

  /** The store this view reads (null offline). */
  get source(): ChunkSummaryStore | null {
    return this.#source;
  }

  override get(key: ChunkKey): ChunkSummaryData | null {
    return this.#source?.get(key) ?? null;
  }

  override chunks(out: ChunkSummaryData[] = []): ChunkSummaryData[] {
    if (this.#source === null) {
      out.length = 0;
      return out;
    }
    return this.#source.chunks(out);
  }

  override get version(): number {
    return this.#offset + (this.#source?.version ?? 0);
  }

  override set(): boolean {
    return false; // read-only: RealtimeChunks writes the client's store
  }
}

/** Resource "chunkSummaries": the low-detail Chunk terrains of the Open World Room (empty offline). */
export const ChunkSummariesResource = defineResource("chunkSummaries", {
  doc:
    "Open World low-detail Chunk terrains (17 × 17 Chunk Summaries with edits applied) by Chunk Key, with revision and edit seq; empty offline and outside Open World Rooms.",
  create: (): ChunkSummaryStore => new ChunkSummaryView(),
});
