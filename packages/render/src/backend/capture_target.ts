/**
 * Capture canvas targets (M03 contract §11.6 step 5): a `CanvasTarget` of exactly the capture size
 * at pixel ratio 1, cached per size. three.js pass nodes resize to `renderer.getDrawingBufferSize()`
 * every Frame (§0.1), so swapping the renderer's canvas target is what makes every pass of the
 * pipeline run at the capture size, independent of the canvas size and the device pixel ratio.
 *
 * The target is never presented: the capture renders into a render target. It is backed by an
 * `OffscreenCanvas` where available, else a detached canvas, else (Deno tests) a plain size record.
 *
 * @module
 */

import type { CanvasTarget, ThreeModule } from "./three_types.ts";

/** At most this many sizes stay cached (QA-04 uses one; tests a few). */
const MAX_CACHED_SIZES = 4;

/** A canvas-like element of the given size that is never presented. */
function detachedCanvas(width: number, height: number): { width: number; height: number } {
  if (typeof OffscreenCanvas === "function") return new OffscreenCanvas(width, height);
  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  return { width, height };
}

/** What the last deterministic capture warmed up (see {@link CaptureTargets.isWarm}). */
interface WarmedCapture {
  readonly pipeline: unknown;
  readonly width: number;
  readonly height: number;
  /** Node builds plus pipelines created when that capture's render was done. */
  readonly builds: number;
}

/** The capture canvas targets of one renderer, and what the last capture warmed up. */
export class CaptureTargets {
  readonly #three: ThreeModule;
  readonly #targets = new Map<string, CanvasTarget>();
  #warmed: WarmedCapture | null = null;

  constructor(three: ThreeModule) {
    this.#three = three;
  }

  /** The cached target of `width` × `height` at pixel ratio 1 (created on first use). */
  get(width: number, height: number): CanvasTarget {
    const key = `${width}x${height}`;
    let target = this.#targets.get(key);
    if (target === undefined) {
      if (this.#targets.size >= MAX_CACHED_SIZES) this.#evictOldest();
      const element = detachedCanvas(width, height);
      target = new this.#three.CanvasTarget(element);
      target.setPixelRatio(1);
      target.setSize(width, height, false);
      this.#targets.set(key, target);
    }
    return target;
  }

  /**
   * Whether a deterministic capture of `pipeline` at `width` × `height` may skip its warm-up
   * renders: the last deterministic capture warmed up and rendered this pipeline at this size, and
   * nothing was built since (`builds`: node builds plus pipelines created, compared with the count
   * {@link markWarm} recorded), so every graph the warm-up would settle is already settled.
   */
  isWarm(pipeline: unknown, width: number, height: number, builds: number): boolean {
    const warmed = this.#warmed;
    return warmed !== null && warmed.pipeline === pipeline && warmed.width === width &&
      warmed.height === height && warmed.builds === builds;
  }

  /** Records a deterministic capture's pipeline, size and build count after its render. */
  markWarm(pipeline: unknown, width: number, height: number, builds: number): void {
    this.#warmed = { pipeline, width, height, builds };
  }

  /** Number of cached sizes (tests). */
  get size(): number {
    return this.#targets.size;
  }

  dispose(): void {
    for (const target of this.#targets.values()) target.dispose();
    this.#targets.clear();
    this.#warmed = null;
  }

  #evictOldest(): void {
    const [key, target] = this.#targets.entries().next().value as [string, CanvasTarget];
    target.dispose();
    this.#targets.delete(key);
    this.#warmed = null;
  }
}
