/**
 * An owner's new instanced draws while they are built (M11 contract §11.7, invariant 6): one draw
 * per apply slice ({@link PreparedDraws.step}), each staged in the scene at instance count 0 the
 * moment it is built. A staged draw draws nothing, but the Frames that render it while the rest is
 * built create its render objects and upload its buffers, so that first-draw work is spread over
 * the build instead of landing in the Frame of the swap.
 *
 * `instanced_batches.ts` builds, places and swaps them in ({@link PreparedDraws.take}); a dropped
 * update frees the draws built so far ({@link PreparedDraws.dispose}).
 *
 * @module
 */

import { splitDecorCells } from "./decor_cells.ts";
import type { MeshEntry } from "./generated_mesh_cache.ts";
import type { GeneratedOwner, GeneratedPlacement } from "./generated_types.ts";
import type { InstancedDraw, ReadyPlacement } from "./instanced_batches.ts";

/** One draw to build: a part of a ready placement (since M23 §6.1, of one of its Decor Cells). */
export interface DrawSource {
  readonly placement: GeneratedPlacement;
  readonly part: MeshEntry["parts"][number];
  readonly entry: MeshEntry;
}

/** What {@link PreparedDraws} calls back into (the instanced batches). */
export interface PreparedDrawsHooks {
  /** Creates a draw and stages it (in the scene, instance count 0). */
  build(source: DrawSource): InstancedDraw;
  /** Frees a staged draw that is never shown. */
  release(draw: InstancedDraw): void;
  /** Runs once when the draws are taken or disposed (the batches stop placing them). */
  close(prepared: PreparedDraws): void;
}

/** An owner's instanced draws, built one per step and staged (see the module doc). */
export class PreparedDraws {
  readonly owner: GeneratedOwner;
  readonly ready: readonly ReadyPlacement[];
  readonly #sources: readonly DrawSource[];
  readonly #hooks: PreparedDrawsHooks;
  readonly #draws: InstancedDraw[] = [];
  #closed = false;

  constructor(owner: GeneratedOwner, ready: readonly ReadyPlacement[], hooks: PreparedDrawsHooks) {
    this.owner = owner;
    this.ready = ready;
    this.#hooks = hooks;
    this.#sources = ready.flatMap(({ placement, entry }) =>
      splitDecorCells(placement).flatMap((cell) =>
        entry.parts.map((part) => ({ placement: cell, part, entry }))
      )
    );
  }

  /** The draws built (and staged) so far, in source order. */
  get built(): readonly InstancedDraw[] {
    return this.#draws;
  }

  /** True once every draw is built. */
  get done(): boolean {
    return this.#draws.length === this.#sources.length;
  }

  /** Builds and stages the next draw (one apply slice); true once every draw is built. */
  step(): boolean {
    if (this.#closed) throw new Error("PreparedDraws: step after take or dispose");
    if (!this.done) this.#draws.push(this.#hooks.build(this.#sources[this.#draws.length]));
    return this.done;
  }

  /**
   * Hands every built draw over (once, when done); a later {@link PreparedDraws.dispose} does
   * nothing.
   */
  take(): readonly InstancedDraw[] {
    if (!this.done || this.#closed) throw new Error("PreparedDraws: take once, after every step");
    this.#close();
    return this.#draws;
  }

  /** Frees the draws built so far unless taken (the cache acquisitions stay with the caller). */
  dispose(): void {
    if (this.#closed) return;
    this.#close();
    for (const draw of this.#draws) this.#hooks.release(draw);
    this.#draws.length = 0;
  }

  #close(): void {
    this.#closed = true;
    this.#hooks.close(this);
  }
}
