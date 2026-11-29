/**
 * Per-World state of the animator (M04 §13.1, §13.3): the bindings of animator Entities, their
 * evaluation order (ascending EntityId) and which Entities already logged TAE5006.
 *
 * @module
 */

import type { Entity, EntityId, World } from "@toyart/core";
import type { StyleState } from "@toyart/style";
import type { AnimatorBinding } from "./animator_binding.ts";
import { type GraphLibrary, graphLibraryOf } from "./graph_library.ts";

/** One World's animator state. */
export class AnimatorRuntime {
  readonly library: GraphLibrary;
  /** The style it reads `animation.steppingFps` from (null without the style Plugin). */
  readonly style: StyleState | null;
  readonly bindings = new Map<EntityId, AnimatorBinding>();
  /** Entities with `animator` and `animatorPose`, ascending EntityId (kept by query hooks). */
  readonly order: Entity[] = [];
  /** Entities that logged TAE5006 (once per Entity). */
  readonly reportedMissingGraph = new Set<EntityId>();

  constructor(world: World) {
    this.library = graphLibraryOf(world);
    const hasStyle = world.registry.resources().some((resource) => resource.name === "style");
    this.style = hasStyle ? world.resource("style") : null;
  }

  /** Insert `entity` into {@link order}, keeping it sorted. */
  addToOrder(entity: Entity): void {
    const order = this.order;
    let index = order.length;
    while (index > 0 && order[index - 1].id > entity.id) index--;
    if (order[index - 1]?.id === entity.id) return;
    order.splice(index, 0, entity);
  }

  /** Remove `entity` from {@link order} and forget its binding. */
  removeFromOrder(entity: Entity): void {
    const index = this.order.findIndex((candidate) => candidate.id === entity.id);
    if (index >= 0) this.order.splice(index, 1);
    this.bindings.delete(entity.id);
  }
}

const runtimes = new WeakMap<World, AnimatorRuntime>();

/** The World's animator runtime, created on first use. */
export function animatorRuntimeOf(world: World): AnimatorRuntime {
  let runtime = runtimes.get(world);
  if (runtime === undefined) {
    runtime = new AnimatorRuntime(world);
    runtimes.set(world, runtime);
  }
  return runtime;
}
