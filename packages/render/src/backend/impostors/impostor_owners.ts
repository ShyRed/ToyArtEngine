/**
 * The Impostor instances of a Level (REN-39; M21 contract §13): Entities with a `recipe` whose
 * Recipe (or Generator Preset) sets `"impostor": true`. A species is the Recipe name plus the
 * seed (for derived placements an Impostor Variant seed, M23 §4.6).
 *
 * Since M23 (§4.3, ADR 0142) the owners' meshes live in the Owner Batches, which index them by
 * Entity: this list keeps only the owners and their species, and asks the batches whether an owner
 * draws ({@link ImpostorOwner.drawn}). It never walks the scene.
 *
 * @module
 */

import type { EntityId, EntityWith, Unsubscribe, World } from "@toyart/core";

/** An Entity drawn from an Impostor species. */
export interface ImpostorOwner {
  readonly entity: EntityWith<"transform" | "recipe">;
  /** `<recipe>#<seed>` (updated by {@link ImpostorOwners.refreshSpecies}). */
  readonly species: string;
  /** True once the generated content draws the owner (it has Owner Batch instances). */
  readonly drawn: boolean;
}

/** An owner with the `recipe` values its species was made from. */
interface TrackedOwner extends ImpostorOwner {
  recipe: string;
  seed: number;
  species: string;
}

/** True when the Recipe `name` is an Impostor species (false without procgen or the Recipe). */
export function isImpostorRecipe(world: World, name: string): boolean {
  if (name === "" || !world.registry.resources().some((entry) => entry.name === "recipes")) {
    return false;
  }
  const recipes = world.resource("recipes");
  if (!recipes.has(name)) return false;
  return (recipes.get(name) as { readonly impostor?: boolean }).impostor === true;
}

/** The species key of a Recipe and seed. */
export function impostorSpeciesKey(recipe: string, seed: number): string {
  return `${recipe}#${seed}`;
}

/** Tracks the Impostor owners of a World. */
export class ImpostorOwners {
  readonly list: ImpostorOwner[] = [];
  readonly #world: World;
  readonly #isDrawn: (entity: EntityId) => boolean;
  readonly #byId = new Map<EntityId, ImpostorOwner>();
  readonly #unsubscribe: Unsubscribe[] = [];

  /** `isDrawn`: true when the Owner Batches hold instances of the Entity (`OwnerBatches.has`). */
  constructor(world: World, isDrawn: (entity: EntityId) => boolean) {
    this.#world = world;
    this.#isDrawn = isDrawn;
  }

  /** Subscribes to `recipe` Entities (none without the Component). */
  start(): void {
    if (this.#world.registry.component("recipe") === undefined) return;
    const query = this.#world.query({ with: ["transform", "recipe"] });
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
  }

  /**
   * Follows `recipe` changes: an owner whose Recipe or seed changed gets its new species key.
   * Allocation-free while nothing changed.
   */
  refreshSpecies(): void {
    for (let i = 0; i < this.list.length; i++) {
      const owner = this.list[i] as TrackedOwner;
      const recipe = owner.entity.recipe;
      if (recipe.recipe === owner.recipe && recipe.seed === owner.seed) continue;
      owner.recipe = recipe.recipe;
      owner.seed = recipe.seed;
      owner.species = impostorSpeciesKey(recipe.recipe, recipe.seed);
    }
  }

  /** The species some owner draws now. */
  usedSpecies(out: Set<string>): Set<string> {
    out.clear();
    for (let i = 0; i < this.list.length; i++) out.add(this.list[i].species);
    return out;
  }

  /** Stops listening. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe.length = 0;
    this.list.length = 0;
    this.#byId.clear();
  }

  #add(entity: EntityWith<"transform" | "recipe">): void {
    if (this.#byId.has(entity.id) || !isImpostorRecipe(this.#world, entity.recipe.recipe)) return;
    const isDrawn = this.#isDrawn;
    const owner: TrackedOwner = {
      entity,
      recipe: entity.recipe.recipe,
      seed: entity.recipe.seed,
      species: impostorSpeciesKey(entity.recipe.recipe, entity.recipe.seed),
      get drawn() {
        return isDrawn(entity.id);
      },
    };
    this.#byId.set(entity.id, owner);
    this.list.push(owner);
  }

  #remove(id: EntityId): void {
    const owner = this.#byId.get(id);
    if (owner === undefined) return;
    this.#byId.delete(id);
    this.list.splice(this.list.indexOf(owner), 1);
  }
}
