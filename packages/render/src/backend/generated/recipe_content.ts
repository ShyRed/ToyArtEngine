/**
 * Recipe content (M11 contract §11.1): for each Entity with `transform` + `recipe`, a
 * `{ kind: "recipe" }` job runs in the Generation Pool with group `"entity:<id>"`, and its output
 * goes to the drawables as placements. Three-free.
 *
 * - A change of the `recipe` Component (any field), of a Recipe in its closure (library revision)
 *   or of its avoid shapes cancels the group and resubmits after {@link REGENERATE_DEBOUNCE_MS}.
 *   The inputs are compared without allocating on steady Frames: the Component against a copy
 *   (schema-driven `equalsData`), the closure by library revision; the signature string is rebuilt
 *   only when one of them changed.
 * - Avoid shapes are read only for Recipes with `avoid: "auto"` that use them: step Recipes and
 *   single-Generator Recipes whose Generator does not output a mesh (a mesh Generator ignores its
 *   input's avoid shapes), every {@link AVOID_CHECK_FRAMES} Frames, staggered by Entity id; the World's
 *   sources are read once per check Frame and shared by the Entities checking in it.
 * - Despawn (or an empty `recipe.recipe`) cancels the group and removes the content.
 * - Transform changes move the draws; they never regenerate.
 * - Mesh keys are scoped to the owner and to the submission (`entity:<id>@<revision>/<key>`), so a
 *   regeneration with overrides never shares the previous content's geometry.
 * - Only decor thins with `decorDensity`, fades with distance and drops its shadow: batches of a
 *   step Recipe whose placed Recipe is tagged {@link DECOR_TAG} (§11.4). Houses, trees and the
 *   single instance of a single-Generator Recipe keep every instance, shadows and normal culling.
 * - A failed job keeps the old content and records the error on the Entity
 *   ({@link RecipeContent.errorOf}) until a later job succeeds.
 * - The pool is reached only through the `pool` function, first called when a job is submitted
 *   (invariant 7).
 * - An Entity with `criticalInput` (M12 §12.4) runs with its Chunk's outputs from the
 *   `criticalData` Resource as `input.critical` (copies, transferred to the worker); without data
 *   for the Chunk yet it is skipped (no job); a change of `criticalInput` or of the Chunk's
 *   revision regenerates like a Component change.
 * - Chunk LOD (M13 §10.2, WLD-10): `criticalInput.lod` ≥ 1 runs the Recipe with that mesh lod and
 *   keeps half the decor ({@link CHUNK_LOD_DECOR_SCALE}); `criticalInput.detail: "low"` (§8.3)
 *   runs only its terrain dressing with lod 2, from the Chunk's `chunkSummaries` entry when there
 *   is one (under the Recipe's terrain step id, {@link lowDetailTerrainStep}), else from its full
 *   Critical Data. A change of either, or of the summary, regenerates.
 * - Since M18 (AST-18, §11): the Quality Preset's `meshLodBias` (`low` 1) is added to that mesh lod
 *   (clamped to 2) when a job is submitted; a Quality switch affects jobs submitted afterwards.
 * - Since M23 (§6.2): a full-detail Chunk Entity whose Recipe has decor steps runs without them
 *   (`input.decor: false`) while its Chunk lies beyond the decor cull distance (`ring_decor.ts`,
 *   with hysteresis); crossing into range regenerates it with decor like any other change.
 *
 * @module
 */

import {
  type CriticalDataStore,
  type EntityId,
  type EntityWith,
  equalsData,
  getLogger,
  isToyArtError,
  type World,
} from "@toyart/core";
import {
  type GenerationJob,
  type GenerationPool,
  type GeneratorRegistry,
  RecipeComponent,
  type RecipeLibrary,
} from "@toyart/procgen";
import { overridesOf } from "@toyart/procgen/generators";
import {
  type AvoidSource,
  collectAvoidShapes,
  type KitSetInfo,
  readAvoidSources,
} from "./avoid_shapes.ts";
import {
  chunkSummariesOf,
  type ChunkSummaryView,
  criticalJobInput,
  type CriticalSignature,
  criticalStoreOf,
  editLayersOf,
  type EditLayersView,
  newCriticalSignature,
  refreshCriticalSignature,
  summaryJobInput,
  summaryOf,
} from "./critical_job_input.ts";
import type { GeneratedSink } from "./generated_types.ts";
import { CHUNK_LOD_DECOR_SCALE } from "./chunk_lod.ts";
import {
  DECOR_TAG,
  groupOf,
  lowDetailTerrainStep,
  placementsOf,
  placesDecor,
} from "./recipe_placements.ts";
import { REGENERATE_DEBOUNCE_MS } from "./static_batch_plan.ts";
import { swapRemove } from "./swap_remove.ts";
import { chunkGenerationTimingOf } from "./chunk_generation_timing.ts";
import { biasedMeshLod } from "../../lod/lod_selection.ts";
import { chunkKeepsDecor, hasDecorSteps, type RingDecorView } from "./ring_decor.ts";

export { DECOR_TAG, groupOf, placementsOf };

/** Frames between two avoid-shape checks of an unchanged Recipe Entity (TUNED). */
export const AVOID_CHECK_FRAMES = 15;

/** The signature of an Entity with `criticalInput` whose Chunk has no Critical Data yet: no job. */
const AWAITING_CRITICAL = "awaitingCritical";

type RecipeEntity = EntityWith<"transform" | "recipe">;
type RecipeData = RecipeEntity["recipe"];

interface Tracked {
  readonly entity: RecipeEntity;
  /** Signature of the content shown or in flight; "" before the first job. */
  submitted: string;
  /** Signature waiting for its debounce to pass. */
  waiting: string;
  dueAt: number;
  /** The current signature (rebuilt only when an input changed). */
  signature: string;
  /** A copy of the Component the signature was built from (null before the first Frame). */
  snapshot: RecipeData | null;
  componentJson: string;
  avoid: string;
  /** False until the avoid shapes were read once. */
  avoidRead: boolean;
  closure: {
    revision: number;
    recipe: string;
    json: string;
    steps: boolean;
    avoids: boolean;
    /** True when the Recipe has a step `input.decor: false` skips (M23 §6.2). */
    decorSteps: boolean;
  };
  /** False while the Entity's Chunk runs without decor (M23 §6.2). */
  decor: boolean;
  /** Jobs of this Entity not settled (a cancelled one settles later). */
  inFlight: number;
  /** Submissions so far: part of the mesh keys. */
  revision: number;
  /** The last job's failure, or null. */
  error: string | null;
  /** The `criticalInput` part of the signature (M12). */
  readonly critical: CriticalSignature;
  /** The Chunk whose generation time this Entity's jobs count toward (M13 §8.6), or null. */
  timedChunk: { x: number; z: number } | null;
}

/** What {@link RecipeContent} needs. */
export interface RecipeContentContext {
  readonly world: World;
  readonly sink: GeneratedSink;
  readonly pool: () => GenerationPool;
  readonly recipes: RecipeLibrary;
  readonly kitInfo: (kit: string) => KitSetInfo | null;
  readonly now: () => number;
  /** The Generators (a single mesh Generator ignores avoid shapes); absent: every Recipe avoids. */
  readonly generators?: GeneratorRegistry;
  /**
   * Since M18 (AST-18, §11): the Quality Preset's `meshLodBias`, read when a job is submitted and
   * added to the job's mesh lod (`biasedMeshLod`). Absent: 0.
   */
  readonly meshLodBias?: () => number;
  /** Since M23 (§6.2): the camera and decor distance of Open World ring decor. Absent: decor. */
  readonly ringDecor?: RingDecorView;
}

/** The Recipe Entities of one backend (see the module doc). */
export class RecipeContent {
  readonly #context: RecipeContentContext;
  readonly #tracked = new Map<EntityId, Tracked>();
  /** The values of `#tracked`, walked every Frame. */
  readonly #list: Tracked[] = [];
  readonly #unsubscribe: (() => void)[] = [];
  readonly #warned = new Set<string>();
  #inFlight = 0;
  #frame = 0;
  /** The `criticalData` Resource, looked up once (null: not yet; undefined: not registered). */
  #critical: CriticalDataStore | undefined | null = null;
  /** The `chunkSummaries` Resource (M13), looked up once like `#critical`. */
  #summaries: ChunkSummaryView | undefined | null = null;
  #layers: EditLayersView | undefined | null = null;
  /** The World's avoid sources of the current check Frame (shared by the Entities checking). */
  #sources: { frame: number; list: AvoidSource[] } = { frame: -1, list: [] };

  constructor(context: RecipeContentContext) {
    this.#context = context;
    const query = context.world.query({ with: ["transform", "recipe"] });
    for (const entity of query) this.#add(entity);
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
  }

  /** Jobs submitted and not settled. */
  get pending(): number {
    return this.#inFlight;
  }

  /** True while a change waits for its debounce. */
  get waiting(): boolean {
    // Walks the array, not the Map: a Map iterator allocates, and this runs every Frame (PERF-05).
    const list = this.#list;
    for (let index = 0; index < list.length; index++) if (list[index].dueAt >= 0) return true;
    return false;
  }

  /** The last generation failure of a Recipe Entity (a TAE message), or null. */
  errorOf(id: EntityId): string | null {
    return this.#tracked.get(id)?.error ?? null;
  }

  /** Every Recipe Entity whose last generation failed, with the message. */
  errors(): Map<EntityId, string> {
    const errors = new Map<EntityId, string>();
    for (const [id, tracked] of this.#tracked) {
      if (tracked.error !== null) errors.set(id, tracked.error);
    }
    return errors;
  }

  /** Each Frame: detects changes, debounces, submits. */
  sync(): void {
    const now = this.#context.now();
    this.#frame++;
    const list = this.#list;
    for (let index = 0; index < list.length; index++) {
      const tracked = list[index];
      const signature = this.#refresh(tracked);
      if (signature === AWAITING_CRITICAL) {
        tracked.dueAt = -1;
        continue;
      }
      if (signature === tracked.submitted) {
        tracked.dueAt = -1;
        continue;
      }
      if (signature !== tracked.waiting) {
        tracked.waiting = signature;
        tracked.dueAt = tracked.submitted === "" ? now : now + REGENERATE_DEBOUNCE_MS;
      }
      if (now >= tracked.dueAt) this.#submit(tracked, signature);
    }
  }

  /** Stops listening and cancels every group. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    for (const id of [...this.#tracked.keys()]) this.#remove(id);
  }

  #add(entity: RecipeEntity): void {
    if (this.#tracked.has(entity.id)) return;
    const tracked: Tracked = {
      entity,
      submitted: "",
      waiting: "",
      dueAt: -1,
      signature: "",
      snapshot: null,
      componentJson: "",
      avoid: "[]",
      avoidRead: false,
      closure: {
        revision: -1,
        recipe: "",
        json: "",
        steps: false,
        avoids: false,
        decorSteps: false,
      },
      decor: true,
      inFlight: 0,
      revision: 0,
      error: null,
      critical: newCriticalSignature(),
      timedChunk: null,
    };
    this.#tracked.set(entity.id, tracked);
    this.#list.push(tracked);
  }

  #remove(id: EntityId): void {
    const tracked = this.#tracked.get(id);
    if (tracked === undefined) return;
    this.#tracked.delete(id);
    swapRemove(this.#list, tracked);
    if (tracked.inFlight > 0) this.#context.pool().cancelGroup(groupOf(id));
    this.#context.sink.removeOwner(id);
    this.#untime(tracked);
  }

  /** Stops counting the Entity's last job toward its Chunk's generation time. */
  #untime(tracked: Tracked): void {
    const chunk = tracked.timedChunk;
    if (chunk === null) return;
    tracked.timedChunk = null;
    chunkGenerationTimingOf(this.#context.world).forget(chunk.x, chunk.z, tracked.entity.id);
  }

  /** `onTimed` of a job of a Chunk's Recipe Entity (M13 §8.6), or undefined for other Entities. */
  #chunkTimer(tracked: Tracked, marker: { chunkX: number; chunkZ: number } | undefined) {
    if (marker === undefined) {
      this.#untime(tracked);
      return undefined;
    }
    const x = marker.chunkX;
    const z = marker.chunkZ;
    const chunk = tracked.timedChunk;
    if (chunk !== null && (chunk.x !== x || chunk.z !== z)) this.#untime(tracked);
    const timing = chunkGenerationTimingOf(this.#context.world);
    const id = tracked.entity.id;
    return (ms: number, warm: boolean) => {
      if (this.#tracked.get(id) !== tracked) return; // removed while the job ran
      tracked.timedChunk = { x, z };
      timing.record(x, z, id, ms, warm);
    };
  }

  /** The Entity's signature, rebuilt only when the Component, closure or avoid shapes changed. */
  #refresh(tracked: Tracked): string {
    const component = tracked.entity.recipe;
    let changed = false;
    if (
      tracked.snapshot === null || !equalsData(RecipeComponent.fields, tracked.snapshot, component)
    ) {
      tracked.snapshot = structuredClone(component);
      tracked.componentJson = JSON.stringify(component);
      changed = true;
    }
    if (component.recipe === "") {
      if (changed) tracked.signature = "empty";
      return tracked.signature;
    }
    const library = this.#context.recipes;
    const closure = tracked.closure;
    // The closure follows the overrides too (a `recipeParams` override names another Recipe), so a
    // Component change also recomputes it; Component changes are rare, the check is per Frame.
    if (changed || closure.revision !== library.revision || closure.recipe !== component.recipe) {
      closure.revision = library.revision;
      closure.recipe = component.recipe;
      const known = library.has(component.recipe);
      closure.json = known ? JSON.stringify(this.#closureOf(component)) : "missing";
      closure.steps = known && library.get(component.recipe).steps.length > 0;
      closure.avoids = known && (closure.steps || !this.#meshGenerator(component.recipe));
      closure.decorSteps = known && closure.steps && hasDecorSteps(library, component.recipe);
      changed = true;
    }
    const decor = this.#keepsDecor(tracked);
    if (decor !== tracked.decor) {
      tracked.decor = decor;
      changed = true;
    }
    const avoids = closure.avoids && component.avoid === "auto";
    if (
      avoids &&
      (!tracked.avoidRead || (this.#frame + tracked.entity.id) % AVOID_CHECK_FRAMES === 0)
    ) {
      tracked.avoidRead = true;
      const avoid = JSON.stringify(this.#avoidShapes(tracked.entity));
      if (avoid !== tracked.avoid) {
        tracked.avoid = avoid;
        changed = true;
      }
    }
    const critical = refreshCriticalSignature(
      tracked.critical,
      tracked.entity.criticalInput,
      this.#criticalStore(),
      this.#summaryStore(),
      this.#layerStore(),
    );
    if (critical === null) return AWAITING_CRITICAL;
    if (critical || changed || tracked.signature === AWAITING_CRITICAL) {
      tracked.signature = `${tracked.componentJson}|${closure.json}|${
        avoids ? tracked.avoid : "[]"
      }${tracked.critical.key}${tracked.decor ? "" : "|noDecor"}`;
    }
    return tracked.signature;
  }

  /**
   * M23 §6.2: false while a full-detail Chunk Entity with decor steps lies beyond the decor cull
   * distance (with hysteresis). Allocation-free.
   */
  #keepsDecor(tracked: Tracked): boolean {
    const marker = tracked.entity.criticalInput;
    const view = this.#context.ringDecor;
    if (view === undefined || marker === undefined || marker.detail === "low") return true;
    if (!tracked.closure.decorSteps) return true;
    const camera = view.camera();
    if (camera === null) return true;
    return chunkKeepsDecor(
      tracked.decor,
      marker.chunkX,
      marker.chunkZ,
      camera,
      view.cullDistance(),
    );
  }

  /** The Recipe closure of a run of the Component (its Generators' Recipe params included). */
  #closureOf(component: RecipeData) {
    const generators = this.#context.generators;
    const overrides = overridesOf(component);
    return this.#context.recipes.closure(
      component.recipe,
      generators === undefined ? { overrides } : { generators, overrides },
    );
  }

  /** True when a single-Generator Recipe's Generator outputs a mesh (it ignores avoid shapes). */
  #meshGenerator(recipe: string): boolean {
    const generator = this.#context.recipes.get(recipe).generator;
    const generators = this.#context.generators;
    if (generator === null || generators === undefined || !generators.has(generator)) return false;
    return generators.get(generator).output === "mesh";
  }

  #avoidShapes(entity: RecipeEntity) {
    const { world, kitInfo } = this.#context;
    if (this.#sources.frame !== this.#frame) {
      this.#sources = { frame: this.#frame, list: readAvoidSources(world, null, kitInfo) };
    }
    const own = entity.id;
    return collectAvoidShapes(
      entity.transform,
      entity.recipe.size,
      this.#sources.list.filter((source) => source.owner !== own),
    );
  }

  #criticalStore(): CriticalDataStore | undefined {
    if (this.#critical === null) this.#critical = criticalStoreOf(this.#context.world);
    return this.#critical;
  }

  #summaryStore(): ChunkSummaryView | undefined {
    if (this.#summaries === null) this.#summaries = chunkSummariesOf(this.#context.world);
    return this.#summaries;
  }

  #layerStore(): EditLayersView | undefined {
    if (this.#layers === null) this.#layers = editLayersOf(this.#context.world);
    return this.#layers;
  }

  #submit(tracked: Tracked, signature: string): void {
    const { entity } = tracked;
    const id = entity.id;
    tracked.submitted = signature;
    tracked.dueAt = -1;
    if (tracked.inFlight > 0) this.#context.pool().cancelGroup(groupOf(id));
    const component = entity.recipe;
    if (component.recipe === "" || !this.#context.recipes.has(component.recipe)) {
      if (component.recipe !== "") {
        tracked.error = `Unknown Recipe "${component.recipe}".`;
        this.#warnOnce(id, tracked.error);
      } else tracked.error = null;
      this.#context.sink.removeOwner(id);
      return;
    }
    const pool = this.#context.pool();
    const library = this.#context.recipes;
    const avoids = tracked.closure.avoids && component.avoid === "auto";
    const marker = entity.criticalInput;
    const low = marker?.detail === "low";
    const chunkLod = low ? 2 : Math.min(2, Math.max(0, marker?.lod ?? 0)) as 0 | 1 | 2;
    const lod = biasedMeshLod(chunkLod, this.#context.meshLodBias?.() ?? 0);
    const summary = low ? summaryOf(this.#summaryStore(), marker.chunkX, marker.chunkZ) : null;
    const chunk = marker === undefined || summary !== null
      ? undefined
      : this.#criticalStore()?.get({ x: marker.chunkX, z: marker.chunkZ });
    const critical = summary !== null
      ? summaryJobInput(summary.terrain, lowDetailTerrainStep(library.get(component.recipe)))
      : chunk === undefined
      ? undefined
      : criticalJobInput(chunk, this.#layerStore());
    const job: GenerationJob = {
      kind: "recipe",
      recipe: component.recipe,
      seed: component.seed,
      overrides: overridesOf(component),
      input: {
        size: { x: component.size.x, y: component.size.y },
        avoid: avoids ? JSON.parse(tracked.avoid) : [],
        ...(critical === undefined ? {} : { critical }),
        ...(lod === 0 ? {} : { lod }),
        ...(low ? { detail: "low" as const } : {}),
        ...(tracked.decor ? {} : { decor: false }),
      },
      recipes: this.#closureOf(component),
    };
    // Chunk LOD halves the decor; the Quality bias only coarsens meshes (decorDensity covers it).
    const decorScale = chunkLod >= 1 ? CHUNK_LOD_DECOR_SCALE : 1;
    const steps = library.get(component.recipe).steps.length > 0;
    const revision = ++tracked.revision;
    tracked.inFlight++;
    this.#inFlight++;
    const onTimed = this.#chunkTimer(tracked, marker);
    // M21 §11.3: cosmetic-only jobs answer from the Generation Cache on a warm load; jobs with
    // Critical Data (large, transferred, Open World Chunks) always run.
    const options = { group: groupOf(id), transfer: critical !== undefined, onTimed };
    pool.run(job, { ...options, cache: critical === undefined }).then(
      (result) => {
        this.#settle(tracked);
        if (this.#tracked.get(id) !== tracked || tracked.submitted !== signature) return;
        if (result.kind !== "recipe") return;
        tracked.error = null;
        const isDecor = (meshKey: string) => steps && placesDecor(library, meshKey);
        this.#context.sink.setOwner(
          entity,
          placementsOf(id, revision, result.output, isDecor, decorScale),
        );
      },
      (error: unknown) => {
        this.#settle(tracked);
        if (error instanceof DOMException && error.name === "AbortError") return;
        const message = isToyArtError(error) ? error.message : String(error);
        if (this.#tracked.get(id) === tracked && tracked.submitted === signature) {
          tracked.error = message;
        }
        this.#warnOnce(id, message);
      },
    );
  }

  #settle(tracked: Tracked): void {
    tracked.inFlight--;
    this.#inFlight--;
  }

  #warnOnce(id: EntityId, message: string): void {
    const key = `${id}|${message}`;
    if (this.#warned.has(key)) return;
    this.#warned.add(key);
    getLogger("render").warn(`Recipe Entity ${id}: ${message}`);
  }
}
