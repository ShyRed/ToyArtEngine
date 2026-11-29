/**
 * Spawn-time animator lint (ANI-04, M04 §14.5): a query hook on `animator` logs TAE5010 once per
 * Entity when it has no `model`, or its `model` names a mesh whose manifest entry is not skinned, so
 * the animator would evaluate without moving anything. A model whose Asset is unknown is left to
 * render's placeholder warning (TAE7004). TAE5011 (animator with toyLocomotion) is logged by
 * `animation.feel` (§13.5).
 *
 * Internal module: the engine Plugin's setup installs it.
 *
 * @module
 */

import { animationErrors } from "@toyart/animation";
import type { MeshMeta } from "@toyart/assets";
import { type Entity, type EntityId, getLogger, type Unsubscribe, type World } from "@toyart/core";

const animationLog = getLogger("animation");

/** Install the hook on `world`; returns its removal. */
export function installAnimatorLint(world: World): Unsubscribe {
  const reported = new Set<EntityId>();
  const animated = world.query({ with: ["animator"] });
  const added = animated.onEntityAdded((entity) => {
    if (reported.has(entity.id) || drawsSkinnedModel(world, entity)) return;
    reported.add(entity.id);
    animationLog.warn(animationErrors.animatorWithoutSkin({ entity: entity.id }));
  });
  const removed = animated.onEntityRemoved((entity) => reported.delete(entity.id));
  return () => {
    added();
    removed();
  };
}

/** True when the Entity's model is skinned, or its Asset is not in the manifest (render warns). */
function drawsSkinnedModel(world: World, entity: Entity): boolean {
  const model = entity.model;
  if (model === undefined) return false;
  const registry = world.registry.resources().some((resource) => resource.name === "assets")
    ? world.resource("assets")
    : undefined;
  const entry = registry?.entry(model.asset);
  if (entry === undefined || entry.type !== "mesh") return true;
  const meta = entry.meta as Partial<MeshMeta> | undefined;
  return meta?.skinned !== false;
}
