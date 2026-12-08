/**
 * Renderer prewarm after Level loads (M03 contract §11.4): every Level load marks a prewarm as
 * pending; the next rendered Frame (the browser's `engine.overlay` System, postRender) starts
 * `renderer.prewarm()`, so the scene pass compiles the render objects `render.sync` just created
 * and renders once off screen inside the recompile-guard exemption. Level loads stay synchronous
 * at the Tick boundary; nothing here is awaited by them.
 *
 * Browser `start()` waits for the first Level's prewarm ({@link LevelPrewarm.idle}), so automation
 * reports `ready` only once the first Level is compiled and later measurements (e2e recompile
 * counters) never see its warm-up builds. Headless Games never attach a renderer: every call is a
 * no-op.
 *
 * Since M21 (§9.1) the prewarm runs in Loading Phases the loading Screen can show: `baking`
 * (Texture Bakes and Impostor atlases) and `warmingUp` (the Pipeline Warm-up). The attached run
 * reports each phase as it enters it ({@link LevelPrewarm.phase}); {@link createLevelWarmUpRun}
 * fills the phases with the §9.1 steps.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, isToyArtError } from "@toyart/core";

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
  /** Phase `baking`, step 1: Generators and Toy Figures settle (`generation.whenIdle()`). */
  readonly generationIdle: () => Promise<void>;
  /** Phase `baking`, step 2: Texture Bakes and Impostor atlases (`renderer.bakes.whenIdle()`). */
  readonly bakesIdle: () => Promise<void>;
  /** Phase `warmingUp`, steps 3–6: the renderer's Level warm-up (`renderer.prewarm()`). */
  readonly warmUp: () => Promise<void>;
}

/** The prewarm run of a browser Game: `baking` (generation, bakes), then `warmingUp` (M21 §9.1). */
export function createLevelWarmUpRun(steps: LevelWarmUpSteps): LevelPrewarmRun {
  return async (enter) => {
    enter("baking");
    await steps.generationIdle();
    await steps.bakesIdle();
    enter("warmingUp");
    await steps.warmUp();
  };
}

/** The prewarm schedule of one Game. */
export interface LevelPrewarm {
  /** A Level finished loading (called by every Level load). */
  levelLoaded(): void;
  /** A browser Frame finished rendering: starts a pending prewarm. Allocation-free when idle. */
  frameRendered(): void;
  /** The browser handle attaches its prewarm run once the renderer started; null detaches. */
  attach(prewarm: LevelPrewarmRun | null): void;
  /** The phase of the running prewarm, or null when none runs (M21 §9.1). */
  readonly phase: GameLoadingPhase | null;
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
  let phase: GameLoadingPhase | null = null;
  let pending = false;
  let running: Promise<void> | null = null;
  let frameWaiters: (() => void)[] = [];

  const start = (): void => {
    if (prewarm === null) return;
    pending = false;
    const done = prewarm((next) => {
      phase = next;
    }).catch((error: unknown) => {
      log.warn(
        isToyArtError(error)
          ? error
          : `Renderer prewarm failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }).finally(() => {
      if (running !== done) return;
      running = null;
      phase = null;
    });
    running = done;
  };

  return {
    get phase(): GameLoadingPhase | null {
      return phase;
    },
    levelLoaded(): void {
      pending = true;
    },
    frameRendered(): void {
      if (!pending || prewarm === null) return;
      start();
      const waiters = frameWaiters;
      frameWaiters = [];
      for (const wake of waiters) wake();
    },
    attach(next: LevelPrewarmRun | null): void {
      prewarm = next;
    },
    async idle(): Promise<void> {
      if (pending && prewarm !== null) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await new Promise<void>((resolve) => {
          frameWaiters.push(resolve);
          timer = setTimeout(resolve, FIRST_FRAME_WAIT_MS);
        });
        clearTimeout(timer);
      }
      while (running !== null) await running;
    },
  };
}
