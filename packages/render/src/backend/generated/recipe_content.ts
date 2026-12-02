/**
 * Recipe content (M11 contract §11.1): for each Entity with `transform` + `recipe`, a
 * `{ kind: "recipe" }` job runs in the Generation Pool with group `"entity:<id>"`, and its output
 * goes to the drawables as placements. Three-free.
 *
 * - A change of the `recipe` Component (any field), of a Recipe in its closure (library revision)
 *   or of its avoid shapes cancels the group and resubmits after {@link REGENERATE_DEBOUNCE_MS}.
 * - Despawn (or an empty `recipe.recipe`) cancels the group and removes the content.
 * - Transform changes move the draws; they never regenerate.
 * - Instances of step Recipes thin with `decorDensity` (scatter placements, §11.4); the single
 *   instance of a single-Generator Recipe does not.
 * - The pool is reached only through the `pool` function, first called when a job is submitted
 *   (invariant 7).
 *
 * @module
 */

import { type EntityId, type EntityWith, getLogger, isToyArtError, type World } from "@toyart/core";
import {
  type GenerationJob,
  type GenerationPool,
  type RecipeLibrary,
  type RecipeOutput,
} from "@toyart/procgen";
import { overridesOf } from "@toyart/procgen/generators";
import { collectAvoidShapes, type KitSetInfo, readAvoidSources } from "./avoid_shapes.ts";
import type { GeneratedPlacement, GeneratedSink } from "./generated_types.ts";
import { REGENERATE_DEBOUNCE_MS } from "./static_batch_plan.ts";

/** Frames between two avoid-shape checks of an unchanged Recipe Entity (TUNED). */
export const AVOID_CHECK_FRAMES = 15;

type RecipeEntity = EntityWith<"transform" | "recipe">;

interface Tracked {
  readonly entity: RecipeEntity;
  /** Signature of the content shown or in flight; "" before the first job. */
  submitted: string;
  /** Signature waiting for its debounce to pass. */
  waiting: string;
  dueAt: number;
  avoid: string;
  closure: { revision: number; recipe: string; json: string };
  frame: number;
  /** Jobs of this Entity not settled (a cancelled one settles later). */
  inFlight: number;
}

/** What {@link RecipeContent} needs. */
export interface RecipeContentContext {
  readonly world: World;
  readonly sink: GeneratedSink;
  readonly pool: () => GenerationPool;
  readonly recipes: RecipeLibrary;
  readonly kitInfo: (kit: string) => KitSetInfo | null;
  readonly now: () => number;
}

/** The Recipe Entities of one backend (see the module doc). */
export class RecipeContent {
  readonly #context: RecipeContentContext;
  readonly #tracked = new Map<EntityId, Tracked>();
  readonly #unsubscribe: (() => void)[] = [];
  readonly #warned = new Set<string>();
  #inFlight = 0;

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
    for (const tracked of this.#tracked.values()) if (tracked.dueAt >= 0) return true;
    return false;
  }

  /** Each Frame: detects changes, debounces, submits. */
  sync(): void {
    const now = this.#context.now();
    for (const tracked of this.#tracked.values()) {
      const signature = this.#signature(tracked);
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
    this.#tracked.set(entity.id, {
      entity,
      submitted: "",
      waiting: "",
      dueAt: -1,
      avoid: "[]",
      closure: { revision: -1, recipe: "", json: "" },
      frame: -1,
      inFlight: 0,
    });
  }

  #remove(id: EntityId): void {
    const tracked = this.#tracked.get(id);
    if (tracked === undefined) return;
    this.#tracked.delete(id);
    if (tracked.inFlight > 0) this.#context.pool().cancelGroup(groupOf(id));
    this.#context.sink.removeOwner(id);
  }

  #signature(tracked: Tracked): string {
    const component = tracked.entity.recipe;
    if (component.recipe === "") return "empty";
    const library = this.#context.recipes;
    const closure = tracked.closure;
    if (closure.revision !== library.revision || closure.recipe !== component.recipe) {
      closure.revision = library.revision;
      closure.recipe = component.recipe;
      closure.json = library.has(component.recipe)
        ? JSON.stringify(library.closure(component.recipe))
        : "missing";
    }
    tracked.frame++;
    if (component.avoid === "auto" && tracked.frame % AVOID_CHECK_FRAMES === 0) {
      tracked.avoid = JSON.stringify(this.#avoidShapes(tracked.entity));
    }
    const avoid = component.avoid === "auto" ? tracked.avoid : "[]";
    return `${JSON.stringify(component)}|${closure.json}|${avoid}`;
  }

  #avoidShapes(entity: RecipeEntity) {
    const { world, kitInfo } = this.#context;
    return collectAvoidShapes(
      entity.transform,
      entity.recipe.size,
      readAvoidSources(world, entity.id, kitInfo),
    );
  }

  #submit(tracked: Tracked, signature: string): void {
    const { entity } = tracked;
    const id = entity.id;
    tracked.submitted = signature;
    tracked.dueAt = -1;
    if (tracked.inFlight > 0) this.#context.pool().cancelGroup(groupOf(id));
    const component = entity.recipe;
    if (component.recipe === "" || !this.#context.recipes.has(component.recipe)) {
      if (component.recipe !== "") this.#warnOnce(id, `Unknown Recipe "${component.recipe}".`);
      this.#context.sink.removeOwner(id);
      return;
    }
    const pool = this.#context.pool();
    const library = this.#context.recipes;
    const job: GenerationJob = {
      kind: "recipe",
      recipe: component.recipe,
      seed: component.seed,
      overrides: overridesOf(component),
      input: {
        size: { x: component.size.x, y: component.size.y },
        avoid: component.avoid === "auto" ? JSON.parse(tracked.avoid) : [],
      },
      recipes: library.closure(component.recipe),
    };
    const thins = library.get(component.recipe).steps.length > 0;
    tracked.inFlight++;
    this.#inFlight++;
    pool.run(job, { group: groupOf(id) }).then(
      (result) => {
        this.#settle(tracked);
        if (this.#tracked.get(id) !== tracked || tracked.submitted !== signature) return;
        if (result.kind !== "recipe") return;
        this.#context.sink.setOwner(entity, placementsOf(id, result.output, thins));
      },
      (error: unknown) => {
        this.#settle(tracked);
        if (error instanceof DOMException && error.name === "AbortError") return;
        this.#warnOnce(id, isToyArtError(error) ? error.message : String(error));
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

/** The pool group of an Entity's Recipe jobs. */
export function groupOf(id: EntityId): string {
  return `entity:${id}`;
}

/** A Recipe output as placements of an owner (mesh keys scoped to the owner). */
export function placementsOf(
  owner: EntityId,
  output: RecipeOutput,
  thins: boolean,
): GeneratedPlacement[] {
  const meshes = new Map(output.meshes.map((item) => [item.key, item.mesh]));
  const placements: GeneratedPlacement[] = [];
  for (const batch of output.batches) {
    const mesh = meshes.get(batch.meshKey);
    if (mesh === undefined || batch.ranks.length === 0) continue;
    placements.push({
      meshKey: `entity:${owner}/${batch.meshKey}`,
      mesh,
      transforms: batch.transforms,
      tints: batch.tints,
      ranks: batch.ranks,
      thins,
      fades: true,
    });
  }
  return placements;
}
