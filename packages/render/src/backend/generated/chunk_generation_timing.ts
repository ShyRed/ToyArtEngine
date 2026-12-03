/**
 * Generation timing of the Open World's Chunks (M13 §8.6, PERF-10): the worker time of each
 * Chunk's Recipe Entity jobs (Entities with `criticalInput`), recorded by `RecipeContent` from the
 * Generation Pool's `onTimed` and read by `game.openWorld.stats()` and the Chunk list.
 *
 * - A Chunk's time is the sum of the last finished job of each of its Recipe Entities (one per
 *   Chunk in the sample Recipe; a Game may split a Chunk into several).
 * - `jobs`, `lastMs` and `maxMs` count every Chunk job; `p95Ms` is the 95th percentile of the last
 *   {@link CHUNK_TIMING_WINDOW} jobs; `warmMaxMs` leaves out each Recipe's first job on a worker
 *   (the JIT and lazily built tables), which is the number to hold against the 8 ms target.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";

/** Jobs the p95 looks back over. */
export const CHUNK_TIMING_WINDOW = 64;

/** The totals of `game.openWorld.stats().generation`. */
export interface ChunkGenerationTotals {
  readonly jobs: number;
  readonly lastMs: number;
  readonly maxMs: number;
  readonly p95Ms: number;
  readonly warmMaxMs: number;
}

/** The jobs of one Chunk: the last job time of each Recipe Entity and their sum, ms. */
interface ChunkJobs {
  readonly byEntity: Map<EntityId, number>;
  total: number;
}

/** One World's Chunk generation timing (see the module doc). */
export class ChunkGenerationTiming {
  /** Per Chunk (`x * 0x200000 + z`). */
  readonly #chunks = new Map<number, ChunkJobs>();
  readonly #window = new Float64Array(CHUNK_TIMING_WINDOW);
  readonly #sorted = new Float64Array(CHUNK_TIMING_WINDOW);
  #jobs = 0;
  #lastMs = 0;
  #maxMs = 0;
  #warmMaxMs = 0;

  /** Records one finished job of `entity`, a Recipe Entity of Chunk (x, z). */
  record(chunkX: number, chunkZ: number, entity: EntityId, ms: number, warm: boolean): void {
    const key = chunkX * 0x200000 + chunkZ;
    let chunk = this.#chunks.get(key);
    if (chunk === undefined) this.#chunks.set(key, chunk = { byEntity: new Map(), total: 0 });
    chunk.total += ms - (chunk.byEntity.get(entity) ?? 0);
    chunk.byEntity.set(entity, ms);
    this.#window[this.#jobs % CHUNK_TIMING_WINDOW] = ms;
    this.#jobs++;
    this.#lastMs = ms;
    if (ms > this.#maxMs) this.#maxMs = ms;
    if (warm && ms > this.#warmMaxMs) this.#warmMaxMs = ms;
  }

  /** Forgets a removed Recipe Entity of Chunk (x, z). */
  forget(chunkX: number, chunkZ: number, entity: EntityId): void {
    const key = chunkX * 0x200000 + chunkZ;
    const chunk = this.#chunks.get(key);
    const ms = chunk?.byEntity.get(entity);
    if (chunk === undefined || ms === undefined) return;
    chunk.byEntity.delete(entity);
    chunk.total -= ms;
    if (chunk.byEntity.size === 0) this.#chunks.delete(key);
  }

  /**
   * The Chunk's generation time in ms (its Recipe Entities' last jobs), null before any. Allocates
   * nothing (the streaming step reads it for every Chunk each Frame).
   */
  chunkMs(chunkX: number, chunkZ: number): number | null {
    return this.#chunks.get(chunkX * 0x200000 + chunkZ)?.total ?? null;
  }

  /** The totals (a new object). */
  totals(): ChunkGenerationTotals {
    return {
      jobs: this.#jobs,
      lastMs: this.#lastMs,
      maxMs: this.#maxMs,
      p95Ms: this.#p95(),
      warmMaxMs: this.#warmMaxMs,
    };
  }

  #p95(): number {
    const count = Math.min(this.#jobs, CHUNK_TIMING_WINDOW);
    if (count === 0) return 0;
    const sorted = this.#sorted.subarray(0, count);
    sorted.set(this.#window.subarray(0, count));
    sorted.sort();
    return sorted[Math.min(count - 1, Math.ceil(count * 0.95) - 1)];
  }
}

const timings = new WeakMap<World, ChunkGenerationTiming>();

/** The World's Chunk generation timing, created on first use. */
export function chunkGenerationTimingOf(world: World): ChunkGenerationTiming {
  let timing = timings.get(world);
  if (timing === undefined) timings.set(world, timing = new ChunkGenerationTiming());
  return timing;
}
