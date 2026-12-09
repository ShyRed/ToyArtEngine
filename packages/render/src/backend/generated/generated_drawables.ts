/**
 * The drawables of generated content (M11 contract §11.2–§11.7): the {@link GeneratedSink} the
 * trackers hand their placements to.
 *
 * - A placement with two or more instances becomes instanced batches (`instanced_batches.ts`); one
 *   with a single instance joins its Chunk's Static Batch (`static_batches.ts`). Since M21 (§13)
 *   an Impostor owner (an Entity whose Recipe sets `"impostor": true`) keeps every placement on
 *   its own instanced draws: the Impostor renderer finds an owner's meshes by `userData.entityId`
 *   to bake its species, hide it behind its card and dither it over the fade band, and a Static
 *   Batch has no mesh of its own per Entity.
 * - An owner's new content is applied by one task of the apply queue: it colors the new meshes in
 *   slices of `GENERATION_APPLY_VERTICES` (their bounding spheres with them), builds and stages
 *   the instanced draws one per slice (`prepared_draws.ts`), hands the singles to the Static
 *   Batches, and swaps the owner's instanced draws in the apply step in which the Static Batches
 *   draw the new singles (at once when no Chunk rebuild is involved), so the old content stays
 *   until the new one is complete and no piece is drawn twice or not at all. A newer update for
 *   the owner drops the task, or the swap still waiting (freeing the draws already built).
 * - When the style uniforms change, every live mesh whose Palette Slots moved is recolored in
 *   slices (recolor, never regenerate), with at most one recolor task per mesh queued.
 * - Each Frame applies first, then places: content applied in a Frame is drawn at its owner, with
 *   its owner's visibility, in that same Frame.
 *
 * @module
 */

import type { EntityId, Vec3, World } from "@toyart/core";
import type { Object3D } from "../three_types.ts";
import type { GenerationPool } from "@toyart/procgen";
import type { ColorResolver } from "../color_resolver.ts";
import type { GeneratedMaterialSource } from "../materials/toy_materials.ts";
import type { Scene, ThreeModule } from "../three_types.ts";
import { ApplyQueue, type ApplyTask, GENERATION_APPLY_VERTICES } from "./apply_queue.ts";
import { GeneratedMeshCache, type MeshEntry, type PaletteFrame } from "./generated_mesh_cache.ts";
import type { GeneratedOwner, GeneratedPlacement, GeneratedSink } from "./generated_types.ts";
import { InstancedBatches } from "./instanced_batches.ts";
import { isImpostorRecipe } from "../impostors/impostor_owners.ts";
import type { PreparedDraws } from "./prepared_draws.ts";
import { TRANSFORM_FLOATS } from "./instance_data.ts";
import { StaticBatches } from "./static_batches.ts";

/** The Frame's palette plus the style uniforms revision (a change triggers the recolor check). */
export interface RevisedPaletteFrame extends PaletteFrame {
  readonly revision: number;
}

/** What {@link GeneratedDrawables} needs from the backend. */
export interface GeneratedDrawablesContext {
  readonly three: ThreeModule;
  readonly world: World;
  readonly scene: Scene;
  readonly materials: GeneratedMaterialSource;
  readonly colors: ColorResolver;
  readonly palette: () => RevisedPaletteFrame;
  readonly pool: () => GenerationPool;
  /** Wall clock for budgets and debouncing, ms (default `performance.now`). */
  readonly now?: () => number;
  readonly decorDensity: number;
}

/** The generated draws of one backend (see the module doc). */
export class GeneratedDrawables implements GeneratedSink {
  readonly cache: GeneratedMeshCache;
  readonly queue: ApplyQueue;
  readonly instanced: InstancedBatches;
  readonly statics: StaticBatches;
  readonly #world: World;
  readonly #palette: () => RevisedPaletteFrame;
  readonly #tasks = new Map<EntityId, ApplyTask>();
  /** Swaps waiting for the Static Batches to land, by owner (cancels them). */
  readonly #swaps = new Map<EntityId, () => void>();
  /** Entries with a recolor task queued. */
  readonly #recoloring = new Set<MeshEntry>();
  #revision = -1;

  constructor(context: GeneratedDrawablesContext) {
    const now = context.now ?? (() => performance.now());
    this.#world = context.world;
    this.#palette = context.palette;
    this.cache = new GeneratedMeshCache(context.three, context.colors, context.palette);
    this.queue = new ApplyQueue({ now });
    this.instanced = new InstancedBatches(
      context.three,
      context.world,
      context.scene,
      context.materials,
      this.cache,
      context.decorDensity,
    );
    this.statics = new StaticBatches({
      three: context.three,
      scene: context.scene,
      materials: context.materials,
      cache: this.cache,
      queue: this.queue,
      pool: context.pool,
      now,
      world: context.world,
    });
  }

  setOwner(owner: GeneratedOwner, placements: readonly GeneratedPlacement[]): void {
    this.#dropTask(owner.id);
    this.#cancelSwap(owner.id);
    const ready: { placement: GeneratedPlacement; entry: MeshEntry }[] = [];
    const singles: GeneratedPlacement[] = [];
    const ownDraws = this.#isImpostorOwner(owner);
    for (const placement of placements) {
      const count = placement.transforms.length / TRANSFORM_FLOATS;
      if (count >= 2 || (count === 1 && ownDraws)) {
        ready.push({ placement, entry: this.cache.acquire(placement.meshKey, placement.mesh) });
      } else if (count === 1) singles.push(placement);
    }
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      for (const item of ready) this.cache.release(item.entry);
    };
    // Built one draw per step once every mesh is colored; freed if never shown.
    let prepared: PreparedDraws | null = null;
    const drop = () => {
      prepared?.dispose();
      release();
    };
    const task: ApplyTask = {
      // One slice per step: colors (with the bounding spheres), then one draw, then the swap.
      step: () => {
        if (!ready.every((item) => this.cache.isColored(item.entry))) {
          let budget = GENERATION_APPLY_VERTICES;
          for (const item of ready) {
            if (budget <= 0) break;
            budget -= this.cache.advanceColors(item.entry, budget);
          }
          return false;
        }
        prepared ??= this.instanced.prepare(owner, ready);
        if (!prepared.step()) return false;
        const draws = prepared;
        this.#tasks.delete(owner.id);
        let swapped = false;
        const cancelLanding = this.statics.setOwner(owner, singles, () => {
          swapped = true;
          this.#swaps.delete(owner.id);
          released = true; // the instanced batches own the acquisitions now
          this.instanced.showPrepared(draws);
        });
        if (!swapped) {
          this.#swaps.set(owner.id, () => {
            cancelLanding();
            drop();
          });
        }
        return true;
      },
      cancel: drop,
    };
    this.#tasks.set(owner.id, task);
    this.queue.push(task);
  }

  /** True when the owner's Recipe is an Impostor species (M21 §13): it keeps its own draws. */
  #isImpostorOwner(owner: GeneratedOwner): boolean {
    const recipe = (owner as { readonly recipe?: { readonly recipe?: string } }).recipe?.recipe;
    return recipe !== undefined && isImpostorRecipe(this.#world, recipe);
  }

  removeOwner(owner: EntityId): void {
    this.#dropTask(owner);
    this.#cancelSwap(owner);
    this.instanced.remove(owner);
    this.statics.removeOwner(owner);
  }

  /**
   * Each Frame: recolor check, budgeted apply work, then placement and Static Batch rebuilds.
   * `jobsSettled`: no generation job is in flight, so once the apply queue is empty too the Static
   * Batches rebuild without waiting for their debounce.
   */
  sync(origin: Readonly<Vec3>, jobsSettled = false): void {
    const revision = this.#palette().revision;
    if (revision !== this.#revision) {
      this.#revision = revision;
      for (const entry of this.cache.refreshPalette()) this.#recolor(entry);
    }
    this.queue.run();
    this.statics.sync(origin, jobsSettled && this.queue.pending === 0);
    this.instanced.sync(origin);
  }

  /** The Entities the editor hides (a live set): their generated content is not drawn. */
  setEditorHidden(hidden: ReadonlySet<EntityId>): void {
    this.instanced.setEditorHidden(hidden);
    this.statics.setEditorHidden(hidden);
  }

  /** Every owner's generated content as picking candidates (instanced draws, Static proxies). */
  *pickCandidates(): IterableIterator<{ readonly id: EntityId; readonly object: Object3D }> {
    for (const candidate of this.instanced.pickCandidates()) {
      yield candidate as unknown as { readonly id: EntityId; readonly object: Object3D };
    }
    for (const candidate of this.statics.pickCandidates()) {
      yield candidate as unknown as { readonly id: EntityId; readonly object: Object3D };
    }
  }

  /** True while results wait to be applied or a Static Batch waits for its rebuild. */
  get busy(): boolean {
    return this.queue.pending > 0 || this.statics.busy;
  }

  /** Removes every draw and drops queued work. */
  dispose(): void {
    for (const cancel of [...this.#swaps.values()]) cancel();
    this.#swaps.clear();
    this.queue.clear();
    this.#tasks.clear();
    this.#recoloring.clear();
    this.instanced.dispose();
    this.statics.dispose();
  }

  #dropTask(owner: EntityId): void {
    const task = this.#tasks.get(owner);
    if (task === undefined) return;
    this.#tasks.delete(owner);
    this.queue.drop((queued) => queued === task);
  }

  #cancelSwap(owner: EntityId): void {
    const cancel = this.#swaps.get(owner);
    if (cancel === undefined) return;
    this.#swaps.delete(owner);
    cancel();
  }

  /** Queues a recolor of `entry` unless one is queued already. */
  #recolor(entry: MeshEntry): void {
    if (this.#recoloring.has(entry)) return;
    this.#recoloring.add(entry);
    this.queue.push({
      step: () => {
        if (entry.users > 0) this.cache.advanceColors(entry, GENERATION_APPLY_VERTICES);
        if (entry.users > 0 && !this.cache.isColored(entry)) return false;
        this.#recoloring.delete(entry);
        return true;
      },
      cancel: () => this.#recoloring.delete(entry),
    });
  }
}
