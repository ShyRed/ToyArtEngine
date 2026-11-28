/**
 * The part of the physics Resource a Level load uses, reached by Resource name (M04 §2: world
 * does not import physics). Internal module.
 *
 * @module
 */

import type { World } from "@toyart/core";

/** What a Level load calls on the `physics` Resource (M02 §10.3 steps 3 and 6). */
export interface LevelPhysics {
  /** A fresh Rapier World and handle space. */
  reset(): void;
  /** Settle bodies so queries and Character Controllers see the Level from its first Tick. */
  settle(): void;
}

/** The `physics` Resource of `world`, or undefined in a Game without the physics Plugin. */
export function levelPhysicsOf(world: World): LevelPhysics | undefined {
  if (!world.registry.resources().some((resource) => resource.name === "physics")) {
    return undefined;
  }
  return (world as unknown as { resource(name: string): LevelPhysics }).resource("physics");
}
