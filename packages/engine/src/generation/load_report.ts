/**
 * The generation load report of a Level (M21 contract §18.1, PERF-14): how long meshes, Texture
 * Bakes, Toy Figures, Impostors and the pipeline warm-up took, and how well the Generation Cache
 * served them. Read through `__toyart.generation.loadReport()`.
 *
 * A {@link GenerationLoadRecorder} records one report per Level load of a browser Game: the Level
 * load starts it (`levelLoaded`), the Level warm-up (`level_prewarm.ts`) marks the end of each of
 * its steps, and the end of the warm-up finishes it. What each number is:
 *
 * - `meshesMs`: from the Level's content applied until `generation.whenIdle()` resolved (the
 *   Generators; Toy Figures generate in parallel).
 * - `figuresMs`: wall time any Toy Figure was being generated during the load
 *   (`toyFigureModels.busyMs`).
 * - `bakesMs`: `renderer.bakes.stats.totalMs` (counted from the Level's load by the bake runner;
 *   a load of the Level already shown counts the difference).
 * - `impostorsMs`: Impostor atlas baking during the load (`renderer.impostors.stats.bakedMs`);
 *   since M23 (§8.2) the misses bake after the first playable Frame, so a load counts only what
 *   ran before its warm-up finished.
 * - `warmUpMs`: the renderer's Pipeline Warm-up step. Since M23 (§8.3) split, when the renderer
 *   reports it, into `compileMs` (step 4, `scenePass.compileAsync`), `hiddenFramesMs` (step 5)
 *   and `presentMs` (the presented Frame and the GPU idle wait); each is part of `warmUpMs`.
 * - `totalMs`: from content applied to warm-up done.
 * - `cacheHits` / `cacheMisses`: lookups of the session Generation Cache during the load; `cache`
 *   is "off" while `game.generation.cache` is false, "warm" when ≥ 80 % hit, else "cold".
 * - `firstPlayableMs`: for the first Level, the Game's first playable Frame since the page started
 *   (`__toyart.state().firstPlayableMs`, null until that Frame, reported as 0 meanwhile); for a
 *   later Level, `totalMs` (it is playable once its warm-up is done).
 *
 * @module
 */

/** One Level load's generation timings and cache use. */
export interface GenerationLoadReport {
  readonly level: string;
  /** "warm" when at least 80 % of cache lookups hit; "off" when the cache is bypassed. */
  readonly cache: "cold" | "warm" | "off";
  readonly meshesMs: number;
  readonly bakesMs: number;
  readonly figuresMs: number;
  readonly impostorsMs: number;
  readonly warmUpMs: number;
  /** meshes + bakes + figures + Impostors + warm-up, wall time from content applied to warm-up done. */
  readonly totalMs: number;
  readonly cacheHits: number;
  readonly cacheMisses: number;
  readonly firstPlayableMs: number;
  /** Since M23 (§8.3): step 4, `scenePass.compileAsync`, ms. */
  readonly compileMs?: number;
  /** Since M23: step 5, the hidden warm-up Frames, ms. */
  readonly hiddenFramesMs?: number;
  /** Since M23: the presented Frame and the GPU idle wait, ms. */
  readonly presentMs?: number;
}

/** The split of a Pipeline Warm-up the renderer reports (M23 §8.3; `LevelWarmUpTimings`). */
export interface GenerationWarmUpSplit {
  readonly compileMs: number;
  readonly hiddenFramesMs: number;
  readonly presentMs: number;
}

/** Share of cache lookups that must hit for a load to count as "warm". */
export const WARM_CACHE_HIT_SHARE = 0.8;

/** The cache label of a load from its lookups (no lookups and a bypassed cache: "off"). */
export function loadCacheLabel(
  hits: number,
  misses: number,
  bypassed: boolean,
): GenerationLoadReport["cache"] {
  if (bypassed) return "off";
  const lookups = hits + misses;
  return lookups > 0 && hits / lookups >= WARM_CACHE_HIT_SHARE ? "warm" : "cold";
}

/** What a {@link GenerationLoadRecorder} reads; every counter is cumulative over the session. */
export interface GenerationLoadSources {
  /** Wall clock, ms. */
  now(): number;
  /** The loaded Level's name (or Asset ID). */
  level(): string;
  /** The session Generation Cache: on or off, and its lookup counters. */
  cache(): { readonly enabled: boolean; readonly hits: number; readonly misses: number };
  /** `renderer.bakes.stats.totalMs`: baking since the Level's load began. */
  bakesMs(): number;
  /** `renderer.impostors.stats.bakedMs`, cumulative. */
  impostorsMs(): number;
  /** `toyFigureModels.busyMs`, cumulative. */
  figuresMs(): number;
  /** The Game's first playable Frame since the page started, or null before it. */
  firstPlayableMs(): number | null;
}

/** The counters of a load at its start. */
interface LoadStart {
  readonly level: string;
  readonly at: number;
  readonly hits: number;
  readonly misses: number;
  readonly bakesMs: number;
  readonly impostorsMs: number;
  readonly figuresMs: number;
  meshesDoneAt: number | null;
  warmUpMs: number;
  /** The warm-up's split, summed over its runs; null when the renderer reported none. */
  split: { compileMs: number; hiddenFramesMs: number; presentMs: number } | null;
}

/** One load in progress, handed to the warm-up run that measures it. */
export type GenerationLoad = object;

/** A finished report before `firstPlayableMs` is known (first Level). */
type FinishedReport = Omit<GenerationLoadReport, "firstPlayableMs">;

/** Records the {@link GenerationLoadReport} of each Level load (see the module doc). */
export class GenerationLoadRecorder {
  readonly #sources: GenerationLoadSources;
  #load: LoadStart | null = null;
  #last: FinishedReport | null = null;
  #lastIsFirst = false;
  #loads = 0;

  constructor(sources: GenerationLoadSources) {
    this.#sources = sources;
  }

  /** A Level's content was applied: a new load starts (an unfinished one is dropped). */
  levelLoaded(): void {
    this.#load = this.#start();
  }

  /** The load in progress (the warm-up run that starts now measures it), or null. */
  current(): GenerationLoad | null {
    return this.#load;
  }

  #start(): LoadStart {
    const sources = this.#sources;
    const cache = sources.cache();
    return {
      level: sources.level(),
      at: sources.now(),
      hits: cache.hits,
      misses: cache.misses,
      bakesMs: sources.bakesMs(),
      impostorsMs: sources.impostorsMs(),
      figuresMs: sources.figuresMs(),
      meshesDoneAt: null,
      warmUpMs: 0,
      split: null,
    };
  }

  /** `generation.whenIdle()` resolved for `load`: its meshes are done. */
  meshesDone(load: GenerationLoad): void {
    const current = this.#current(load);
    if (current !== null && current.meshesDoneAt === null) {
      current.meshesDoneAt = this.#sources.now();
    }
  }

  /**
   * The Pipeline Warm-up step of `load` took `ms`; `split` is where that time went when the
   * renderer reported it (M23 §8.3).
   */
  warmedUp(load: GenerationLoad, ms: number, split?: GenerationWarmUpSplit | null): void {
    const current = this.#current(load);
    if (current === null) return;
    current.warmUpMs += ms;
    if (split === undefined || split === null) return;
    const sum = current.split ?? { compileMs: 0, hiddenFramesMs: 0, presentMs: 0 };
    sum.compileMs += split.compileMs;
    sum.hiddenFramesMs += split.hiddenFramesMs;
    sum.presentMs += split.presentMs;
    current.split = sum;
  }

  /** The warm-up of `load` finished: its report is complete (a superseded load is ignored). */
  finish(load: GenerationLoad): void {
    const current = this.#current(load);
    if (current === null) return;
    this.#load = null;
    this.#complete(current);
  }

  /** `load` when it is still the load in progress. */
  #current(load: GenerationLoad): LoadStart | null {
    return load === this.#load ? this.#load : null;
  }

  #complete(load: LoadStart): void {
    const sources = this.#sources;
    const at = sources.now();
    const cache = sources.cache();
    const hits = cache.hits - load.hits;
    const misses = cache.misses - load.misses;
    const bakesMs = sources.bakesMs();
    const sameLevel = this.#last !== null && this.#last.level === load.level;
    this.#last = {
      level: load.level,
      cache: loadCacheLabel(hits, misses, !cache.enabled),
      meshesMs: round((load.meshesDoneAt ?? at) - load.at),
      // The bake runner counts from the Level's load, so only a reload of the same Level adds up.
      bakesMs: round(sameLevel ? Math.max(0, bakesMs - load.bakesMs) : bakesMs),
      figuresMs: round(sources.figuresMs() - load.figuresMs),
      impostorsMs: round(sources.impostorsMs() - load.impostorsMs),
      warmUpMs: round(load.warmUpMs),
      totalMs: round(at - load.at),
      cacheHits: hits,
      cacheMisses: misses,
      ...(load.split === null ? {} : {
        compileMs: round(load.split.compileMs),
        hiddenFramesMs: round(load.split.hiddenFramesMs),
        presentMs: round(load.split.presentMs),
      }),
    };
    this.#lastIsFirst = this.#loads++ === 0;
  }

  /** The report of the last finished Level load, or null before one finished. */
  report(): GenerationLoadReport | null {
    const last = this.#last;
    if (last === null) return null;
    const firstPlayableMs = this.#lastIsFirst
      ? round(this.#sources.firstPlayableMs() ?? 0)
      : last.totalMs;
    return { ...last, firstPlayableMs };
  }
}

/** Whole milliseconds (the report is for logs and budgets, not for sub-ms timing). */
function round(ms: number): number {
  return Math.max(0, Math.round(ms));
}
