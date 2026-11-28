/**
 * `feelPose` membership (M03 contract §10.2): every Entity that gains any feel Component gets a
 * `feelPose`, and loses it when its last feel Component goes. The animation Plugin installs these
 * query hooks in its `setup`, so they run at once outside phases (Level spawn) and at the flush
 * inside a phase. `feelPose` is never authored.
 *
 * The added hook also starts the layer's motion state at the Entity's current position, so the
 * first evaluated Tick sees no velocity spike.
 *
 * @module
 */

import type { ComponentName, Entity, Unsubscribe, Vec3, World } from "@toyart/core";

/** The seven feel Components that drive a `feelPose` (FEEL_COMPONENT_NAMES without feelPose). */
export const FEEL_LAYER_NAMES = [
  "squash",
  "lean",
  "jiggle",
  "idleMotion",
  "followThrough",
  "toyLocomotion",
  "cutoutMotion",
] as const satisfies readonly ComponentName[];

const ORIGIN: Readonly<Vec3> = { x: 0, y: 0, z: 0 };

/** Copy `from` into `to`. */
function copy(to: Vec3, from: Readonly<Vec3>): void {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
}

/** Start the motion state of the feel Component `name` at the Entity's current position. */
function startMotionState(world: World, entity: Entity, name: string): void {
  const position = entity.transform?.position ?? ORIGIN;
  switch (name) {
    case "squash":
      if (entity.squash !== undefined) entity.squash.lastY = position.y;
      return;
    case "jiggle":
      if (entity.jiggle !== undefined) {
        entity.jiggle.lastY = position.y;
        entity.jiggle.lastVelocityY = 0;
      }
      return;
    case "lean":
      if (entity.lean !== undefined) {
        copy(entity.lean.lastPosition, position);
        copy(entity.lean.lastVelocity, ORIGIN);
      }
      return;
    case "toyLocomotion":
      if (entity.toyLocomotion !== undefined) copy(entity.toyLocomotion.lastPosition, position);
      return;
    case "followThrough": {
      const follow = entity.followThrough;
      if (follow === undefined) return;
      const link = entity.parent;
      const parent = link === undefined || link.entity === null
        ? undefined
        : world.get(link.entity);
      copy(follow.lastParentPosition, parent?.transform?.position ?? position);
      copy(follow.lastParentVelocity, ORIGIN);
      return;
    }
  }
}

/** True when the Entity still has a feel Component other than `except`. */
function hasOtherLayer(entity: Entity, except: string): boolean {
  for (const name of FEEL_LAYER_NAMES) {
    if (name !== except && entity[name] !== undefined) return true;
  }
  return false;
}

/** Install the hooks on `world`; returns their removal (the Plugin's teardown). */
export function installFeelPoseHooks(world: World): Unsubscribe {
  const unsubscribers: Unsubscribe[] = [];
  for (const name of FEEL_LAYER_NAMES) {
    const query = world.query({ with: [name] });
    unsubscribers.push(query.onEntityAdded((entity) => {
      startMotionState(world, entity, name);
      world.ensure(entity, "feelPose");
    }));
    unsubscribers.push(query.onEntityRemoved((entity) => {
      // The removed Component is still readable here, so it is skipped explicitly.
      if (!world.isAlive(entity) || hasOtherLayer(entity, name)) return;
      world.remove(entity, "feelPose");
    }));
  }
  return () => {
    for (const unsubscribe of unsubscribers) unsubscribe();
  };
}
