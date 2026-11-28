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
 * Internal module.
 *
 * @module
 */

import { getLogger, isToyArtError } from "@toyart/core";

/** Longest wait of {@link LevelPrewarm.idle} for the Frame that starts a pending prewarm (ms). */
export const FIRST_FRAME_WAIT_MS = 2_000;

/** The prewarm schedule of one Game. */
export interface LevelPrewarm {
  /** A Level finished loading (called by every Level load). */
  levelLoaded(): void;
  /** A browser Frame finished rendering: starts a pending prewarm. Allocation-free when idle. */
  frameRendered(): void;
  /** The browser handle attaches `renderer.prewarm` once the renderer started; null detaches. */
  attach(prewarm: (() => Promise<void>) | null): void;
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
  let prewarm: (() => Promise<void>) | null = null;
  let pending = false;
  let running: Promise<void> | null = null;
  let frameWaiters: (() => void)[] = [];

  const start = (): void => {
    if (prewarm === null) return;
    pending = false;
    const done = prewarm().catch((error: unknown) => {
      log.warn(
        isToyArtError(error)
          ? error
          : `Renderer prewarm failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }).finally(() => {
      if (running === done) running = null;
    });
    running = done;
  };

  return {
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
    attach(next: (() => Promise<void>) | null): void {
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
