/**
 * The Impostor bake in progress (M23 contract §9.3): one species at a time renders its 64 atlas
 * views in slices into an atlas of its own, so the species keeps showing its old atlas (or its
 * meshes, before its first atlas) until every view is drawn. The Impostor renderer starts a bake,
 * renders {@link IMPOSTOR_VIEWS_PER_FRAME} views per Frame while the shared bake budget is open,
 * and adopts the finished atlas; a drain renders the rest at once.
 *
 * Every slice renders inside the recompile-guard exemption (`exemption`): the bake scene's
 * pipelines are bake work, not play draws, as they were when the Level warm-up baked (M21 §9.1).
 *
 * @module
 */

import type { Any } from "../grass/grass_material.ts";
import { createImpostorAtlas } from "./impostor_atlas.ts";
import {
  IMPOSTOR_VIEWS_PER_FRAME,
  type ImpostorBakeJob,
  type ImpostorBaker,
  type ImpostorLight,
} from "./impostor_baker.ts";
import type { Species } from "./impostor_species.ts";

export { IMPOSTOR_VIEWS_PER_FRAME };

/** The recompile-guard exemption a slice renders in (`RenderCounters.begin/endQualitySwitch`). */
export interface BakeExemption {
  begin(): void;
  end(): void;
}

/** One species' bake in progress. */
export interface ActiveImpostorBake {
  readonly species: Species;
  /** `species.generation` when the bake began: a newer generation makes the bake stale. */
  readonly generation: number;
  readonly job: ImpostorBakeJob;
  /** The new atlas (not the species' current one until the bake is done). */
  readonly target: Any;
  /**
   * The owner's render-space position (world minus the Floating Origin) when the bake began, the
   * space the bounds are measured in; the card offset is the bounds' centre relative to it.
   */
  readonly at: { readonly x: number; readonly y: number; readonly z: number };
  /** The Generation Cache key the finished atlas is saved under, or null without a cache. */
  readonly cacheKey: string | null;
}

/** The sliced Impostor bake of one renderer (see the module doc). */
export class ImpostorBakeSlices {
  readonly #three: Any;
  readonly #baker: ImpostorBaker;
  readonly #exemption: BakeExemption | null;
  #active: ActiveImpostorBake | null = null;
  /** Lets go of the active bake's source meshes (`OwnerBatches.holdSpeciesMeshes`). */
  #release: (() => void) | null = null;

  constructor(three: Any, baker: ImpostorBaker, exemption: BakeExemption | null) {
    this.#three = three;
    this.#baker = baker;
    this.#exemption = exemption;
  }

  /** The bake in progress, or null. */
  get active(): ActiveImpostorBake | null {
    return this.#active;
  }

  /**
   * Begins a bake of `species` from `meshes` under `light` into a new atlas of `viewSize` px
   * views (the atlas clear renders inside the exemption). False when the meshes have no extent:
   * nothing is baked and no bake is active. `release` is called once when the bake ends
   * (finished, cancelled or never begun): the meshes stay intact until then.
   */
  start(
    species: Species,
    meshes: readonly Any[],
    at: { readonly x: number; readonly y: number; readonly z: number },
    light: ImpostorLight,
    cacheKey: string | null,
    viewSize: number,
    release: (() => void) | null = null,
  ): boolean {
    this.cancel();
    const target = createImpostorAtlas(this.#three, viewSize);
    this.#exemption?.begin();
    let job: ImpostorBakeJob | null;
    try {
      job = this.#baker.begin(meshes, light, target, viewSize);
    } finally {
      this.#exemption?.end();
    }
    if (job === null) {
      target.dispose();
      release?.();
      return false;
    }
    this.#release = release;
    this.#active = {
      species,
      generation: species.generation,
      job,
      target,
      at: { x: at.x, y: at.y, z: at.z },
      cacheKey,
    };
    return true;
  }

  /**
   * Renders the next `views` views of the active bake (all that are left with `Infinity`).
   * Returns the bake when this slice finished it (it is no longer active; its atlas is the
   * caller's), else null.
   */
  render(views: number = IMPOSTOR_VIEWS_PER_FRAME): ActiveImpostorBake | null {
    const active = this.#active;
    if (active === null) return null;
    this.#exemption?.begin();
    let done: boolean;
    try {
      done = this.#baker.renderViews(active.job, Number.isFinite(views) ? views : 1e9);
    } finally {
      this.#exemption?.end();
    }
    if (!done) return null;
    this.#active = null;
    this.#letGo();
    return active;
  }

  /**
   * Drops the active bake and frees its atlas when `stale` says so (its species was invalidated
   * or dropped); true when a bake is still active afterwards.
   */
  dropStale(stale: (bake: ActiveImpostorBake) => boolean): boolean {
    const active = this.#active;
    if (active === null) return false;
    if (!stale(active)) return true;
    this.cancel();
    return false;
  }

  /** Drops the active bake, if any, and frees its atlas. */
  cancel(): void {
    const active = this.#active;
    if (active === null) return;
    this.#active = null;
    this.#baker.cancel(active.job);
    active.target.dispose();
    this.#letGo();
  }

  #letGo(): void {
    const release = this.#release;
    this.#release = null;
    release?.();
  }
}
