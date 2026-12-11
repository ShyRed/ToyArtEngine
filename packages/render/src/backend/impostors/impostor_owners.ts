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
  /**
   * True once the generated content draws the owner from its current species (it has Owner Batch
   * instances of it; after a Recipe or seed change, not before the new content lands).
   */
  readonly drawn: boolean;
}

/** A `recipe` Entity with the values its species and Impostor membership were made from. */
interface TrackedOwner extends ImpostorOwner {
  recipe: string;
  seed: number;
  species: string;
  /** True while its Recipe is an Impostor Recipe (it is in {@link ImpostorOwners.list}). */
  listed: boolean;
}

/** True when the Recipe `name` is an Impostor species (false without procgen or the Recipe). */
export function isImpostorRecipe(world: World, name: string): boolean {
  if (name === "" || !hasRecipes(world)) return false;
  const recipes = world.resource("recipes");
  if (!recipes.has(name)) return false;
  return (recipes.get(name) as { readonly impostor?: boolean }).impostor === true;
}

function hasRecipes(world: World): boolean {
  return world.registry.resources().some((entry) => entry.name === "recipes");
}

/** The species key of a Recipe and seed. */
export function impostorSpeciesKey(recipe: string, seed: number): string {
  return `${recipe}#${seed}`;
}

/**
 * Tracks the Impostor owners of a World: every `recipe` Entity is followed, and those whose Recipe
 * is an Impostor Recipe are listed. Membership is checked again when an Entity's Recipe or seed
 * changes and when the Recipe library changes (a hot reload may set or clear `impostor`).
 */
export class ImpostorOwners {
  readonly list: ImpostorOwner[] = [];
  readonly #world: World;
  readonly #isDrawn: (entity: EntityId, species: string) => boolean;
  readonly #byId = new Map<EntityId, TrackedOwner>();
  readonly #all: TrackedOwner[] = [];
  readonly #unsubscribe: Unsubscribe[] = [];
  /** The Recipe library (null without procgen) and its revision at the last check. */
  #recipes: { readonly revision: number } | null = null;
  #revision = -1;

  /**
   * `isDrawn`: true when the Owner Batches hold instances of the Entity from `species`
   * (`OwnerBatches.drawsSpecies`).
   */
  constructor(world: World, isDrawn: (entity: EntityId, species: string) => boolean) {
    this.#world = world;
    this.#isDrawn = isDrawn;
  }

  /** Subscribes to `recipe` Entities (none without the Component). */
  start(): void {
    if (this.#world.registry.component("recipe") === undefined) return;
    if (hasRecipes(this.#world)) this.#recipes = this.#world.resource("recipes");
    this.#revision = this.#recipes?.revision ?? 0;
    const query = this.#world.query({ with: ["transform", "recipe"] });
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
  }

  /**
   * Follows `recipe` changes: an Entity whose Recipe or seed changed gets its new species key and
   * joins or leaves {@link list}; a Recipe library change re-checks every Entity. Allocation-free
   * while nothing changed.
   */
  refreshSpecies(): void {
    const revision = this.#recipes?.revision ?? 0;
    const libraryChanged = revision !== this.#revision;
    this.#revision = revision;
    const all = this.#all;
    for (let i = 0; i < all.length; i++) {
      const owner = all[i];
      const recipe = owner.entity.recipe;
      if (!libraryChanged && recipe.recipe === owner.recipe && recipe.seed === owner.seed) continue;
      owner.recipe = recipe.recipe;
      owner.seed = recipe.seed;
      owner.species = impostorSpeciesKey(recipe.recipe, recipe.seed);
      this.#setListed(owner, isImpostorRecipe(this.#world, recipe.recipe));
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
    this.#all.length = 0;
    this.#byId.clear();
  }

  #add(entity: EntityWith<"transform" | "recipe">): void {
    if (this.#byId.has(entity.id)) return;
    const isDrawn = this.#isDrawn;
    const owner: TrackedOwner = {
      entity,
      recipe: entity.recipe.recipe,
      seed: entity.recipe.seed,
      species: impostorSpeciesKey(entity.recipe.recipe, entity.recipe.seed),
      listed: false,
      get drawn() {
        return isDrawn(entity.id, this.species);
      },
    };
    this.#byId.set(entity.id, owner);
    this.#all.push(owner);
    this.#setListed(owner, isImpostorRecipe(this.#world, entity.recipe.recipe));
  }

  #remove(id: EntityId): void {
    const owner = this.#byId.get(id);
    if (owner === undefined) return;
    this.#byId.delete(id);
    this.#all.splice(this.#all.indexOf(owner), 1);
    this.#setListed(owner, false);
  }

  #setListed(owner: TrackedOwner, listed: boolean): void {
    if (owner.listed === listed) return;
    owner.listed = listed;
    if (listed) this.list.push(owner);
    else this.list.splice(this.list.indexOf(owner), 1);
  }
}
