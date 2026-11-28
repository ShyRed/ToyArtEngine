/**
 * Code-driven animator params (M04 §13.4): visual-side helpers gameplay may call (a written param
 * never flows back into simulation); reading `animatorPose` or `animationEvent` from gameplay stays
 * forbidden (D11).
 *
 * The three calls do nothing for an Entity without `animator`. Before the Entity's graph is
 * compiled, a param is written into `animatorPose.params` unchecked and picked up when the graph
 * binds.
 *
 * @module
 */

import { didYouMean, type Entity, type EntityId, type World } from "@toyart/core";
import { animationErrors } from "../animation_errors.ts";
import { bindAnimator } from "./animator_binding.ts";
import { animatorRuntimeOf } from "./animator_runtime.ts";
import type { CompiledAnimationGraph } from "./compiled_graph.ts";
import "./animator_component.ts";
import "./animator_pose_component.ts";

/** The animator Entity and its compiled graph (undefined while the graph is unavailable). */
function animatorOf(
  world: World,
  entityId: EntityId,
): { entity: Entity; graph: CompiledAnimationGraph | undefined } | undefined {
  const entity = world.get(entityId);
  if (entity?.animator === undefined || entity.animatorPose === undefined) return undefined;
  return { entity, graph: animatorRuntimeOf(world).library.compiled(entity.animator.graph) };
}

/** Set a number/boolean param in animatorPose.params (code-driven params; sourced params are overwritten next Tick). TAE5008 unknown name. Inside or outside phases. */
export function setAnimatorParam(
  world: World,
  entity: EntityId,
  name: string,
  value: number | boolean,
): void {
  const target = animatorOf(world, entity);
  if (target === undefined) return;
  const number = typeof value === "boolean" ? (value ? 1 : 0) : value;
  const graph = target.graph;
  if (graph !== undefined && !graph.paramIndex.has(name)) {
    throw animationErrors.unknownAnimatorParam({
      graph: graph.id,
      param: String(name),
      candidates: didYouMean(String(name), graph.paramNames),
    });
  }
  target.entity.animatorPose!.params[name] = number;
}

/** Set a trigger param in animatorPose.params to 1 until a transition consumes it. */
export function fireAnimatorTrigger(world: World, entity: EntityId, name: string): void {
  setAnimatorParam(world, entity, name, 1);
}

/** Back to the entry states, phases 0, no fades, params from animator.params (hot reload of a graph calls it). */
export function resetAnimator(world: World, entity: EntityId): void {
  const target = animatorOf(world, entity);
  if (target === undefined) return;
  const runtime = animatorRuntimeOf(world);
  if (target.graph === undefined) {
    runtime.bindings.delete(entity);
    for (const layer of target.entity.animatorPose!.layers) layer.state = "";
    return;
  }
  runtime.bindings.set(entity, bindAnimator(world, target.entity, target.graph, true));
}
