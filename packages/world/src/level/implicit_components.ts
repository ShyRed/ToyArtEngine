/**
 * Implicit Components (M21 §12.1 integration): a Component an engine hook adds with its default
 * values to every Entity of a kind (the default `grassBender` of a Character) is not authored
 * content, so Level and Prefab saves leave it out while it still holds its defaults. A changed
 * value is authored and saved as usual.
 *
 * @module
 */

import type { Entity, Unsubscribe, World } from "@toyart/core";

/** Tells whether an Entity gets the implicit Component from its hook. */
export type ImplicitComponentFilter = (entity: Entity) => boolean;

const IMPLICIT = new WeakMap<World, Map<string, ImplicitComponentFilter>>();

/**
 * Declares that the hook which adds Component `name` with its defaults to the Entities `appliesTo`
 * accepts is installed on `world`: a save of such an Entity omits `name` while every field holds
 * its default. Returns the removal (call it when the hook is removed).
 */
export function registerImplicitComponent(
  world: World,
  name: string,
  appliesTo: ImplicitComponentFilter,
): Unsubscribe {
  let byName = IMPLICIT.get(world);
  if (byName === undefined) {
    byName = new Map();
    IMPLICIT.set(world, byName);
  }
  byName.set(name, appliesTo);
  return () => {
    if (IMPLICIT.get(world)?.get(name) === appliesTo) IMPLICIT.get(world)!.delete(name);
  };
}

/** Internal (saves): true when `entity` gets Component `name` implicitly on `world`. */
export function isImplicitComponent(world: World, entity: Entity, name: string): boolean {
  const appliesTo = IMPLICIT.get(world)?.get(name);
  return appliesTo !== undefined && appliesTo(entity);
}
