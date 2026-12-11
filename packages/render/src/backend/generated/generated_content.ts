/**
 * Generated content of one browser backend (M11 contract §11, ADR 0078): the Systems' work for
 * `recipe` and `kitGrid` Entities, run by `render.sync`.
 *
 * - Data-first: two trackers read the Components (`recipe_content.ts`, `kit_grid_content.ts`) and
 *   hand placements to the drawables (`generated_drawables.ts`: instanced batches, Static
 *   Batches, colors, the apply budget). Generated content is derived render state.
 * - The Generation Pool is reached only through `generationPoolOf(world).get()`, called when the
 *   first job is submitted, i.e. only when a `recipe` or `kitGrid` Component exists (invariant 7);
 *   Recipes through `recipesOf(world)`. A World without the procgen Plugin has no generated
 *   content.
 * - Quality switches set the decor density (instance counts only) and the fade distance.
 * - Since M23 (§6.1): `render.cull` hides decor draws (Decor Cells) beyond that distance on the
 *   CPU ({@link GeneratedContent.cullDecor}); since M23 (§6.2) Open World Chunks beyond it run
 *   without decor (`ring_decor.ts`).
 * - A Level prewarm with `recipe` or `kitGrid` Entities also compiles every generated material
 *   variant ({@link GeneratedContent.prewarm}, `generated_warm_up.ts`), so content arriving later
 *   compiles nothing on the main thread.
 *
 * @module
 */

import type { EntityId, Vec3, World } from "@toyart/core";
import { generationPoolOf, recipesOf } from "@toyart/procgen";
import { LAYER_CULL_DISTANCE } from "../../culling/layer_culling.ts";
import type { QualitySettings } from "../../quality.ts";
import type { ColorResolver } from "../color_resolver.ts";
import type { GeneratedMaterialSource } from "../materials/toy_materials.ts";
import { generatorsOf } from "../scatter/world_generators.ts";
import type { Scene, ThreeModule } from "../three_types.ts";
import type { PickCandidate } from "../../picking/pick.ts";
import { GeneratedDrawables, type RevisedPaletteFrame } from "./generated_drawables.ts";
import { EMPTY_GENERATED_STATS, type GeneratedContentStats } from "./generated_types.ts";
import { addGeneratedWarmUp } from "./generated_warm_up.ts";
import { KitGridContent } from "./kit_grid_content.ts";
import { RecipeContent } from "./recipe_content.ts";

/** {@link GeneratedContentStats} with writable fields. */
export type MutableGeneratedStats = { -readonly [K in keyof GeneratedContentStats]: number };

/** Polling interval of {@link GeneratedContent.whenIdle}, ms. */
const IDLE_POLL_MS = 16;

/**
 * Longest wait of {@link GeneratedContent.whenIdle} for the next `render.sync` before it trusts
 * the counts without one (a hidden page renders no Frames), ms.
 */
export const IDLE_SYNC_WAIT_MS = 1_000;

/** What {@link GeneratedContent} needs from the backend. */
export interface GeneratedContentOptions {
  readonly three: ThreeModule;
  readonly world: World;
  readonly scene: Scene;
  readonly materials: GeneratedMaterialSource;
  readonly colors: ColorResolver;
  readonly palette: () => RevisedPaletteFrame;
  readonly quality: QualitySettings;
  /** Sets the generated stage's fade distance (decor cull × drawDistanceScale). */
  readonly setCullDistance: (cull: number) => void;
  /** Wall clock for budgets and debouncing, ms (default `performance.now`). */
  readonly now?: () => number;
  /**
   * Since M23 (§6.2): the camera's World Position, for Open World Chunks beyond the decor cull
   * distance (run without decor). Absent or null: every Chunk keeps its decor.
   */
  readonly camera?: () => Readonly<Vec3> | null;
}

/** The `generatedContent` Resource's view (§12.1). */
export interface GeneratedContentApi {
  /** Resolves when no render job is pending and no result waits to be applied. */
  whenIdle(): Promise<void>;
  /** The counts of `RenderStats.generated`. */
  stats(): GeneratedContentStats;
}

/** True when the World has the procgen Components and Resources generated content needs. */
export function hasGenerationSupport(world: World): boolean {
  const registry = world.registry;
  const resources = new Set(registry.resources().map((resource) => resource.name));
  return registry.component("recipe") !== undefined &&
    registry.component("kitGrid") !== undefined && resources.has("generationPool") &&
    resources.has("recipes");
}

/** The generated content of one backend (see the module doc). */
export class GeneratedContent implements GeneratedContentApi {
  readonly drawables: GeneratedDrawables;
  readonly #recipes: RecipeContent | null = null;
  readonly #kits: KitGridContent | null = null;
  readonly #setCullDistance: (cull: number) => void;
  readonly #options: GeneratedContentOptions;
  /** `render.sync` calls so far: whenIdle waits for one after it was called. */
  #syncs = 0;
  /** The Quality Preset's `meshLodBias` (M18 §11), read by Recipe jobs when they are submitted. */
  #meshLodBias = 0;
  /** The Entities the editor hides (a live set; `setEditorHidden`). */
  #editorHidden: ReadonlySet<EntityId> = new Set();
  /** Decor cull distance, metres (`LAYER_CULL_DISTANCE.decor × drawDistanceScale`). */
  #decorCullDistance: number = LAYER_CULL_DISTANCE.decor;

  constructor(options: GeneratedContentOptions) {
    const { world } = options;
    this.#options = options;
    const now = options.now ?? (() => performance.now());
    const pool = () => generationPoolOf(world).get();
    this.#setCullDistance = options.setCullDistance;
    this.drawables = new GeneratedDrawables({
      three: options.three,
      world,
      scene: options.scene,
      materials: options.materials,
      colors: options.colors,
      palette: options.palette,
      pool,
      now,
      decorDensity: options.quality.decorDensity,
    });
    this.applyQuality(options.quality);
    if (!hasGenerationSupport(world)) return;
    const recipes = recipesOf(world);
    const generators = generatorsOf(world);
    const kits = new KitGridContent({ world, sink: this.drawables, pool, recipes, generators });
    this.#kits = kits;
    this.#recipes = new RecipeContent({
      world,
      sink: this.drawables,
      pool,
      recipes,
      kitInfo: (kit) => kits.kitInfo(kit),
      now,
      generators,
      meshLodBias: () => this.#meshLodBias,
      ringDecor: {
        camera: options.camera ?? (() => null),
        cullDistance: () => this.#decorCullDistance,
      },
    });
  }

  /** `render.sync`: re-tiles and regenerates changed Entities, then applies results. */
  sync(origin: Readonly<Vec3>): void {
    this.#syncs++;
    this.#kits?.sync();
    this.#recipes?.sync();
    const jobsSettled = (this.#recipes?.pending ?? 0) === 0 && (this.#kits?.pending ?? 0) === 0 &&
      this.#recipes?.waiting !== true;
    this.drawables.sync(origin, jobsSettled);
  }

  /**
   * Runs `prewarm` (the backend's Level prewarm) with one invisible draw per Material Family and
   * generated variant in the scene when the World has a `recipe` or `kitGrid` Entity, so their
   * programs compile now instead of when generated content first draws; a World without either
   * prewarms unchanged. Returns the number of warm-up draws used.
   */
  async prewarm(prewarm: () => Promise<void>): Promise<number> {
    if (!this.#hasGeneratedEntities()) {
      await prewarm();
      return 0;
    }
    const { three, scene, materials } = this.#options;
    const warmUp = addGeneratedWarmUp({ three, scene, materials });
    try {
      await prewarm();
    } finally {
      warmUp.remove();
    }
    return warmUp.draws;
  }

  #hasGeneratedEntities(): boolean {
    if (this.#recipes === null) return false;
    const { world } = this.#options;
    for (const _ of world.query({ with: ["recipe"] })) return true;
    for (const _ of world.query({ with: ["kitGrid"] })) return true;
    return false;
  }

  /** The Entities the editor hides (a live set): their generated content is not drawn. */
  setEditorHidden(hidden: ReadonlySet<EntityId>): void {
    this.#editorHidden = hidden;
    this.drawables.setEditorHidden(hidden);
  }

  /** True when the editor hides the Entity's generated content (Impostor cards follow it). */
  isEditorHidden(entity: EntityId): boolean {
    return this.#editorHidden.has(entity);
  }

  /**
   * Generated content as editor picking candidates, by owner Entity: each instanced draw, a
   * bounds box per owner of Static Batch items, and each Owner Batch, whose hits resolve to the
   * instance's owner through `ownerAt` (M23 §4.1); layer "props".
   */
  *pickCandidates(): IterableIterator<PickCandidate & { readonly layer: "props" }> {
    for (const { id, object, ownerAt } of this.drawables.pickCandidates()) {
      yield ownerAt === undefined
        ? { id, object, layer: "props" }
        : { id, object, layer: "props", ownerAt };
    }
  }

  /** Recipe Entities whose last generation failed, with the TAE message (editor problems). */
  generationErrors(): Map<EntityId, string> {
    return this.#recipes?.errors() ?? new Map();
  }

  /** Quality switch: decor density (counts only) and the fade distance. */
  applyQuality(settings: QualitySettings): void {
    this.drawables.instanced.setDecorDensity(settings.decorDensity);
    this.#meshLodBias = settings.meshLodBias;
    this.#decorCullDistance = LAYER_CULL_DISTANCE.decor * settings.drawDistanceScale;
    this.#setCullDistance(this.#decorCullDistance);
  }

  /** The decor cull distance in effect, metres (decor cull × drawDistanceScale). */
  get decorCullDistance(): number {
    return this.#decorCullDistance;
  }

  /**
   * `render.cull` (M23 §6.1), after `sync`: hides the decor draws whose bounding sphere lies
   * beyond the decor cull distance from `camera` (a World Position). Returns the draws culled.
   * Allocation-free.
   */
  cullDecor(camera: Readonly<Vec3>): number {
    return this.drawables.instanced.cullDecor(camera, this.#decorCullDistance);
  }

  /** Render jobs in flight plus debounced changes and results waiting to be applied. */
  get pending(): number {
    const jobs = (this.#recipes?.pending ?? 0) + (this.#kits?.pending ?? 0) +
      this.drawables.statics.pending;
    const waiting = this.#recipes?.waiting === true ? 1 : 0;
    return jobs + waiting + this.drawables.queue.pending;
  }

  /**
   * The `generated-content` Work Queue's `pending()` (M24 §3.4): {@link pending} plus 1 while the
   * Static Batches rebuild. Allocation-free.
   */
  get workPending(): number {
    return this.pending + (this.drawables.busy ? 1 : 0);
  }

  /** Results applied since creation (the `generated-content` queue's `completed()`). */
  get completed(): number {
    return this.drawables.queue.applied;
  }

  stats(): GeneratedContentStats {
    const stats = { ...EMPTY_GENERATED_STATS };
    this.writeStats(stats);
    return stats;
  }

  /** Writes the stats into `out` (`RenderStats.generated`, every Frame). Allocation-free. */
  writeStats(out: MutableGeneratedStats): void {
    this.drawables.instanced.writeCounts(out);
    out.staticBatches = this.drawables.statics.draws;
    out.pendingJobs = this.pending;
    out.appliedJobs = this.drawables.queue.applied;
  }

  /**
   * Resolves once a `render.sync` ran after the call (so a Component change made just before it
   * is seen; at most {@link IDLE_SYNC_WAIT_MS} without Frames) and nothing is pending.
   */
  whenIdle(): Promise<void> {
    const syncs = this.#syncs;
    const now = this.#options.now ?? (() => performance.now());
    const since = now();
    return new Promise((resolve) => {
      const poll = () => {
        const synced = this.#syncs > syncs || now() - since >= IDLE_SYNC_WAIT_MS;
        if (synced && this.pending === 0 && !this.drawables.busy) resolve();
        else setTimeout(poll, IDLE_POLL_MS);
      };
      poll();
    });
  }

  /** Removes every draw and stops listening (the pool stays: it belongs to the procgen Plugin). */
  dispose(): void {
    this.#recipes?.dispose();
    this.#kits?.dispose();
    this.drawables.dispose();
  }
}
