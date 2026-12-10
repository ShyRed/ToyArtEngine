/**
 * One scene pass compile at a time per renderer, and no Frame drawn while one runs (M21 contract
 * §9.1, implementation note "WebGPU compile isolation").
 *
 * three 0.187's `PassNode.compileAsync(renderer)` sets the renderer's render target and MRT to the
 * scene pass's, then awaits `renderer.compileAsync`, which yields to the browser between render
 * objects (once per time budget, until the next animation frame). The target and MRT stay set
 * across those yields, and each later render object compiles against whatever target is current
 * when it resumes. So, while a compile is in flight:
 *
 * - a render that does not set its own MRT (the environment cube's sky, `env_cube.ts`) compiles
 *   against the scene pass's MRT, whose outputs match none of its target's textures: on WebGPU the
 *   fragment `OutputType` struct is empty and the pipeline is invalid for good;
 * - a render that changes the target (any drawn Frame) makes the next compiled render objects
 *   build against that target instead of the scene pass's, with the same result;
 * - a second compile captures the first one's target and MRT as "previous" and restores them when
 *   it ends, leaving the scene pass's MRT on the renderer for every later render.
 *
 * {@link SceneCompileLock.run} queues compiles, and `render.draw` skips its Frame while
 * {@link SceneCompileLock.busy} (the canvas keeps the last Frame, as during a Quality switch). A
 * queued compile starts in a new task, so the synchronous warm-up render that follows the previous
 * compile in its caller (`await compile(); warmUpRender(...)`) runs first.
 *
 * Since M24 (§3.4 `scene-compiles`, implementation note (CI)): a compile is work of the
 * `scene-compiles` Work Queue unless its caller awaits it as part of its own result
 * ({@link SceneCompileOptions.queueWork} false: a deterministic capture's warm-up). Such a compile
 * still waits its turn and holds the draw ({@link SceneCompileLock.busy}), but neither
 * {@link SceneCompileLock.queuePending} nor {@link SceneCompileLock.completed} counts it, so a
 * measurement that captures sees no work land (TAE9052). Background compiles (a Quality switch, the
 * Level warm-up, the prewarm after a Level load) keep counting.
 *
 * @module
 */

/** Options of {@link SceneCompileLock.run}. */
export interface SceneCompileOptions {
  /**
   * Whether the compile is `scene-compiles` Work Queue work (default true). False for a compile
   * its caller awaits as part of its own result (a deterministic capture's warm-up): it is the
   * caller's step, not work that lands while the caller measures.
   */
  readonly queueWork?: boolean;
}

/** Serializes the scene pass compiles of one renderer (see the module doc). */
export class SceneCompileLock {
  #tail: Promise<void> = Promise.resolve();
  #queued = 0;
  #queuePending = 0;
  #completed = 0;

  /** True while a compile runs or waits; `render.draw` keeps the last Frame then. */
  get busy(): boolean {
    return this.#queued > 0;
  }

  /** Work Queue compiles running or waiting (M24 §3.4 `scene-compiles`; see the module doc). */
  get queuePending(): number {
    return this.#queuePending;
  }

  /**
   * Work Queue compiles finished (failed ones included) since creation (M24 §3.4
   * `scene-compiles`); a compile run with `queueWork: false` is not counted.
   */
  get completed(): number {
    return this.#completed;
  }

  /** Runs `compile` after every earlier one has settled, starting in a new task. */
  run(compile: () => Promise<void>, options: SceneCompileOptions = {}): Promise<void> {
    const queueWork = options.queueWork ?? true;
    this.#queued++;
    if (queueWork) this.#queuePending++;
    const result = this.#tail.then(nextTask).then(compile).finally(() => {
      this.#queued--;
      if (queueWork) {
        this.#queuePending--;
        this.#completed++;
      }
    });
    this.#tail = result.catch(() => {}); // a failed compile never blocks the next
    return result;
  }

  /** Resolves once no compile runs or waits (captures wait for it, like for a Quality switch). */
  async idle(): Promise<void> {
    while (this.busy) await this.#tail;
  }
}

const locks = new WeakMap<object, SceneCompileLock>();

/** The lock of `renderer` (created on first use). */
export function sceneCompileLock(renderer: object): SceneCompileLock {
  let lock = locks.get(renderer);
  if (lock === undefined) {
    lock = new SceneCompileLock();
    locks.set(renderer, lock);
  }
  return lock;
}

function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
