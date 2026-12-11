/**
 * Renderer prewarm after Level loads (M03 contract §11.4): every Level load marks a prewarm as
 * pending; the next rendered Frame (the browser's `engine.overlay` System, postRender) starts
 * `renderer.prewarm()`, so the scene pass compiles the render objects `render.sync` just created
 * and renders once off screen inside the recompile-guard exemption. Level loads stay synchronous
 * at the Tick boundary; nothing here is awaited by them. Runs never overlap: a Level loaded while a
 * prewarm runs starts its own when that one finishes (once a Frame was rendered after the load),
 * so an older run's renderer prewarm cannot reopen the deferred Texture Bakes during a newer run.
 *
 * Browser `start()` waits for the first Level's prewarm ({@link LevelPrewarm.idle}), so automation
 * reports `ready` only once the first Level is compiled and later measurements (e2e recompile
 * counters) never see its warm-up builds. Headless Games never attach a renderer: every call is a
 * no-op.
 *
 * Since M21 (§9.1) the prewarm runs in Loading Phases the loading Screen can show: `baking`
 * (Texture Bakes and Impostor atlases from the Generation Cache; since M23 §8.2 the misses of both
 * bake after the first playable Frame, not here) and `warmingUp` (the Pipeline Warm-up, whose
 * compile, hidden Frames and present the renderer times for the load report, §8.3). The attached run
 * reports each phase as it enters it ({@link LevelPrewarm.phase}); {@link createLevelWarmUpRun}
 * fills the phases with the §9.1 steps and, given a {@link GenerationLoadRecorder}, times them
 * for the Level's load report (§18.1). {@link createLoadingSource} feeds the phases to the loading
 * Screen after Level loads that follow `start()`.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, isToyArtError } from "@toyart/core";
import type { LoadProgress } from "@toyart/assets";
import type { LoadingProgress } from "@toyart/ui";
import type { GenerationLoadRecorder, GenerationWarmUpSplit } from "./generation/load_report.ts";

/** Longest wait of {@link LevelPrewarm.idle} for the Frame that starts a pending prewarm (ms). */
export const FIRST_FRAME_WAIT_MS = 2_000;

/** A progress phase of the loading Screen while a Level prewarms (M21 §9.1). */
export type GameLoadingPhase = "baking" | "warmingUp";

/** The String Table key of each loading phase (`loading.baking`, `loading.warmingUp`). */
export const GAME_LOADING_PHASE_KEYS: Readonly<Record<GameLoadingPhase, string>> = {
  baking: "engine.loading.baking",
  warmingUp: "engine.loading.warmingUp",
};

/** One prewarm run; it calls `enter` when it enters each phase, in order. */
export type LevelPrewarmRun = (enter: (phase: GameLoadingPhase) => void) => Promise<void>;

/** What the Level warm-up run waits for, in the §9.1 order. */
export interface LevelWarmUpSteps {
  /** Phase `baking`, step 1: Generators settle (`generation.whenIdle()`). */
  readonly generationIdle: () => Promise<void>;
  /** Phase `baking`, step 1: Toy Figures are generated (`toyFigureModels.whenIdle()`). */
  readonly figuresIdle?: () => Promise<void>;
  /**
   * Phase `baking`, step 2: Texture Bakes from the Generation Cache (`renderer.bakes.whenCached()`;
   * cache misses render after the first playable Frame).
   */
  readonly bakesIdle: () => Promise<void>;
  /**
   * Phase `warmingUp`, steps 3–6: the renderer's Level warm-up (`renderer.prewarm()`); since M23
   * (§8.3) it may resolve to the warm-up's split, which the load report records.
   */
  readonly warmUp: () => Promise<GenerationWarmUpSplit | void>;
}

/** What {@link createLevelWarmUpRun} reports the load to (M21 §18.1). */
export interface LevelWarmUpReporting {
  readonly recorder: GenerationLoadRecorder;
  /** Wall clock, ms. */
  readonly now: () => number;
}

/**
 * The prewarm run of a browser Game: `baking` (generation, figures, bakes), then `warmingUp` (M21
 * §9.1). With `reporting`, the run measures the load in progress when it starts (§18.1): the end
 * of the meshes, the warm-up's duration and the end of the load.
 */
export function createLevelWarmUpRun(
  steps: LevelWarmUpSteps,
  reporting?: LevelWarmUpReporting,
): LevelPrewarmRun {
  return async (enter) => {
    const recorder = reporting?.recorder;
    const load = recorder?.current() ?? null;
    enter("baking");
    await steps.generationIdle();
    if (load !== null) recorder!.meshesDone(load);
    await steps.figuresIdle?.();
    await steps.bakesIdle();
    enter("warmingUp");
    const started = reporting?.now() ?? 0;
    const split = await steps.warmUp();
    if (load === null) return;
    recorder!.warmedUp(load, reporting!.now() - started, split ?? null);
    recorder!.finish(load);
  };
}

/** The prewarm schedule of one Game. */
export interface LevelPrewarm {
  /** A Level finished loading (called by every Level load). */
  levelLoaded(): void;
  /** A browser Frame finished rendering: starts a pending prewarm. Allocation-free when idle. */
  frameRendered(): void;
  /**
   * The browser handle attaches its prewarm run once the renderer started; null detaches. Since
   * M21 (§18.1) a `recorder` hears every Level load (`levelLoaded`) for the load report.
   */
  attach(prewarm: LevelPrewarmRun | null, recorder?: GenerationLoadRecorder): void;
  /** The phase of the running prewarm, or null when none runs (M21 §9.1). */
  readonly phase: GameLoadingPhase | null;
  /** True while a prewarm is pending (waits for its Frame) or running. */
  readonly busy: boolean;
  /** Prewarm runs finished (failed ones included) since creation (M24 §3.4 `level-warm-up`). */
  readonly completed: number;
  /**
   * Resolves when no prewarm is pending or running. A pending one waits for its Frame at most
   * {@link FIRST_FRAME_WAIT_MS} (a hidden page renders no Frames), then resolves anyway; a failed
   * prewarm is logged, never rethrown.
   */
  idle(): Promise<void>;
}

const log = getLogger("engine");

/** Create the prewarm schedule of one Game. */
export function createLevelPrewarm(): LevelPrewarm {
  let prewarm: LevelPrewarmRun | null = null;
  let recorder: GenerationLoadRecorder | null = null;
  let phase: GameLoadingPhase | null = null;
  let pending = false;
  let running: Promise<void> | null = null;
  let completed = 0;
  /** A Frame rendered after the pending load while a run was still going. */
  let frameSeen = false;
  let frameWaiters: (() => void)[] = [];

  const wakeFrameWaiters = (): void => {
    const waiters = frameWaiters;
    frameWaiters = [];
    for (const wake of waiters) wake();
  };

  const start = (): void => {
    if (prewarm === null) return;
    frameSeen = false;
    const done = prewarm((next) => {
      phase = next;
    }).catch((error: unknown) => {
      log.warn(
        isToyArtError(error)
          ? error
          : `Renderer prewarm failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }).finally(() => {
      completed++;
      if (running !== done) return;
      running = null;
      phase = null;
      // Runs never overlap (§9.1): a load during this run starts the next one now, after this
      // run's renderer prewarm reopened the deferred Texture Bakes, when its Frame was rendered.
      if (pending && frameSeen) {
        start();
        wakeFrameWaiters();
      }
    });
    running = done;
    // Cleared only now: `busy` stays true through the run's synchronous start.
    pending = false;
  };

  return {
    get phase(): GameLoadingPhase | null {
      return phase;
    },
    get busy(): boolean {
      return (pending && prewarm !== null) || running !== null;
    },
    get completed(): number {
      return completed;
    },
    levelLoaded(): void {
      pending = true;
      recorder?.levelLoaded();
    },
    frameRendered(): void {
      if (!pending || prewarm === null) return;
      if (running !== null) {
        frameSeen = true; // starts when the running one finishes
        return;
      }
      start();
      wakeFrameWaiters();
    },
    attach(next: LevelPrewarmRun | null, nextRecorder?: GenerationLoadRecorder): void {
      prewarm = next;
      recorder = next === null ? null : nextRecorder ?? null;
    },
    async idle(): Promise<void> {
      for (;;) {
        if (running !== null) {
          await running; // a pending run may start from its end
          continue;
        }
        if (!pending || prewarm === null) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const started = await new Promise<boolean>((resolve) => {
          frameWaiters.push(() => resolve(true));
          timer = setTimeout(() => resolve(false), FIRST_FRAME_WAIT_MS);
        });
        clearTimeout(timer);
        if (!started) {
          while (running !== null) await running;
          return;
        }
      }
    },
  };
}

/** The loading Screen's progress of each Loading Phase after the Assets loaded. */
const PHASE_PROGRESS: Readonly<Record<GameLoadingPhase, Readonly<LoadingProgress>>> = {
  baking: phaseProgress("baking"),
  warmingUp: phaseProgress("warmingUp"),
};

function phaseProgress(phase: GameLoadingPhase): Readonly<LoadingProgress> {
  return Object.freeze({
    loadedItems: 1,
    totalItems: 1,
    loadedBytes: 0,
    totalBytes: 0,
    fraction: 1,
    phase: GAME_LOADING_PHASE_KEYS[phase],
  });
}

/**
 * The loading Screen's source after `start()` (M21 §9.1): the Level's Asset progress while it
 * loads, then the prewarm's Loading Phase until the warm-up is done (`baking` while it waits for
 * its Frame), so the screen stays up from the load to the first playable Frame. Allocation-free.
 */
export function createLoadingSource(
  levelProgress: () => Readonly<LoadProgress> | null,
  prewarm: Pick<LevelPrewarm, "phase" | "busy">,
): () => Readonly<LoadingProgress> | null {
  return () => {
    const progress = levelProgress();
    if (progress !== null) return progress;
    if (!prewarm.busy) return null;
    return PHASE_PROGRESS[prewarm.phase ?? "baking"];
  };
}
