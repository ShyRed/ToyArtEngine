/**
 * The Impostor instances of a Level (REN-39; M21 contract §13): Entities with a `recipe` whose
 * Recipe (or Generator Preset) sets `"impostor": true`. A species is the Recipe name plus the
 * variant seed. The meshes an owner draws are found in the scene by the `userData.entityId` the
 * generated content gives them (`generated/instanced_batches.ts`).
 *
 * @module
 */

import type { EntityId, EntityWith, Unsubscribe, World } from "@toyart/core";
import type { Any } from "../grass/grass_material.ts";

/** An Entity drawn from an Impostor species. */
export interface ImpostorOwner {
  readonly entity: EntityWith<"transform" | "recipe">;
  /** `<recipe>#<seed>`. */
  readonly species: string;
  /** The meshes the generated content draws for the Entity (found lazily). */
  meshes: Any[];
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
  readonly #byId = new Map<EntityId, ImpostorOwner>();
  readonly #unsubscribe: Unsubscribe[] = [];
  /** Scene walks so far (tests). */
  scans = 0;
  readonly #found = new Map<EntityId, Any[]>();
  /** True when the scene gained objects (or an owner arrived) since the last walk. */
  #sceneChanged = true;
  #watched: Any = null;
  readonly #onChildAdded = (): void => {
    this.#sceneChanged = true;
  };
  readonly #collect = (object: Any): void => {
    const id = object.userData?.entityId;
    if (id === undefined || object.isMesh !== true || !this.#byId.has(id)) return;
    const list = this.#found.get(id);
    if (list === undefined) this.#found.set(id, [object]);
    else list.push(object);
  };

  constructor(world: World) {
    this.#world = world;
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
   * Fills each owner's `meshes` from `scene` where they are missing or were removed. The scene is
   * walked only when an owner lacks meshes and something was added to the scene (or an owner
   * arrived) since the last walk: the generated drawables add every draw to the scene root, which
   * fires three's `childadded`. An owner that never gets meshes (its Recipe made none) costs
   * nothing per call.
   */
  findMeshes(scene: Any): void {
    this.#watch(scene);
    let missing = false;
    for (let i = 0; i < this.list.length; i++) {
      const owner = this.list[i];
      if (owner.meshes.length > 0 && owner.meshes[0].parent === null) owner.meshes = [];
      if (owner.meshes.length === 0) missing = true;
    }
    if (!missing || !this.#sceneChanged) return;
    this.#sceneChanged = false;
    this.scans++;
    const found = this.#found;
    found.clear();
    scene.traverse(this.#collect);
    for (const owner of this.list) {
      const meshes = found.get(owner.entity.id);
      if (meshes !== undefined) owner.meshes = meshes;
    }
    found.clear();
  }

  /**
   * True when {@link findMeshes} could find meshes it has not seen: some owner lacks meshes (or
   * holds removed ones) and the scene gained objects (or an owner arrived) since the last walk.
   * The `impostor-bakes` Work Queue counts it as pending (M24 §3.4), so meshes that land between
   * two play scans are not missed by a settle. Allocation-free.
   */
  get scanDue(): boolean {
    if (!this.#sceneChanged) return false;
    for (let i = 0; i < this.list.length; i++) {
      const meshes = this.list[i].meshes;
      if (meshes.length === 0 || meshes[0].parent === null) return true;
    }
    return false;
  }

  /** Listens to `childadded` of `scene` (once per scene). */
  #watch(scene: Any): void {
    if (this.#watched === scene) return;
    this.#watched?.removeEventListener?.("childadded", this.#onChildAdded);
    this.#watched = scene;
    this.#sceneChanged = true;
    scene.addEventListener?.("childadded", this.#onChildAdded);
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
    this.#watched?.removeEventListener?.("childadded", this.#onChildAdded);
    this.#watched = null;
    this.list.length = 0;
    this.#byId.clear();
  }

  #add(entity: EntityWith<"transform" | "recipe">): void {
    if (this.#byId.has(entity.id) || !isImpostorRecipe(this.#world, entity.recipe.recipe)) return;
    const owner: ImpostorOwner = {
      entity,
      species: impostorSpeciesKey(entity.recipe.recipe, entity.recipe.seed),
      meshes: [],
    };
    this.#byId.set(entity.id, owner);
    this.list.push(owner);
    this.#sceneChanged = true; // its meshes may already be in the scene
  }

  #remove(id: EntityId): void {
    const owner = this.#byId.get(id);
    if (owner === undefined) return;
    this.#byId.delete(id);
    this.list.splice(this.list.indexOf(owner), 1);
  }
}
