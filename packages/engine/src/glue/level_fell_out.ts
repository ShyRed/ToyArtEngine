/**
 * Engine glue `engine.levelFellOut` (M08 §13.1): when an Entity falls below the Level's
 * `killPlaneY`, the world System `world.levelSettings` writes its transform at the spawn point and
 * emits `levelFellOut`. World cannot reach physics bodies, so this System teleports the Entity's
 * body or Character Controller to that transform (velocity cleared), and the body does not pull
 * it back below the plane.
 *
 * @module
 */

import { defineSystem, type World } from "@toyart/core";
import { teleport } from "@toyart/physics";
import "@toyart/world"; // registers the levelFellOut payload type

/** True when the Game registered the physics Resource (headless Games may run without it). */
function hasPhysics(world: World): boolean {
  return world.registry.resources().some((resource) => resource.name === "physics");
}

/** System `engine.levelFellOut`. */
export const levelFellOutSystem = defineSystem({
  phase: "postTick",
  doc:
    "Teleports the physics body of an Entity that fell below the Level's kill plane to the spawn point world.levelSettings moved it to.",
  after: ["world.levelSettings"],
  before: ["core.hierarchy"],
  reads: ["levelFellOut"],
  run(world, ctx) {
    const fallen = ctx.events.read("levelFellOut");
    if (fallen.length === 0 || !hasPhysics(world)) return;
    for (let index = 0; index < fallen.length; index++) {
      const id = fallen[index].entity;
      const position = id === null ? undefined : world.get(id)?.transform?.position;
      if (id !== null && position !== undefined) teleport(world, id, position);
    }
  },
});
