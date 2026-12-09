/**
 * Holds the scene draw while a new Level waits for its warm-up (M21 contract §9.1, PERF-03): from
 * the first Frame that sees `level.currentId` change until the backend's `prewarm()` for that
 * Level finishes, `render.draw` keeps the last Frame instead of rendering the scene.
 *
 * Why: on WebGPU a Frame that draws a material for the first time creates its render pipeline
 * synchronously, and the GPU process compiles those one after another before it presents again.
 * Drawing a Level while it loads compiled most of its pipelines that way, one Frame stalling for
 * over a second each time, and every stalled Frame also held back the generated content's apply
 * queue (it runs per Frame). Held, the Frames run at the display rate while the Level generates,
 * and the warm-up compiles every pipeline at once through `compileAsync` (the browser compiles
 * those in parallel). The loading Screen covers later Level loads anyway, and the start-up load
 * shows its first Frame when the Level is playable.
 *
 * A Level loaded again under the same id, and a backend created after its Level loaded (device
 * loss recovery), hold nothing. Three-free.
 *
 * @module
 */

/** See the module doc. */
export class LevelDrawHold {
  readonly #levelId: () => string;
  #seen: string;
  #held = false;

  /** `levelId` reads `level.currentId` ("" without a Level). */
  constructor(levelId: () => string) {
    this.#levelId = levelId;
    this.#seen = levelId();
  }

  /** Once per Frame before the scene draw: true while the Level's warm-up is not done. */
  held(): boolean {
    const id = this.#levelId();
    if (id !== this.#seen) {
      this.#seen = id;
      this.#held = id !== "";
    }
    return this.#held;
  }

  /** The Level id a warm-up starting now is for; pass it to {@link warmedUp}. */
  warmUpStarted(): string {
    return this.#levelId();
  }

  /** The warm-up for `levelId` finished (or failed): draws resume unless another Level loaded. */
  warmedUp(levelId: string): void {
    if (this.#levelId() !== levelId) return;
    this.#seen = levelId;
    this.#held = false;
  }
}
